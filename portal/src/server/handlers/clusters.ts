import type { QuotaGrant, User } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";
import { canUse } from "@/server/config";
import { core } from "@/server/core";
import { HttpError, type Who } from "@/server/http";
import { ProxmoxError } from "@/server/proxmox/types";
import {
  ClusterError,
  ClusterInput,
  limitsFor,
  loadClusters,
  probe,
  saveCluster,
  toConfig,
} from "@/server/services/clusters";
import { notify } from "@/server/services/notify";

/**
 * Clusters and limits, managed by the infrastructure team in the app, and the
 * requests people make for higher limits.
 */

const fail = (e: unknown): never => {
  if (e instanceof ClusterError) throw new HttpError(422, e.message);
  throw e;
};

/** JSON with object keys in a fixed order: the database does not keep the order they were saved in. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );
}

// -- clusters (admin) ----------------------------------------------------

/** Every cluster with its settings (never its secret) and whether it is reachable. */
export async function adminClusters() {
  const c = core();
  const rows = await db.cluster.findMany({ orderBy: { createdAt: "asc" } });
  const counts = new Map(
    (
      await db.vm.groupBy({
        by: ["clusterId"],
        where: { status: { in: ["pending", "provisioning", "active", "archived", "error"] } },
        _count: true,
      })
    ).map((g) => [g.clusterId, g._count]),
  );
  const out = [];
  for (const row of rows) {
    let problem: string | null = null;
    try {
      toConfig(row);
    } catch (e) {
      if (!(e instanceof ClusterError)) throw e;
      problem = e.message;
    }
    let nodes: { node: string; status: string }[] = [];
    let unreachable: string | null = null;
    if (!problem && c.findCluster(row.id)) {
      try {
        nodes = (await c.cached(row.id, "nodes", () => c.driver(row.id).nodes(), 15_000)).map((n) => ({
          node: n.node,
          status: n.status,
        }));
      } catch (e) {
        if (!(e instanceof ProxmoxError)) throw e;
        unreachable = e.message;
      }
    }
    out.push({
      id: row.id,
      config: row.config as Record<string, unknown>,
      hasSecret: !!row.secretEnc,
      secretEnv: row.secretEnv,
      /** Its settings or secret cannot be used; it is out of service until fixed. */
      problem,
      unreachable,
      nodes,
      vmCount: counts.get(row.id) ?? 0,
    });
  }
  return out;
}

export const ClusterCreate = ClusterInput.extend({
  id: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]{0,30}$/, "use lowercase letters, digits and dashes, starting with a letter"),
});

export async function createCluster(who: Who, body: z.infer<typeof ClusterCreate>) {
  const c = core();
  if (await db.cluster.findUnique({ where: { id: body.id } }))
    throw new HttpError(409, `a cluster with the id ${body.id} already exists`);
  const config = await saveCluster(c, body.id, body).catch(fail);
  await c.audit(who.id, "add-cluster", body.id, `${config.name} (${config.approval})`);
  return { id: body.id };
}

export async function updateCluster(who: Who, id: string, body: ClusterInput) {
  const c = core();
  const before = await db.cluster.findUnique({ where: { id } });
  if (!before) throw new HttpError(404, "cluster not found");
  const config = await saveCluster(c, id, body).catch(fail);
  const old = before.config as Record<string, unknown>;
  // What changed, by name only: values (and never the secret) stay out of the audit log.
  const changed = Object.keys({ ...old, ...config }).filter(
    (k) =>
      k !== "token_secret" &&
      k !== "password" &&
      canonical(old[k]) !== canonical((config as Record<string, unknown>)[k]),
  );
  if (body.secret || body.secretEnv !== undefined) changed.push("secret");
  await c.audit(who.id, "edit-cluster", id, changed.join(", ") || "no changes");
  return { id };
}

export async function deleteCluster(who: Who, id: string) {
  const c = core();
  if (!(await db.cluster.findUnique({ where: { id } }))) throw new HttpError(404, "cluster not found");
  const vms = await db.vm.count({
    where: { clusterId: id, status: { in: ["pending", "provisioning", "active", "archived", "error"] } },
  });
  if (vms) {
    throw new HttpError(
      409,
      `${vms} VM${vms === 1 ? "" : "s"} on this cluster are still managed here; delete or archive them first`,
    );
  }
  await db.$transaction([
    db.image.deleteMany({ where: { clusterId: id } }),
    db.quotaGrant.deleteMany({ where: { clusterId: id } }),
    db.cluster.delete({ where: { id } }),
  ]);
  c.removeCluster(id);
  await c.audit(who.id, "remove-cluster", id);
}

export const ClusterTest = ClusterInput.extend({ id: z.string().optional() });

/** Try the connection with the settings as typed, saving nothing. */
export async function testCluster(body: z.infer<typeof ClusterTest>) {
  return probe(body, body.id).catch(fail);
}

/** Re-read every cluster from the database (after fixing an environment variable, say). */
export async function reloadClusters(who: Who) {
  const problems = await loadClusters(core());
  await core().audit(who.id, "reload-clusters");
  return { problems: Object.fromEntries(problems) };
}

// -- requests for higher limits ------------------------------------------

const amount = z.number().int().min(0).max(1_000_000);
export const IncreaseRequest = z.object({
  clusterId: z.string(),
  maxVms: amount.default(0),
  maxCores: amount.default(0),
  maxMemoryMb: amount.default(0),
  maxDiskGb: amount.default(0),
  vmCores: amount.default(0),
  vmMemoryMb: amount.default(0),
  vmDiskGb: amount.default(0),
  justification: z.string().trim().min(1, "say what you need the extra room for").max(2000),
});

type Amounts = Pick<
  QuotaGrant,
  "maxVms" | "maxCores" | "maxMemoryMb" | "maxDiskGb" | "vmCores" | "vmMemoryMb" | "vmDiskGb"
