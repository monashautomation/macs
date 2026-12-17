import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { resetEnvForTests } from "@/env";
import { db } from "@/lib/db";
import { missingPrivileges, PRIVS_8, PRIVS_9 } from "@/lib/proxmox-privileges";
import { Core } from "@/server/core";
import * as cl from "@/server/handlers/clusters";
import * as infra from "@/server/handlers/infra";
import * as h from "@/server/handlers/vms";
import { ProxmoxClient } from "@/server/proxmox/client";
import { MockProxmox } from "@/server/proxmox/mock";
import { open, seal } from "@/server/secretbox";
import { loadClusters, seedClusters } from "@/server/services/clusters";
import { expectHttp, hasDb, KEY, Portal } from "./portal";

const SECRET = "11111111-2222-3333-4444-555555555555";
const real = {
  name: "Site B",
  kind: "research",
  endpoint: "https://pve.site-b.example:8006",
  token_id: "portal@pve!macs",
  approval: "required",
  storage: "tank",
};
const sim = {
  name: "Sandbox",
  kind: "homelab",
  driver: "mock",
  approval: "none",
  quota: { max_vms: 1, max_cores: 2 },
  limits: { max_cores: 2, max_memory_mb: 4096, max_disk_gb: 40 },
  templates: [{ id: "ubuntu", name: "Ubuntu", vmid: 9000 }],
};

describe("token privileges", () => {
  const all = Object.fromEntries(PRIVS_9.split(" ").map((p) => [p, 1]));
  it("accepts a role granted at the root, on either Proxmox generation", () => {
    expect(missingPrivileges({ "/": all }, true)).toEqual([]);
    const v8 = Object.fromEntries(PRIVS_8.split(" ").map((p) => [p, 1]));
    expect(missingPrivileges({ "/": v8 }, true)).toEqual([]);
  });
  it("names what is missing and where, and needs Mapping.Use only for a GPU mapping", () => {
    const { "VM.Snapshot": _s, "Mapping.Use": _m, ...rest } = all;
    expect(missingPrivileges({ "/": rest }, false)).toEqual(["VM.Snapshot on /vms"]);
    expect(missingPrivileges({ "/": rest }, true)).toEqual([
      "VM.Snapshot on /vms",
      "Mapping.Use on /mapping/pci",
    ]);
    // Granted only on /vms: storage, nodes and networking are missing.
    expect(missingPrivileges({ "/vms": all }, false)).toEqual([
      "Datastore.AllocateSpace on /storage",
      "Datastore.Audit on /storage",
      "Sys.Audit on /nodes",
      "SDN.Use on /sdn",
    ]);
    const { "VM.GuestAgent.Audit": _a, ...noAgent } = all;
    expect(missingPrivileges({ "/": noAgent }, false)).toEqual([
      "VM.GuestAgent.Audit + VM.GuestAgent.Unrestricted (Proxmox VE 9) or VM.Monitor (VE 8) on /vms",
    ]);
  });
});

describe("secret box", () => {
  it("round-trips and refuses anything it did not seal", () => {
    const sealed = seal(SECRET);
    expect(sealed).not.toContain(SECRET);
    expect(open(sealed)).toBe(SECRET);
    expect(seal(SECRET)).not.toBe(sealed); // fresh nonce each time
    expect(open(`${sealed.slice(0, -4)}AAAA`)).toBeNull();
    expect(open("plain text")).toBeNull();
  });
});

