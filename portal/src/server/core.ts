import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { ClusterConfig, MacsConfig } from "@/server/config";
import { MockProxmox } from "@/server/proxmox/mock";
import type { ConsoleStream, ProxmoxDriver, PveVm } from "@/server/proxmox/types";

export type Log = (msg: string) => void;

/** The VM already has an operation in flight. */
export class Busy extends Error {}

/**
 * Process-wide engine state: Proxmox drivers, short-lived caches, locks,
 * running jobs and parked console sessions. All of it is in memory, which is
 * why the app runs as a single replica.
 */
export class Core {
  readonly drivers: Map<string, ProxmoxDriver>;
  /** Wakes the scheduler early (set by the scheduler loop). */
  kick: () => void = () => {};
  private readonly cache = new Map<string, { at: number; value: unknown }>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly tasks = new Set<Promise<unknown>>();
  /**
   * Things a provisioning job needs that must never be stored: the generated
   * first-login password, and whether to publish the setup's ports. Held only
   * until the job picks them up.
   */
  private readonly intents = new Map<string, { password?: string; publish?: boolean }>();
  private readonly consoles = new Map<
    string,
    { userId: string; stream: ConsoleStream; timer: NodeJS.Timeout }
  >();

  constructor(
    readonly cfg: MacsConfig,
    drivers?: Map<string, ProxmoxDriver>,
  ) {
    this.drivers = drivers ?? new Map();
  }

  /**
   * Add a cluster, or replace its settings. Clusters come from the database
   * (services/clusters.ts) and can change while the app runs.
   */
  setCluster(cfg: ClusterConfig, driver?: ProxmoxDriver) {
    const at = this.cfg.clusters.findIndex((c) => c.id === cfg.id);
    if (at >= 0) this.cfg.clusters[at] = cfg;
    else this.cfg.clusters.push(cfg);
    const current = this.drivers.get(cfg.id);
    if (driver) this.drivers.set(cfg.id, driver);
    // A simulated cluster keeps its pretend VMs when its settings change.
    else if (current instanceof MockProxmox && cfg.driver === "mock") current.cfg = cfg;
    else this.drivers.set(cfg.id, this.driverFactory(cfg));
    this.invalidate(cfg.id);
  }

  removeCluster(id: string) {
    this.cfg.clusters = this.cfg.clusters.filter((c) => c.id !== id);
    this.drivers.delete(id);
    this.invalidate(id);
  }

  /** Set by services/clusters.ts (avoids importing the Proxmox client here twice over). */
  driverFactory: (cfg: ClusterConfig) => ProxmoxDriver = () => {
    throw new Error("no driver factory");
  };

  cluster(id: string): ClusterConfig {
    const c = this.cfg.clusters.find((x) => x.id === id);
    if (!c) throw new Error(`unknown cluster ${id}`);
    return c;
  }

  findCluster(id: string): ClusterConfig | undefined {
    return this.cfg.clusters.find((x) => x.id === id);
  }

  driver(id: string): ProxmoxDriver {
    const d = this.drivers.get(id);
    if (!d) throw new Error(`unknown cluster ${id}`);
    return d;
  }

  // -- short-lived cache for live Proxmox reads ---------------------------

  async cached<T>(clusterId: string, key: string, fetch: () => Promise<T>, maxAgeMs = 5000): Promise<T> {
    const k = `${clusterId}\u0000${key}`;
    const hit = this.cache.get(k);
    if (hit && Date.now() - hit.at < maxAgeMs) return hit.value as T;
    const value = await fetch();
    this.cache.set(k, { at: Date.now(), value });
    return value;
  }

  invalidate(clusterId: string) {
    for (const k of this.cache.keys()) if (k.startsWith(`${clusterId}\u0000`)) this.cache.delete(k);
  }

  liveVms(clusterId: string): Promise<Map<number, PveVm>> {
    return this.cached(
      clusterId,
      "vms",
      async () => new Map((await this.driver(clusterId).vms()).map((v) => [v.vmid, v])),
    );
  }

  // -- locks ---------------------------------------------------------------

