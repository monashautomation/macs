import type { Cluster as ClusterRow } from "@prisma/client";
import { z } from "zod";
import { env } from "@/env";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { missingPrivileges } from "@/lib/proxmox-privileges";
import { type ClusterConfig, clusterSchema, seedFile } from "@/server/config";
import type { Core } from "@/server/core";
import { ProxmoxClient } from "@/server/proxmox/client";
import { MockProxmox } from "@/server/proxmox/mock";
import { type ProxmoxDriver, ProxmoxError } from "@/server/proxmox/types";
import { open, seal } from "@/server/secretbox";

/**
 * Clusters live in the database and are managed in the app. Each row holds the
 * cluster's settings and, separately, its API secret: either encrypted, or the
 * name of an environment variable to read it from.
 */

export class ClusterError extends Error {}

const SECRET_KEYS = ["token_secret", "password"] as const;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A cluster's settings as stored: never with a secret in them. */
function withoutSecrets(config: Record<string, unknown>): Record<string, unknown> {
  const out = { ...config };
  for (const k of SECRET_KEYS) delete out[k];
  return out;
}

function secretOf(row: Pick<ClusterRow, "secretEnc" | "secretEnv">): { value: string; problem?: string } {
  if (row.secretEnv) {
    const value = process.env[row.secretEnv] ?? "";
    return value ? { value } : { value: "", problem: `environment variable ${row.secretEnv} is not set` };
  }
  if (!row.secretEnc) return { value: "" };
  const value = open(row.secretEnc);
  return value === null
    ? {
        value: "",
        problem: "its saved secret can no longer be read (the app secret changed); enter it again",
      }
    : { value };
}

/** The usable cluster config for a row, with its secret filled in. Throws ClusterError with the reason. */
export function toConfig(row: ClusterRow): ClusterConfig {
  const stored = (row.config ?? {}) as Record<string, unknown>;
  const secret = secretOf(row);
  if (secret.problem && stored.driver !== "mock") throw new ClusterError(secret.problem);
  const field = stored.username ? "password" : "token_secret";
  const parsed = clusterSchema.safeParse({ ...stored, id: row.id, [field]: secret.value });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ClusterError(`${issue?.path.join(".") || "settings"}: ${issue?.message ?? "invalid"}`);
  }
  return parsed.data;
}

export function makeDriver(cfg: ClusterConfig): ProxmoxDriver {
  if (cfg.driver !== "mock") return new ProxmoxClient(cfg);
  // A simulated cluster remembers its pretend VMs across restarts in development; tests start clean.
  return env().NODE_ENV === "test"
    ? new MockProxmox(cfg)
    : new MockProxmox(cfg, { delayMs: 600, demo: true, stateFile: `.mock-state-${cfg.id}.json` });
}

/** First start: bring in clusters from the optional seed file. Rows that exist are never touched. */
export async function seedClusters() {
  const { clusters, secretEnv } = seedFile();
  const have = new Set((await db.cluster.findMany({ select: { id: true } })).map((c) => c.id));
  for (const c of clusters) {
    if (have.has(c.id)) continue;
    const ref = secretEnv.get(c.id) ?? "";
    const secret = c.token_secret || c.password;
    await db.cluster.create({
      data: {
        id: c.id,
        config: withoutSecrets(c) as object,
        secretEnv: ref,
        secretEnc: !ref && secret ? seal(secret) : "",
      },
    });
    logger.info({ cluster: c.id }, "imported cluster from the seed file");
  }
}

/** Make the engine's clusters match the database. Returns the clusters that could not be loaded, and why. */
export async function loadClusters(core: Core): Promise<Map<string, string>> {
  core.driverFactory = makeDriver;
  const rows = await db.cluster.findMany({ orderBy: { createdAt: "asc" } });
  const problems = new Map<string, string>();
  const seen = new Set<string>();
  for (const row of rows) {
    try {
      core.setCluster(toConfig(row));
      seen.add(row.id);
    } catch (e) {
      if (!(e instanceof ClusterError)) throw e;
      problems.set(row.id, e.message);
      logger.error({ cluster: row.id, reason: e.message }, "cluster not loaded");
    }
  }
  for (const c of [...core.cfg.clusters]) if (!seen.has(c.id)) core.removeCluster(c.id);
  return problems;
}

export const ClusterInput = z.object({
  /** The cluster's settings (see clusterSchema); any secret in here is ignored. */
  config: z.record(z.string(), z.unknown()),
  /** A new API token secret or password. Omit to keep the saved one. */
  secret: z.string().max(1000).optional(),
  /** Or read it from this environment variable. "" switches back to a saved secret. */
  secretEnv: z.union([z.literal(""), z.string().regex(ENV_NAME)]).optional(),
});
export type ClusterInput = z.infer<typeof ClusterInput>;

function prepare(input: ClusterInput, existing: ClusterRow | null) {
  const stored = withoutSecrets(input.config);
  if (stored.driver === "mock" && !env().MOCK_CLUSTERS) {
    throw new ClusterError("simulated clusters are switched off here (MOCK_CLUSTERS)");
  }
  const secretEnv = input.secretEnv ?? existing?.secretEnv ?? "";
  const secretEnc = secretEnv ? "" : input.secret ? seal(input.secret) : (existing?.secretEnc ?? "");
  return { stored, secretEnv, secretEnc };
}