describe.skipIf(!hasDb)("clusters managed in the app", () => {
  let p: Portal;
  beforeEach(async () => {
    p = await Portal.create();
  });

  it("adds a cluster with an encrypted secret that no API or log gives back", async () => {
    const admin = p.who("admin");
    await expectHttp(cl.createCluster(admin, { id: "Site B", config: real, secret: SECRET }), 500).catch(
      () => {},
    );
    await expectHttp(cl.createCluster(admin, { id: "site-b", config: real }), 422, /token_id\/token_secret/);
    await expectHttp(
      cl.createCluster(admin, { id: "site-b", config: { ...real, endpoint: "" }, secret: SECRET }),
      422,
    );
    await cl.createCluster(admin, {
      id: "site-b",
      config: { ...real, token_secret: "ignored" },
      secret: SECRET,
    });
    await expectHttp(cl.createCluster(admin, { id: "site-b", config: real, secret: SECRET }), 409);

    // In service straight away, with the real client and the secret in memory only.
    expect(p.core.driver("site-b")).toBeInstanceOf(ProxmoxClient);
    expect(p.core.cluster("site-b")).toMatchObject({ name: "Site B", token_secret: SECRET, storage: "tank" });
    const row = await db.cluster.findUniqueOrThrow({ where: { id: "site-b" } });
    expect(JSON.stringify(row)).not.toContain(SECRET);
    expect(JSON.stringify(row.config)).not.toContain("ignored");
    expect(open(row.secretEnc)).toBe(SECRET);

    const listed = (await cl.adminClusters()).find((c) => c.id === "site-b")!;
    expect(listed).toMatchObject({ hasSecret: true, problem: null, vmCount: 0 });
    expect(JSON.stringify(listed)).not.toContain(SECRET);
    expect(JSON.stringify(await db.audit.findMany())).not.toContain(SECRET);
    // Members allowed on it see it; nobody sees its connection details.
    const seen = (await h.listClusters(p.who("alice"))).find((c) => c.id === "site-b")!;
    expect(seen).toMatchObject({ name: "Site B", approval: "required" });
    expect(JSON.stringify(seen)).not.toMatch(/pve\.site-b|portal@pve/);
  });

  it("changes a cluster's policy from the admin page, keeping its secret", async () => {
    const admin = p.who("admin");
    await cl.createCluster(admin, { id: "site-b", config: real, secret: SECRET });
    await cl.updateCluster(admin, "site-b", {
      config: { ...real, approval: "none", quota: { max_vms: 5 }, allowed_groups: ["students"] },
    });
    expect(p.core.cluster("site-b")).toMatchObject({
      approval: "none",
      token_secret: SECRET,
      quota: { max_vms: 5 },
    });
    expect((await h.listClusters(p.who("alice"))).some((c) => c.id === "site-b")).toBe(false); // not in the group
    expect((await h.listClusters(p.who("sam"))).find((c) => c.id === "site-b")?.approval).toBe("none");
    const edit = (await db.audit.findMany({ where: { action: "edit-cluster" } }))[0]!;
    expect(edit.detail.split(", ").sort()).toEqual(["allowed_groups", "approval", "quota"]);

    // A secret read from the environment instead (how OpenBao-managed tokens arrive).
    process.env.SITE_B_TOKEN = "from-env";
    await cl.updateCluster(admin, "site-b", { config: real, secretEnv: "SITE_B_TOKEN" });
    expect(p.core.cluster("site-b").token_secret).toBe("from-env");
    expect((await db.cluster.findUniqueOrThrow({ where: { id: "site-b" } })).secretEnc).toBe("");
    delete process.env.SITE_B_TOKEN;
    const fresh = new Core({ clusters: [] });
    expect((await loadClusters(fresh)).get("site-b")).toMatch(/SITE_B_TOKEN is not set/);
    expect(fresh.findCluster("site-b")).toBeUndefined(); // out of service, not half-working
    expect((await cl.adminClusters()).find((c) => c.id === "site-b")?.problem).toMatch(/SITE_B_TOKEN/);
    await expectHttp(cl.updateCluster(admin, "nope", { config: real }), 404);
    await expectHttp(cl.updateCluster(p.who("admin"), "site-b", { config: { ...real, name: "" } }), 422);
  });

  it("tests a connection without saving, and runs a whole new cluster end to end", async () => {
    const admin = p.who("admin");
    const tried = await cl.testCluster({ config: sim });
    expect(tried).toMatchObject({ ok: true, firewall: true, templates: [{ vmid: 9000 }] });
    // It finds what the form offers, and the simulated token holds every privilege.
    expect(tried).toMatchObject({
      missing: [],
      found: { bridges: ["vmbr0"], mappings: [], vmids: { free: [1000, 1999] } },
    });
    if (tried.ok) expect(tried.found.storages.map((s) => s.storage)).toContain("local-lvm");
    expect(await db.cluster.count()).toBe(0);

    await cl.createCluster(admin, { id: "sandbox", config: sim });
    expect(p.core.driver("sandbox")).toBeInstanceOf(MockProxmox);
    await infra.addImage(
      admin,
      infra.ImageCreate.parse({ clusterId: "sandbox", kind: "template", name: "Ubuntu", vmid: 9000 }),
    );
    const image = (await h.listClusters(p.who("sam"))).find((c) => c.id === "sandbox")!.images[0]!;
    const vm = await p.run(
      h.createVm(p.who("sam"), {
        clusterId: "sandbox",
        name: "first",
        imageSlug: image.id,
        cores: 1,
        memoryMb: 1024,
        diskGb: 10,
        sshPublicKey: KEY,
      }),
    );
    expect(await h.vmDetail(p.who("sam"), vm.id)).toMatchObject({ status: "active", power: "running" });

    // Editing it keeps the simulated VMs; deleting it waits until it is empty.
    const drv = p.core.driver("sandbox");
    await cl.updateCluster(admin, "sandbox", { config: { ...sim, name: "Sandbox 2" } });
    expect(p.core.driver("sandbox")).toBe(drv);
    expect(p.core.cluster("sandbox").name).toBe("Sandbox 2");
    await expectHttp(cl.deleteCluster(admin, "sandbox"), 409, /1 VM/);
    await p.run(h.deleteVm(p.who("sam"), vm.id));
    await cl.deleteCluster(admin, "sandbox");
    expect(p.core.findCluster("sandbox")).toBeUndefined();
    expect(await db.image.count({ where: { clusterId: "sandbox" } })).toBe(0);
  });

  it("imports the seed file once and never overwrites what was changed in the app", async () => {
    const dir = mkdtempSync(join(tmpdir(), "macs-seed-"));
    writeFileSync(
      join(dir, "config.yaml"),
      `clusters:
  - { id: seeded, name: From file, endpoint: "https://pve:8006", token_id: "a@pve!b", token_secret: "\${SEED_TOKEN}" }
  - { id: lab, name: Lab, driver: mock, approval: none }
`,
    );
    process.env.MACS_CONFIG = join(dir, "config.yaml");
    process.env.SEED_TOKEN = "seed-secret";
    resetEnvForTests();
    try {
      await seedClusters();
      const row = await db.cluster.findUniqueOrThrow({ where: { id: "seeded" } });
      expect(row).toMatchObject({ secretEnv: "SEED_TOKEN", secretEnc: "" }); // the reference, not the value
      expect(JSON.stringify(row)).not.toContain("seed-secret");
      const fresh = new Core({ clusters: [] });
      expect((await loadClusters(fresh)).size).toBe(0);
      expect(fresh.cluster("seeded").token_secret).toBe("seed-secret");
      expect(fresh.cfg.clusters.map((c) => c.id)).toEqual(["seeded", "lab"]);

      await cl.updateCluster(p.who("admin"), "lab", { config: { name: "Renamed", driver: "mock" } });
      await seedClusters();
      expect((await db.cluster.findUniqueOrThrow({ where: { id: "lab" } })).config).toMatchObject({
        name: "Renamed",
      });
    } finally {
      delete process.env.MACS_CONFIG;
      delete process.env.SEED_TOKEN;
      resetEnvForTests();
    }
  });

  it("lets people ask for higher limits, which infrastructure approves, adjusts or takes back", async () => {
    const [admin, sam, bob] = [p.who("admin"), p.who("sam"), p.who("bob")];
    const quota = async (who = sam) => (await h.listClusters(who)).find((c) => c.id === "homelab")!;
    expect(await quota()).toMatchObject({ quota: { maxVms: 2, maxCores: 4 }, limitsRaised: false });
    await p.makeVm("sam", "homelab", "one", false);
    await p.makeVm("sam", "homelab", "two", false);
    const third = {
      clusterId: "homelab",
      name: "three",
      imageSlug: "ubuntu",
      cores: 2,
      memoryMb: 2048,
      diskGb: 30,
      sshPublicKey: KEY,
    };
    await expectHttp(h.createVm(sam, third), 422, /quota/);

    await expectHttp(
      cl.requestIncrease(sam, { clusterId: "homelab", maxVms: 4, justification: "" }),
      500,
    ).catch(() => {});
    await expectHttp(
      cl.requestIncrease(sam, { clusterId: "homelab", maxVms: 1, justification: "x" }),
      422,
      /raise/,
    );
    await expectHttp(
      cl.requestIncrease(sam, { clusterId: "homelab", maxVms: 2, justification: "x" }),
      422,
      /already/,
    );
    await expectHttp(cl.requestIncrease(sam, { clusterId: "nope", maxVms: 9, justification: "x" }), 404);
    await cl.requestIncrease(sam, {
      clusterId: "homelab",
      maxVms: 4,
      maxCores: 16,
      justification: "k8s lab",
    });
    await expectHttp(cl.requestIncrease(sam, { clusterId: "homelab", maxVms: 5, justification: "x" }), 409);
    expect((await quota()).pendingIncrease).toBe(true);
    await expectHttp(h.createVm(sam, third), 422, /quota/); // asking changes nothing by itself

    const [req] = (await infra.approvals()).increases;
    expect(req).toMatchObject({
      clusterName: "Homelab",
      user: { name: "sam" },
      justification: "k8s lab",
      requested: { maxVms: 4, maxCores: 16, maxMemoryMb: 0 }, // memory is unlimited here: left alone
      current: { maxVms: 2, maxCores: 4 },
    });
    // Approved, but with fewer cores than asked for.
    await cl.reviewIncrease(admin, req!.id, { approve: true, note: "8 is plenty", amounts: { maxCores: 8 } });
    expect(await quota()).toMatchObject({
      quota: { maxVms: 4, maxCores: 8, maxMemoryMb: 0 },
      limitsRaised: true,
      pendingIncrease: false,
    });
    expect((await quota(bob)).quota).toMatchObject({ maxVms: 2, maxCores: 4 }); // only sam's
    await p.run(h.createVm(sam, third));
    expect((await h.listVms(sam, "mine")).filter((v) => v.status === "active")).toHaveLength(3);

    // A larger single VM needs the per-VM ceiling raised too.
    await expectHttp(h.createVm(sam, { ...third, name: "big", cores: 6 }), 422, /per-VM limit/);
    await cl.requestIncrease(sam, {
      clusterId: "homelab",
      vmCores: 8,
      maxCores: 16,
      justification: "one big VM",
    });
    await cl.reviewIncrease(admin, (await infra.approvals()).increases[0]!.id, {
      approve: false,
      note: "not now",
    });
    expect((await quota()).limits.maxCores).toBe(4);

    const active = await cl.activeIncreases();
    expect(active).toHaveLength(1);
    await cl.revokeIncrease(admin, active[0]!.id);
    expect(await quota()).toMatchObject({ quota: { maxVms: 2, maxCores: 4 }, limitsRaised: false });
    expect((await h.listVms(sam, "mine")).filter((v) => v.status === "active")).toHaveLength(3); // VMs stay
    await expectHttp(h.createVm(sam, { ...third, name: "four" }), 422, /quota/);
    const kinds = (await db.notification.findMany({ where: { userId: sam.id } })).map((n) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(["limits.approved", "limits.rejected"]));
  });
});