>;

function current(l: Awaited<ReturnType<typeof limitsFor>>): Amounts {
  return {
    maxVms: l.quota.max_vms,
    maxCores: l.quota.max_cores,
    maxMemoryMb: l.quota.max_memory_mb,
    maxDiskGb: l.quota.max_disk_gb,
    vmCores: l.limits.max_cores,
    vmMemoryMb: l.limits.max_memory_mb,
    vmDiskGb: l.limits.max_disk_gb,
  };
}

const FIELDS = [
  "maxVms",
  "maxCores",
  "maxMemoryMb",
  "maxDiskGb",
  "vmCores",
  "vmMemoryMb",
  "vmDiskGb",
] as const;

/**
 * Ask for higher limits on a cluster. Each number is the new value wanted (0 or
 * the current value = no change); the infrastructure team decides.
 */
export async function requestIncrease(who: Who, input: z.input<typeof IncreaseRequest>) {
  const body = IncreaseRequest.parse(input);
  const c = core();
  const cluster = c.findCluster(body.clusterId);
  if (!cluster || !canUse(cluster, who)) throw new HttpError(404, "cluster not found");
  const now = current(await limitsFor(cluster, who.id));
  const want = { ...now };
  for (const f of FIELDS) {
    // An unlimited total (0) cannot be raised, and nothing may go down this way.
    if (f.startsWith("max") && now[f] === 0) continue;
    if (body[f] && body[f] < now[f]) throw new HttpError(422, "a request can only raise limits");
    if (body[f]) want[f] = body[f];
  }
  if (FIELDS.every((f) => want[f] === now[f])) throw new HttpError(422, "that is what you already have");
  if (await db.quotaGrant.findFirst({ where: { userId: who.id, clusterId: cluster.id, status: "pending" } }))
    throw new HttpError(409, "you already have a request waiting on this cluster");
  const grant = await db.quotaGrant.create({
    data: { clusterId: cluster.id, userId: who.id, ...want, justification: body.justification },
  });
  await c.audit(who.id, "request-increase", cluster.id, FIELDS.map((f) => `${f}=${want[f]}`).join(" "));
  return { id: grant.id };
}

export async function increaseOut(g: QuotaGrant & { user: User }) {
  const cluster = core().findCluster(g.clusterId);
  const now = cluster ? current(await limitsFor(cluster, g.userId)) : null;
  return {
    id: g.id,
    clusterId: g.clusterId,
    clusterName: cluster?.name ?? g.clusterId,
    user: toPublicUser(g.user),
    status: g.status,
    justification: g.justification,
    reviewNote: g.reviewNote,
    requested: Object.fromEntries(FIELDS.map((f) => [f, g[f]])) as Amounts,
    /** What the person has today, for comparison. */
    current: now,
    createdAt: g.createdAt.toISOString(),
    decidedAt: g.decidedAt?.toISOString() ?? null,
  };
}

/** Raised limits in force, newest first. */
export async function activeIncreases() {
  const rows = await db.quotaGrant.findMany({
    where: { status: "approved" },
    include: { user: true },
    orderBy: { decidedAt: "desc" },
  });
  return Promise.all(rows.map(increaseOut));
}

export const IncreaseReview = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(1000).default(""),
  /** Approve different numbers from the ones asked for. */
  amounts: z
    .object({
      maxVms: amount,
      maxCores: amount,
      maxMemoryMb: amount,
      maxDiskGb: amount,
      vmCores: amount,
      vmMemoryMb: amount,
      vmDiskGb: amount,
    })
    .partial()
    .default({}),
});

export async function reviewIncrease(who: Who, id: string, input: z.input<typeof IncreaseReview>) {
  const body = IncreaseReview.parse(input);
  const c = core();
  const grant = await db.quotaGrant.findFirst({ where: { id, status: "pending" } });
  if (!grant) throw new HttpError(404, "nothing to review");
  const name = c.findCluster(grant.clusterId)?.name ?? grant.clusterId;
  const decided = { reviewNote: body.note, reviewedById: who.id, decidedAt: new Date() };
  if (!body.approve) {
    await db.quotaGrant.update({ where: { id }, data: { ...decided, status: "rejected" } });
    await c.audit(who.id, "reject-increase", grant.clusterId, grant.userId);
    await notify(grant.userId, {
      kind: "limits.rejected",
      title: `Your request for higher limits on ${name} was declined`,
      body: body.note,
      link: "/",
    });
    return;
  }
  await db.$transaction([
    // One set of raised limits per person per cluster: the newest replaces the last.
    db.quotaGrant.updateMany({
      where: { userId: grant.userId, clusterId: grant.clusterId, status: "approved" },
      data: { status: "superseded" },
    }),
    db.quotaGrant.update({ where: { id }, data: { ...decided, ...body.amounts, status: "approved" } }),
  ]);
  await c.audit(
    who.id,
    "approve-increase",
    grant.clusterId,
    `${grant.userId} ${FIELDS.map((f) => `${f}=${body.amounts[f] ?? grant[f]}`).join(" ")}`,
  );
  await notify(grant.userId, {
    kind: "limits.approved",
    title: `Your limits on ${name} were raised`,
    body: body.note,
    link: "/",
  });
}

/** Put someone back on the cluster's own limits. Their existing VMs are not touched. */
export async function revokeIncrease(who: Who, id: string) {
  const grant = await db.quotaGrant.findFirst({ where: { id, status: "approved" } });
  if (!grant) throw new HttpError(404, "no raised limits with that id");
  await db.quotaGrant.update({ where: { id }, data: { status: "revoked" } });
  await core().audit(who.id, "revoke-increase", grant.clusterId, grant.userId);
}