/** Validate and store a cluster, then put it into service. */
export async function saveCluster(core: Core, id: string, input: ClusterInput): Promise<ClusterConfig> {
  const existing = await db.cluster.findUnique({ where: { id } });
  const { stored, secretEnv, secretEnc } = prepare(input, existing);
  const row = { id, config: stored as object, secretEnv, secretEnc } as ClusterRow;
  const config = toConfig(row); // throws ClusterError if anything is wrong
  core.driverFactory = makeDriver;
  await db.cluster.upsert({
    where: { id },
    create: { id, config: withoutSecrets(config) as object, secretEnv, secretEnc },
    update: { config: withoutSecrets(config) as object, secretEnv, secretEnc },
  });
  core.setCluster(config);
  return config;
}

/** Try a cluster's connection without saving anything. */
/**
 * What the form can offer from the cluster itself: storages, bridges, GPU
 * mappings and a free VM ID range. Each part that Proxmox refuses is empty.
 */
async function discover(
  drv: ProxmoxDriver,
  nodes: { node: string; status: string }[],
  vms: { vmid: number }[],
) {
  const online = nodes.filter((n) => n.status === "online").map((n) => n.node);
  const [storages, mappings, bridgeLists] = await Promise.all([
    drv.storages().catch(() => []),
    drv.pciMappings().catch(() => []),
    Promise.all(online.map((n) => drv.bridges(n).catch(() => [] as string[]))),
  ]);
  const used = vms.map((v) => v.vmid);
  // The first block of a thousand IDs, from 1000 up, that nothing uses yet.
  let block = 1;
  while (block < 99 && used.some((id) => id >= block * 1000 && id <= block * 1000 + 999)) block++;
  return {
    storages,
    bridges: [...new Set(bridgeLists.flat())].sort(),
    mappings: mappings.map((m) => ({ id: m.id, description: m.description, devices: m.devices })),
    vmids: { used, free: [block * 1000, block * 1000 + 999] as [number, number] },
  };
}

export async function probe(input: ClusterInput, existingId?: string) {
  const existing = existingId ? await db.cluster.findUnique({ where: { id: existingId } }) : null;
  const { stored, secretEnv, secretEnc } = prepare(input, existing);
  const config = toConfig({ id: existingId ?? "probe", config: stored, secretEnv, secretEnc } as ClusterRow);
  const drv: ProxmoxDriver =
    config.driver === "mock"
      ? new MockProxmox({ ...config, id: `probe-${config.id}` })
      : new ProxmoxClient(config);
  try {
    const [nodes, vms] = [await drv.nodes(), await drv.vms()];
    // Reading the firewall options and the token's privileges need rights of
    // their own; a refusal is reported, not a failed connection.
    const firewall = await drv.clusterFirewallEnabled().catch(() => null);
    const perms = await drv.permissions().catch(() => null);
    return {
      ok: true as const,
      nodes: nodes.map((n) => ({ node: n.node, status: n.status })),
      templates: vms.filter((v) => v.template).map((v) => ({ vmid: v.vmid, name: v.name })),
      vmCount: vms.filter((v) => !v.template).length,
      firewall,
      /** Required privileges the token lacks; null if Proxmox would not say. */
      missing: perms ? missingPrivileges(perms, !!config.gpu.mapping) : null,
      found: await discover(drv, nodes, vms),
    };
  } catch (e) {
    if (!(e instanceof ProxmoxError)) throw e;
    return { ok: false as const, error: e.message };
  }
}

type Limits = ClusterConfig["limits"];
type Quota = ClusterConfig["quota"];

/**
 * The limits that apply to one person on a cluster: the cluster's own, raised
 * by their approved increase if they have one.
 */
export async function limitsFor(
  cluster: ClusterConfig,
  userId: string,
): Promise<{ limits: Limits; quota: Quota; raised: boolean }> {
  const grant = await db.quotaGrant.findFirst({
    where: { clusterId: cluster.id, userId, status: "approved" },
    orderBy: { decidedAt: "desc" },
  });
  if (!grant) return { limits: cluster.limits, quota: cluster.quota, raised: false };
  // A quota of 0 means unlimited, and an increase never takes that away.
  const quota = (own: number, granted: number) => (own === 0 ? 0 : Math.max(own, granted));
  return {
    raised: true,
    limits: {
      max_cores: Math.max(cluster.limits.max_cores, grant.vmCores),
      max_memory_mb: Math.max(cluster.limits.max_memory_mb, grant.vmMemoryMb),
      max_disk_gb: Math.max(cluster.limits.max_disk_gb, grant.vmDiskGb),
    },
    quota: {
      max_vms: quota(cluster.quota.max_vms, grant.maxVms),
      max_cores: quota(cluster.quota.max_cores, grant.maxCores),
      max_memory_mb: quota(cluster.quota.max_memory_mb, grant.maxMemoryMb),
      max_disk_gb: quota(cluster.quota.max_disk_gb, grant.maxDiskGb),
    },
  };
}
