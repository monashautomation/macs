"use client";

import { Badge } from "@monashautomation/ui/badge";
import { Button } from "@monashautomation/ui/button";
import { ChoiceCard } from "@monashautomation/ui/choice-card";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { Input } from "@monashautomation/ui/input";
import { PageHeader } from "@monashautomation/ui/page-header";
import { SectionCard } from "@monashautomation/ui/section-card";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { Switch } from "@monashautomation/ui/switch";
import { Textarea } from "@monashautomation/ui/textarea";
import { Plus, Server } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { useConfirm } from "@/components/providers";
import {
  type AdminCluster,
  api,
  type ClusterProbe,
  useAct,
  useAdminClusters,
  useOverview,
  useSession,
} from "@/lib/client";
import { Crumbs, Field, Note, Pick } from "../common";
import { HelpTip } from "../help";
import { ClusterGuide } from "./cluster-guide";
import { ClusterNetwork } from "./network";

/**
 * Clusters are added and configured here, not in a file: connection, who may
 * use them, whether VMs are self-service or approved, limits, network and GPUs.
 */
export function InfraClusters() {
  const q = useAdminClusters();
  const overview = useOverview();
  const confirm = useConfirm();
  const remove = useAct((id: string) => api(`/admin/clusters/${id}`, { method: "DELETE" }), {
    success: "Cluster removed",
  });
  return (
    <>
      <PageHeader
        title="Clusters"
        description={
          <>
            The Proxmox clusters this portal manages, and the rules for each.{" "}
            <HelpTip topic="clustersAdmin" label="clusters" />
          </>
        }
        actions={
          <Button asChild>
            <Link href="/infra/clusters/new" className="text-primary-foreground no-underline">
              <Plus aria-hidden /> Add cluster
            </Link>
          </Button>
        }
      />
      {q.data && !q.data.length ? (
        <EmptyState
          icon={<Server />}
          title="No clusters yet"
          description="Add a Proxmox cluster to start offering VMs. Add cluster walks you through creating its API token."
        />
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {q.data?.map((c) => {
          const cfg = c.config as { name?: string; approval?: string; driver?: string; description?: string };
          const online = c.nodes.filter((n) => n.status === "online").length;
          const net = overview.data?.find((o) => o.id === c.id);
          return (
            <SectionCard
              key={c.id}
              title={
                <>
                  {cfg.name ?? c.id}
                  <StatusBadge tone={cfg.approval === "none" ? "success" : "info"}>
                    {cfg.approval === "none" ? "self-service" : "needs approval"}
                  </StatusBadge>
                  {cfg.driver === "mock" ? <Badge variant="secondary">simulated</Badge> : null}
                </>
              }
              actions={
                <>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/infra/clusters/${c.id}`} className="text-foreground no-underline">
                      Edit
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={remove.isPending}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: `Remove ${cfg.name ?? c.id}?`,
                          description:
                            "The portal stops managing this cluster and forgets its image library. Nothing on Proxmox is touched. Only possible once no VMs here are on it.",
                          confirm: "Remove cluster",
                          destructive: true,
                        })
                      )
                        remove.mutate(c.id);
                    }}
                  >
                    Remove
                  </Button>
                </>
              }
            >
              <p className="-mt-2 text-xs text-muted-foreground">
                <code>{c.id}</code> · {c.vmCount} VM{c.vmCount === 1 ? "" : "s"}
              </p>
              {cfg.description ? (
                <p className="mt-2 text-sm text-muted-foreground">{cfg.description}</p>
              ) : null}
              <div className="mt-3 text-sm">
                {c.problem ? (
                  <Note tone="danger">Out of service: {c.problem}</Note>
                ) : c.unreachable ? (
                  <Note tone="danger">Cannot reach Proxmox: {c.unreachable}</Note>
                ) : (
                  <span className="text-muted-foreground">
                    {online}/{c.nodes.length} nodes online
                  </span>
                )}
              </div>
              {net ? <ClusterNetwork c={net} /> : null}
            </SectionCard>
          );
        })}
      </div>
    </>
  );
}

// -- editor --------------------------------------------------------------

/** The form's fields. Lists are comma-separated text; sizes in GB. */
interface Draft {
  id: string;
  name: string;
  description: string;
  kind: string;
  driver: string;
  endpoint: string;
  auth: "token" | "password";
  tokenId: string;
  username: string;
  secret: string;
  secretFrom: "typed" | "env";
  secretEnv: string;
  verifyTls: boolean;
  allowedGroups: string;
  approval: string;
  limCores: string;
  limMemGb: string;
  limDiskGb: string;
  quotaVms: string;
  quotaCores: string;
  quotaMemGb: string;
  quotaDiskGb: string;
  storage: string;
  sharedStorage: boolean;
  bridge: string;
  vlan: string;
  vmidFrom: string;
  vmidTo: string;
  isoStorage: string;
  backupStorage: string;
  connectDomain: string;
  setups: boolean;
  labs: boolean;
  maxSnapshots: string;
  lifetimeDays: string;
  warningDays: string;
  idleDays: string;
  idleGraceDays: string;
  netLabel: string;
  netDescription: string;
  isolate: boolean;
  accessPorts: string;
  accessSources: string;
  services: boolean;
  serviceApproval: string;
  publicSources: string;
  maxServices: string;
  gpuMapping: string;
  gpuOpts: string;
  gpuMaxHours: string;
  gpuMaxDays: string;
  gpuDevices: string;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const str = (v: unknown, fallback = "") => (v === undefined || v === null ? fallback : String(v));
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");
const gb = (v: unknown, fallback: number) => String((Number(v ?? fallback) || 0) / 1024);

function toDraft(c: AdminCluster | null): Draft {
  const cfg = obj(c?.config);
  const [lim, quota, net, gpu] = [obj(cfg.limits), obj(cfg.quota), obj(cfg.network), obj(cfg.gpu)];
  const range = Array.isArray(cfg.vmid_range) ? cfg.vmid_range : [1000, 1999];
  return {
    id: c?.id ?? "",
    name: str(cfg.name),
    description: str(cfg.description),
    kind: str(cfg.kind, "homelab"),
    driver: str(cfg.driver, "proxmox"),
    endpoint: str(cfg.endpoint),
    auth: cfg.username ? "password" : "token",
    tokenId: str(cfg.token_id),
    username: str(cfg.username),
    secret: "",
    secretFrom: c?.secretEnv ? "env" : "typed",
    secretEnv: c?.secretEnv ?? "",
    verifyTls: cfg.verify_tls !== false,
    allowedGroups: list(cfg.allowed_groups),
    approval: str(cfg.approval, "required"),
    limCores: str(lim.max_cores, "8"),
    limMemGb: gb(lim.max_memory_mb, 16384),
    limDiskGb: str(lim.max_disk_gb, "100"),
    quotaVms: str(quota.max_vms, "0"),
    quotaCores: str(quota.max_cores, "0"),
    quotaMemGb: gb(quota.max_memory_mb, 0),
    quotaDiskGb: str(quota.max_disk_gb, "0"),
    storage: str(cfg.storage, "local-lvm"),
    sharedStorage: cfg.shared_storage === true,
    bridge: str(cfg.bridge),
    vlan: str(cfg.vlan),
    vmidFrom: str(range[0]),
    vmidTo: str(range[1]),
    isoStorage: str(cfg.iso_storage),
    backupStorage: str(cfg.backup_storage),
    connectDomain: str(cfg.connect_domain),
    setups: cfg.setups === true,
    labs: cfg.labs === true,
    maxSnapshots: str(cfg.max_snapshots, "3"),
    lifetimeDays: str(cfg.lifetime_days, "0"),
    warningDays: str(cfg.expiry_warning_days, "3"),
    idleDays: str(cfg.idle_days, "0"),
    idleGraceDays: str(cfg.idle_grace_days, "2"),
    netLabel: str(net.label),
    netDescription: str(net.description),
    isolate: net.isolate === true,
    accessPorts: list(net.access_ports ?? [22]),
    accessSources: list(net.access_sources),
    services: net.services === true,
    serviceApproval: str(net.service_approval, "none"),
    publicSources: list(net.public_sources),
    maxServices: str(net.max_services_per_vm, "5"),
    gpuMapping: str(gpu.mapping),
    gpuOpts: str(gpu.hostpci_opts, "pcie=1"),
    gpuMaxHours: str(gpu.max_reservation_hours, "72"),
    gpuMaxDays: str(gpu.max_advance_days, "30"),
    gpuDevices: (Array.isArray(gpu.devices) ? (gpu.devices as Raw[]) : [])
      .map((d) => [d.id, d.node, d.model, d.pci].filter(Boolean).join(", "))
      .join("\n"),
  };
}

const words = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
const num = (s: string) => Number(s) || 0;

/** The settings object the API takes: the cluster schema's snake_case keys. */
function toConfig(d: Draft, original: Raw): Raw {
  return {
    // Settings this form does not show (image seeds, idle thresholds) are kept as they were.
    ...original,
    name: d.name.trim(),
    description: d.description.trim(),
    kind: d.kind,
    driver: d.driver,
    endpoint: d.endpoint.trim(),
    token_id: d.auth === "token" ? d.tokenId.trim() : "",
    username: d.auth === "password" ? d.username.trim() : "",
    verify_tls: d.verifyTls,
    allowed_groups: words(d.allowedGroups),
    approval: d.approval,
    limits: {
      max_cores: num(d.limCores),
      max_memory_mb: Math.round(num(d.limMemGb) * 1024),
      max_disk_gb: num(d.limDiskGb),
    },
    quota: {
      max_vms: num(d.quotaVms),
      max_cores: num(d.quotaCores),
      max_memory_mb: Math.round(num(d.quotaMemGb) * 1024),
      max_disk_gb: num(d.quotaDiskGb),
    },
    storage: d.storage.trim(),
    shared_storage: d.sharedStorage,
    bridge: d.bridge.trim(),
    vlan: d.vlan.trim() ? num(d.vlan) : null,
    vmid_range: [num(d.vmidFrom), num(d.vmidTo)],
    iso_storage: d.isoStorage.trim(),
    backup_storage: d.backupStorage.trim(),
    connect_domain: d.connectDomain.trim(),
    setups: d.setups,
    labs: d.labs,
    max_snapshots: num(d.maxSnapshots),
    lifetime_days: num(d.lifetimeDays),
    expiry_warning_days: Math.max(1, num(d.warningDays)),
    idle_days: num(d.idleDays),
    idle_grace_days: Math.max(1, num(d.idleGraceDays)),
    network: {
      ...obj(original.network),
      label: d.netLabel.trim(),
      description: d.netDescription.trim(),
      isolate: d.isolate,
      access_ports: words(d.accessPorts).map(Number),
      access_sources: words(d.accessSources),
      services: d.services,
      service_approval: d.serviceApproval,
      public_sources: words(d.publicSources),
      max_services_per_vm: num(d.maxServices),
    },
    gpu: {
      ...obj(original.gpu),
      mapping: d.gpuMapping.trim(),
      hostpci_opts: d.gpuOpts.trim(),
      max_reservation_hours: num(d.gpuMaxHours) || 72,
      max_advance_days: num(d.gpuMaxDays) || 30,
      devices: d.gpuDevices
        .split("\n")
        .map((line) => line.split(",").map((x) => x.trim()))
        .filter((p) => p[0])
        .map(([id, node, model, pci]) => ({ id, node: node ?? "", model: model || "GPU", pci: pci ?? "" })),
    },
  };
}

function Toggle({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} className="mt-0.5" checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id} className="text-sm">
        <span className="font-semibold">{label}</span>
        {hint ? <span className="block text-xs text-muted-foreground">{hint}</span> : null}
      </label>
    </div>
  );
}

type Found = Extract<ClusterProbe, { ok: true }>["found"];

/** Fields that decide whether the connection works; changing one means testing again. */
const CONNECTION: (keyof Draft)[] = [
  "driver",
  "endpoint",
  "auth",
  "tokenId",
  "username",
  "secret",
  "secretFrom",
  "secretEnv",
  "verifyTls",
];

/**
 * Fill what the cluster told us into the form: only fields that are empty or
 * no longer valid there, so nothing the admin chose is overwritten.
 */
function fillFrom(d: Draft, f: Found): Draft {
  const next = { ...d };
  const holds = (kind: string) => f.storages.filter((s) => s.content.includes(kind));
  const best = (list: Found["storages"]) => list.find((s) => s.shared) ?? list[0];
  const disks = holds("images");
  if (disks.length && !disks.some((s) => s.storage === d.storage)) {
    const pick = best(disks);
    if (pick) {
      next.storage = pick.storage;
      next.sharedStorage = pick.shared;
    }
  }
  if (!d.isoStorage) next.isoStorage = best(holds("iso"))?.storage ?? "";
  if (!d.backupStorage) next.backupStorage = holds("backup").find((s) => s.type === "pbs")?.storage ?? "";
  if (!d.bridge && f.bridges.length)
    next.bridge = f.bridges.includes("vmbr0") ? "vmbr0" : (f.bridges[0] ?? "");
  const [from, to] = [Number(d.vmidFrom), Number(d.vmidTo)];
  if (!(from > 0 && to >= from) || f.vmids.used.some((v) => v >= from && v <= to)) {
    next.vmidFrom = String(f.vmids.free[0]);
    next.vmidTo = String(f.vmids.free[1]);
  }
  const [only] = f.mappings;
  if (!d.gpuMapping && f.mappings.length === 1 && only) {
    next.gpuMapping = only.id;
    if (!d.gpuDevices.trim())
      next.gpuDevices = only.devices
        .map((dev, i) => `gpu-${i + 1}, ${dev.node}, ${only.description || "GPU"}`)
        .join("\n");
  }
  return next;
}

const NONE = "__none";

export function ClusterEditor({ id }: { id: string | null }) {
  const router = useRouter();
  const q = useAdminClusters();
  const session = useSession();
  const existing = id ? (q.data?.find((c) => c.id === id) ?? null) : null;
  const [d, setD] = useState<Draft | null>(id ? null : toDraft(null));
  const [probe, setProbe] = useState<ClusterProbe | null>(null);
  // Fill the form once the cluster has loaded; later refetches must not undo typing.
  useEffect(() => {
    if (id && existing && !d) setD(toDraft(existing));
  }, [id, existing, d]);

  const body = () => {
    const draft = d as Draft;
    return {
      config: toConfig(draft, obj(existing?.config)),
      ...(draft.secretFrom === "env"
        ? { secretEnv: draft.secretEnv.trim() }
        : { secretEnv: "", ...(draft.secret ? { secret: draft.secret } : {}) }),
    };
  };
  const save = useAct(
    () =>
      (id
        ? api(`/admin/clusters/${id}`, { method: "PUT", body: body() })
        : api("/admin/clusters", { method: "POST", body: { id: (d as Draft).id.trim(), ...body() } })
      ).then(() => router.push("/infra/clusters")),
    { quiet: true, success: id ? "Cluster saved" : "Cluster added" },
  );
  const test = useAct(
    () =>
      api<ClusterProbe>("/admin/clusters/test", {
        method: "POST",
        body: { ...(id ? { id } : {}), ...body() },
      }).then((p) => {
        setProbe(p);
        if (p.ok) setD((cur) => (cur ? fillFrom(cur, p.found) : cur));
      }),
    { quiet: true },
  );

  if (id && q.data && !existing) {
    return <EmptyState title="Cluster not found" description="It may have been removed." />;
  }
  if (!d) return null;
  const set = (patch: Partial<Draft>) => {
    // A changed address or credential needs a fresh test.
    if (CONNECTION.some((k) => k in patch && patch[k] !== d[k])) setProbe(null);
    setD({ ...d, ...patch });
  };
  // A new cluster is configured only once the portal has reached it.
  const connected = !!id || probe?.ok === true;
  const found = probe?.ok ? probe.found : null;
  /** A choice from what the cluster has, keeping a value it does not list. */
  const choose = (key: keyof Draft, names: string[] | undefined, none?: string) => {
    const value = d[key] as string;
    if (!names?.length) return text(key);
    const all = value && !names.includes(value) ? [value, ...names] : names;
    return (
      <Pick
        id={`c-${key}`}
        value={value || (none ? NONE : "")}
        onChange={(v) => set({ [key]: v === NONE ? "" : v } as Partial<Draft>)}
        options={[
          ...(none ? [{ value: NONE, label: none }] : []),
          ...all.map((n) => ({ value: n, label: n })),
        ]}
      />
    );
  };
  const storageNames = (kind: string) =>
    found?.storages.filter((s) => s.content.includes(kind)).map((s) => s.storage);
  const text = (key: keyof Draft, props: { placeholder?: string; type?: string; min?: number } = {}) => (
    <Input
      id={`c-${key}`}
      value={d[key] as string}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Draft>)}
      autoComplete="off"
      {...props}
    />
  );
  const number = (key: keyof Draft, min = 0) => text(key, { type: "number", min });
  const proxmox = d.driver === "proxmox";
  const selfService = d.approval === "none";

  return (
    <div className="space-y-4">
      <Crumbs
        here={id ? d.name || id : "Add cluster"}
        parent={{ label: "Clusters", href: "/infra/clusters" }}
      />
      <PageHeader
        title={id ? `Edit ${d.name || id}` : "Add cluster"}
        description="Changes apply as soon as you save. Existing VMs are not touched."
        actions={
          connected ? (
            <Button
              disabled={save.isPending || !d.name.trim() || (!id && !d.id.trim())}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : id ? "Save changes" : "Add cluster"}
            </Button>
          ) : null
        }
      />
      {existing?.problem ? <Note tone="danger">Out of service: {existing.problem}</Note> : null}
      {proxmox ? <ClusterGuide open={!id} /> : null}
      {save.error ? <Note tone="danger">{save.error.message}</Note> : null}

      <SectionCard
        title={
          <>
            Connection <HelpTip topic="clusterConnection" label="the connection" />
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="c-name">
            {text("name", { placeholder: "e.g. Research cluster" })}
          </Field>
          <Field
            label="ID"
            htmlFor="c-id"
            hint={id ? "Cannot be changed." : "Short and permanent: lowercase letters, digits and dashes."}
          >
            <Input
              id="c-id"
              value={d.id}
              disabled={!!id}
              placeholder="e.g. research"
              onChange={(e) => set({ id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Description (shown to members)" htmlFor="c-description">
              {text("description")}
            </Field>
          </div>
          <Field label="Type">
            <Pick
              value={d.kind}
              onChange={(kind) => set({ kind })}
              options={[
                { value: "homelab", label: "Homelab / teaching" },
                { value: "research", label: "Research" },
              ]}
            />
          </Field>
          {session.data?.mockClusters || d.driver === "mock" ? (
            <Field label="Driver">
              <Pick
                value={d.driver}
                onChange={(driver) => set({ driver })}
                options={[
                  { value: "proxmox", label: "Proxmox VE" },
                  { value: "mock", label: "Simulated (no real cluster)" },
                ]}
              />
            </Field>
          ) : null}
        </div>
        {proxmox ? (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field
                label="Proxmox API address"
                htmlFor="c-endpoint"
                hint="Any one node, as this server reaches it. Port 8006 unless you changed it."
              >
                {text("endpoint", { placeholder: "https://pve1.example.org:8006" })}
              </Field>
            </div>
            <Field label="Sign in with">
              <Pick
                value={d.auth}
                onChange={(auth) => set({ auth })}
                options={[
                  { value: "token", label: "API token (recommended)" },
                  { value: "password", label: "User name and password" },
                ]}
              />
            </Field>
            {d.auth === "token" ? (
              <Field label="Token ID" htmlFor="c-tokenId" hint="user@realm!tokenname">
                {text("tokenId", { placeholder: "macs@pve!portal" })}
              </Field>
            ) : (
              <Field
                label="User name"
                htmlFor="c-username"
                hint="Needed only for raw PCI passthrough as root@pam."
              >
                {text("username", { placeholder: "root@pam" })}
              </Field>
            )}
            <Field label={d.auth === "token" ? "Token secret" : "Password"}>
              <Pick
                value={d.secretFrom}
                onChange={(secretFrom) => set({ secretFrom })}
                options={[
                  { value: "typed", label: "Entered here (stored encrypted)" },
                  { value: "env", label: "From an environment variable" },
                ]}
              />
            </Field>
            {d.secretFrom === "typed" ? (
              <Field
                label={existing?.hasSecret ? "New secret" : "Secret"}
                htmlFor="c-secret"
                hint={
                  existing?.hasSecret
                    ? "One is saved. Leave empty to keep it. It is never shown again."
                    : "Stored encrypted and never shown again."
                }
              >
                <Input
                  id="c-secret"
                  type="password"
                  autoComplete="new-password"
                  value={d.secret}
                  onChange={(e) => set({ secret: e.target.value })}
                />
              </Field>
            ) : (
              <Field
                label="Variable name"
                htmlFor="c-secretEnv"
                hint="The server reads the secret from this variable, for example one supplied by your secret store."
              >
                {text("secretEnv", { placeholder: "RESEARCH_PVE_TOKEN" })}
              </Field>
            )}
            <div className="sm:col-span-2">
              <Toggle
                id="c-verifyTls"
                label="Check the Proxmox certificate"
                hint="Turn off only for nodes with self-signed certificates on a network you trust."
                checked={d.verifyTls}
                onChange={(verifyTls) => set({ verifyTls })}
              />
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            variant={connected ? "outline" : "default"}
            disabled={test.isPending || (proxmox && !d.endpoint.trim())}
            onClick={() => test.mutate()}
          >
            {test.isPending ? "Testing…" : "Test connection"}
          </Button>
          {!connected ? (
            <span className="text-sm text-muted-foreground">
              The rest of the form opens once the portal reaches the cluster, filled in from what it finds.
            </span>
          ) : null}
        </div>
        {test.error ? (
          <div className="mt-4">
            <Note tone="danger">{test.error.message}</Note>
          </div>
        ) : probe ? (
          <div className="mt-4">
            {probe.ok ? (
              <>
                <Note tone="success">
                  Connected. {probe.nodes.filter((n) => n.status === "online").length} of {probe.nodes.length}{" "}
                  nodes online ({probe.nodes.map((n) => n.node).join(", ")}), {probe.vmCount} VMs,{" "}
                  {probe.templates.length} templates. Datacenter firewall is{" "}
                  {probe.firewall === null
                    ? "unknown (the token cannot read it)"
                    : probe.firewall
                      ? "on"
                      : "off"}
                  .{probe.missing?.length === 0 ? " The token has every privilege the portal needs." : ""}
                </Note>
                {probe.missing?.length ? (
                  <div className="mt-2">
                    <Note tone="warning">
                      The token is missing privileges, so some features will fail. Add them to its role (setup
                      steps 2 and 3): {probe.missing.join(", ")}.
                    </Note>
                  </div>
                ) : probe.missing === null ? (
                  <div className="mt-2">
                    <Note tone="warning">
                      Proxmox would not list the token's privileges, so they were not checked.
                    </Note>
                  </div>
                ) : null}
              </>
            ) : (
              <Note tone="danger">Could not connect: {probe.error}</Note>
            )}
          </div>
        ) : null}
      </SectionCard>

      {connected ? (
        <>
          <SectionCard
            title={
              <>
                Who can use it, and how <HelpTip topic="clusterPolicy" label="access and approval" />
              </>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceCard
                selected={selfService}
                onClick={() => set({ approval: "none" })}
                title="Self-service within limits"
                description="People create VMs straight away, up to the limits below. They can ask for more."
              />
              <ChoiceCard
                selected={!selfService}
                onClick={() => set({ approval: "required" })}
                title="Every request is approved"
                description="A request goes to the infrastructure team, who approve or decline each VM."
              />
            </div>
            <div className="mt-4">
              <Field
                label="Groups allowed to use this cluster"
                htmlFor="c-allowedGroups"
                hint="Group names from your identity provider, separated by commas. Empty = everyone who can sign in."
              >
                {text("allowedGroups", { placeholder: "members, students" })}
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title={
              <>
                Limits <HelpTip topic="clusterLimits" label="limits" />
              </>
            }
          >
            <p className="text-sm font-semibold">Largest single VM</p>
            <div className="mt-2 grid max-w-xl grid-cols-3 gap-3">
              <Field label="vCPUs" htmlFor="c-limCores">
                {number("limCores", 1)}
              </Field>
              <Field label="Memory (GB)" htmlFor="c-limMemGb">
                {number("limMemGb", 1)}
              </Field>
              <Field label="Disk (GB)" htmlFor="c-limDiskGb">
                {number("limDiskGb", 1)}
              </Field>
            </div>
            <p className="mt-5 text-sm font-semibold">Total per person (0 = no limit)</p>
            <div className="mt-2 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="VMs" htmlFor="c-quotaVms">
                {number("quotaVms")}
              </Field>
              <Field label="vCPUs" htmlFor="c-quotaCores">
                {number("quotaCores")}
              </Field>
              <Field label="Memory (GB)" htmlFor="c-quotaMemGb">
                {number("quotaMemGb")}
              </Field>
              <Field label="Disk (GB)" htmlFor="c-quotaDiskGb">
                {number("quotaDiskGb")}
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title={
              <>
                Where VMs go <HelpTip topic="clusterPlacement" label="placement" />
              </>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Storage for VM disks" htmlFor="c-storage">
                {choose("storage", storageNames("images"))}
              </Field>
              <Field label="Network bridge" htmlFor="c-bridge">
                {choose("bridge", found?.bridges, "Whatever the template uses")}
              </Field>
              <Field label="VLAN tag" htmlFor="c-vlan" hint="Empty = untagged.">
                {text("vlan", { type: "number" })}
              </Field>
              <Field label="First VM ID" htmlFor="c-vmidFrom">
                {number("vmidFrom", 100)}
              </Field>
              <Field label="Last VM ID" htmlFor="c-vmidTo" hint="A range nothing else allocates from.">
                {number("vmidTo", 100)}
              </Field>
              <Field
                label="ISO storage"
                htmlFor="c-isoStorage"
                hint="Installers here can be added to the library."
              >
                {choose("isoStorage", storageNames("iso"), "None")}
              </Field>
              <Field label="Backup storage" htmlFor="c-backupStorage" hint="None = no backups or archiving.">
                {choose("backupStorage", storageNames("backup"), "None")}
              </Field>
              <Field
                label="DNS domain for VMs"
                htmlFor="c-connectDomain"
                hint="If VMs are reachable as name.domain, shown ahead of raw addresses."
              >
                {text("connectDomain")}
              </Field>
            </div>
            <div className="mt-4">
              <Toggle
                id="c-sharedStorage"
                label="VM disks are on shared storage"
                hint="Lets the portal spread VMs across nodes and move one to a node with a free GPU."
                checked={d.sharedStorage}
                onChange={(sharedStorage) => set({ sharedStorage })}
              />
            </div>
          </SectionCard>

          <SectionCard
            title={
              <>
                Features and housekeeping <HelpTip topic="clusterLifecycle" label="housekeeping" />
              </>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Toggle
                id="c-setups"
                label="Ready-made setups"
                hint="Offer the one-click install library here."
                checked={d.setups}
                onChange={(setups) => set({ setups })}
              />
              <Toggle
                id="c-labs"
                label="Labs"
                hint="Offer multi-VM labs. Self-service clusters only."
                checked={d.labs}
                onChange={(labs) => set({ labs })}
              />
            </div>
            <div className="mt-4 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-5">
              <Field label="Snapshots per VM" htmlFor="c-maxSnapshots" hint="0 = off">
                {number("maxSnapshots")}
              </Field>
              <Field label="VM lifetime (days)" htmlFor="c-lifetimeDays" hint="0 = never expires">
                {number("lifetimeDays")}
              </Field>
              <Field label="Warn before (days)" htmlFor="c-warningDays">
                {number("warningDays", 1)}
              </Field>
              <Field label="Idle after (days)" htmlFor="c-idleDays" hint="0 = off, at most 7">
                {number("idleDays")}
              </Field>
              <Field label="Then stop after (days)" htmlFor="c-idleGraceDays">
                {number("idleGraceDays", 1)}
              </Field>
            </div>
          </SectionCard>

          <SectionCard
            title={
              <>
                Network <HelpTip topic="networkPolicy" label="network policy" />
              </>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Network name (shown to members)" htmlFor="c-netLabel">
                {text("netLabel", { placeholder: "Lab network" })}
              </Field>
              <Field label="What members should know about it" htmlFor="c-netDescription">
                {text("netDescription")}
              </Field>
            </div>
            <div className="mt-4 space-y-3">
              <Toggle
                id="c-isolate"
                label="Isolate VMs from each other"
                hint="Each VM's Proxmox firewall drops inbound traffic except what is allowed below. Needs the datacenter firewall on."
                checked={d.isolate}
                onChange={(isolate) => set({ isolate })}
              />
              <Toggle
                id="c-services"
                label="Let owners publish ports"
                hint="Owners open individual ports on their VMs to the addresses below."
                checked={d.services}
                onChange={(services) => set({ services })}
              />
            </div>
            {d.isolate || d.services ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field
                  label="Owner access ports"
                  htmlFor="c-accessPorts"
                  hint="Always open to the owner, e.g. 22, 3389."
                >
                  {text("accessPorts")}
                </Field>
                <Field
                  label="Owners connect from"
                  htmlFor="c-accessSources"
                  hint="Addresses or ranges, comma-separated. Empty = anywhere."
                >
                  {text("accessSources", { placeholder: "10.0.0.0/8" })}
                </Field>
                <Field
                  label="Published ports are reachable from"
                  htmlFor="c-publicSources"
                  hint="Addresses or ranges. Empty = anywhere."
                >
                  {text("publicSources")}
                </Field>
                <Field label="Published ports per VM" htmlFor="c-maxServices">
                  {number("maxServices")}
                </Field>
                <Field label="Publishing a port">
                  <Pick
                    value={d.serviceApproval}
                    onChange={(serviceApproval) => set({ serviceApproval })}
                    options={[
                      { value: "none", label: "Opens straight away" },
                      { value: "required", label: "Needs approval" },
                    ]}
                  />
                </Field>
              </div>
            ) : null}
          </SectionCard>

          <SectionCard
            title={
              <>
                GPUs <HelpTip topic="clusterGpus" label="GPU settings" />
              </>
            }
          >
            <Field
              label="GPUs, one per line: id, node, model"
              htmlFor="c-gpuDevices"
              hint="Leave empty if this cluster has none. Add a fourth value, the PCI address, only when not using a resource mapping."
            >
              <Textarea
                id="c-gpuDevices"
                rows={4}
                className="font-mono text-xs"
                value={d.gpuDevices}
                onChange={(e) => set({ gpuDevices: e.target.value })}
                placeholder={"gpu-1, node1, RTX 4090\ngpu-2, node2, RTX 4090"}
              />
            </Field>
            {d.gpuDevices.trim() ? (
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label="PCI resource mapping"
                  htmlFor="c-gpuMapping"
                  hint="One mapping holding every GPU."
                >
                  {choose(
                    "gpuMapping",
                    found?.mappings.map((m) => m.id),
                    "None (raw PCI address)",
                  )}
                </Field>
                <Field label="Passthrough options" htmlFor="c-gpuOpts">
                  {text("gpuOpts")}
                </Field>
                <Field label="Longest booking (hours)" htmlFor="c-gpuMaxHours">
                  {number("gpuMaxHours", 1)}
                </Field>
                <Field label="Book ahead (days)" htmlFor="c-gpuMaxDays">
                  {number("gpuMaxDays", 1)}
                </Field>
              </div>
            ) : null}
          </SectionCard>
        </>
      ) : null}
    </div>
  );
}