  /** Run `fn` after everything already queued under `key` has finished. */
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    this.locks.set(key, tail);
    void tail.then(() => {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    });
    return run;
  }

  // -- audit + jobs --------------------------------------------------------

  async audit(userId: string | null, action: string, target = "", detail = "") {
    await db.audit.create({ data: { userId, action, target, detail } });
  }

  async vmBusy(vmId: string): Promise<boolean> {
    return (await db.job.count({ where: { vmId, status: "running" } })) > 0;
  }

  /** Registers a job. A VM can have one running job: the database enforces it. */
  async createJob(
    kind: string,
    vm: { id: string; name: string } | null,
    userId: string | null,
  ): Promise<string> {
    try {
      const job = await db.job.create({ data: { kind, vmId: vm?.id ?? null, userId }, select: { id: true } });
      return job.id;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        throw new Busy(`${vm?.name ?? "that VM"} already has an operation in progress`);
      }
      throw e;
    }
  }

  /** Like createJob, for automatic work: null when the VM is busy (try again next pass). */
  async tryJob(kind: string, vm: { id: string; name: string }): Promise<string | null> {
    try {
      return await this.createJob(kind, vm, null);
    } catch (e) {
      if (e instanceof Busy) return null;
      throw e;
    }
  }

  /** Runs fn, streaming its log lines into the job row. Resolves to success. */
  async runJob(jobId: string, fn: (log: Log) => Promise<void>): Promise<boolean> {
    let queue: Promise<unknown> = Promise.resolve();
    const write: Log = (msg) => {
      const line = `${new Date().toISOString().slice(11, 19)} ${msg}\n`;
      queue = queue
        .then(() => db.$executeRaw`UPDATE jobs SET log = log || ${line} WHERE id = ${jobId}`)
        .catch((err) => logger.error({ err, jobId }, "could not write job log"));
    };
    let error = "";
    try {
      await fn(write);
    } catch (e) {
      error = (e as Error)?.message || String(e);
      logger.warn({ jobId, error }, "job failed");
      write(`FAILED: ${error}`);
    }
    await queue;
    const job = await db.job.update({
      where: { id: jobId },
      data: { status: error ? "failed" : "succeeded", error, finishedAt: new Date() },
      select: { vm: { select: { clusterId: true } } },
    });
    if (job.vm) this.invalidate(job.vm.clusterId);
    return !error;
  }

  spawnJob(jobId: string, fn: (log: Log) => Promise<void>) {
    const task = this.runJob(jobId, fn).catch((err) => logger.error({ err, jobId }, "job runner crashed"));
    this.tasks.add(task);
    void task.finally(() => this.tasks.delete(task));
  }

  /** Track background work that spans several jobs, so shutdown and tests can wait for it. */
  background(work: () => Promise<void>) {
    const task = work().catch((err) => logger.error({ err }, "background task crashed"));
    this.tasks.add(task);
    void task.finally(() => this.tasks.delete(task));
  }

  /** Test hook: wait for every background job to finish. */
  async waitJobs() {
    while (this.tasks.size) await Promise.allSettled([...this.tasks]);
  }

  /** At startup: nothing in memory survives a restart, so close out orphans. */
  async recover() {
    await db.job.updateMany({
      where: { status: "running" },
      data: { status: "failed", error: "interrupted by a restart", finishedAt: new Date() },
    });
    await db.vm.updateMany({
      where: { status: "provisioning" },
      data: { status: "error", error: "provisioning was interrupted by a restart" },
    });
  }

  setIntent(vmId: string, intent: { password?: string; publish?: boolean }) {
    this.intents.set(vmId, intent);
  }

  takeIntent(vmId: string): { password?: string; publish?: boolean } {
    const intent = this.intents.get(vmId) ?? {};
    this.intents.delete(vmId);
    return intent;
  }

  // -- consoles ------------------------------------------------------------

  /** Park an open console until its owner's websocket claims it (once). */
  holdConsole(userId: string, stream: ConsoleStream, ttlMs = 20_000): string {
    const token = randomBytes(32).toString("base64url");
    const timer = setTimeout(() => {
      if (this.consoles.delete(token)) stream.close();
    }, ttlMs);
    this.consoles.set(token, { userId, stream, timer });
    return token;
  }

  claimConsole(token: string): { userId: string; stream: ConsoleStream } | undefined {
    const entry = this.consoles.get(token);
    if (!entry) return undefined;
    this.consoles.delete(token);
    clearTimeout(entry.timer);
    return entry;
  }
}

const globalForCore = globalThis as unknown as { macsCore?: Core };

/** One engine per process, shared by route handlers and instrumentation. */
export function core(): Core {
  // Starts empty: boot() loads the clusters from the database.
  globalForCore.macsCore ??= new Core({ clusters: [] });
  return globalForCore.macsCore;
}

/** Test hook. */
export function setCoreForTests(c: Core | undefined) {
  globalForCore.macsCore = c;
}
