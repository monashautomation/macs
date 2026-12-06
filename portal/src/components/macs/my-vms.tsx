"use client";

import { Badge } from "@monashautomation/ui/badge";
import { Button } from "@monashautomation/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@monashautomation/ui/dialog";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { Input } from "@monashautomation/ui/input";
import { Meter } from "@monashautomation/ui/meter";
import { PageHeader } from "@monashautomation/ui/page-header";
import { SectionCard } from "@monashautomation/ui/section-card";
import { Skeleton } from "@monashautomation/ui/skeleton";
import { StatTile } from "@monashautomation/ui/stat-tile";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { Textarea } from "@monashautomation/ui/textarea";
import { Cpu, Hourglass, MemoryStick, Network, Plus, Power, Server } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useConfirm } from "@/components/providers";
import {
  api,
  type Cluster,
  type Lab,
  type MyRequest,
  useAct,
  useClusters,
  useLabs,
  useMyRequests,
  useVms,
  type Vm,
} from "@/lib/client";
import { Field, fmtDateTime, Note, VmTable } from "./common";
import { HelpTip } from "./help";

/** A lab's VMs together, with the one thing you do to a whole lab: delete it. */
function LabCard({ lab, vms, clusters }: { lab: Lab; vms: Vm[]; clusters: Cluster[] }) {
  const confirm = useConfirm();
  const remove = useAct(() => api(`/labs/${lab.id}`, { method: "DELETE" }), {
    success: `Deleting lab ${lab.name}`,
  });
  return (
    <SectionCard
      title={
        <>
          <Network className="size-4 text-muted-foreground" aria-hidden /> Lab {lab.name}{" "}
          <HelpTip topic="lab" label="a lab" />
          <Badge variant="secondary">{lab.blueprint}</Badge>
        </>
      }
      actions={
        <Button
          variant="ghost"
          size="sm"
          disabled={remove.isPending}
          onClick={async () => {
            if (
              await confirm({
                title: `Delete lab ${lab.name}?`,
                description: `Its ${vms.length} VMs and their disks are destroyed. This cannot be undone.`,
                confirm: "Delete lab",
                destructive: true,
              })
            )
              remove.mutate();
          }}
        >
          Delete lab
        </Button>
      }
    >
      <p className="mb-2 text-xs text-muted-foreground">
        These VMs can reach each other by name; other people's VMs cannot reach them.
      </p>
      <VmTable vms={vms} clusters={clusters} actions />
    </SectionCard>
  );
}

function Quota({ label, used, max, unit = "" }: { label: string; used: number; max: number; unit?: string }) {
  if (!max) return null;
  return (
    <Meter
      className="min-w-24 flex-1"
      label={label}
      detail={`${used}/${max}${unit}`}
      value={used}
      max={max}
    />
  );
}

/** Ask for higher limits on a cluster: the numbers wanted and why. */
function RaiseLimits({ c, open, onClose }: { c: Cluster; open: boolean; onClose: () => void }) {
  const start = {
    maxVms: c.quota.maxVms,
    maxCores: c.quota.maxCores,
    maxMemoryGb: c.quota.maxMemoryMb / 1024,
    maxDiskGb: c.quota.maxDiskGb,
    vmCores: c.limits.maxCores,
    vmMemoryGb: c.limits.maxMemoryMb / 1024,
    vmDiskGb: c.limits.maxDiskGb,
  };
  const [want, setWant] = useState(start);
  const [why, setWhy] = useState("");
  const send = useAct(
    () =>
      api("/increases", {
        method: "POST",
        body: {
          clusterId: c.id,
          maxVms: want.maxVms,
          maxCores: want.maxCores,
          maxMemoryMb: Math.round(want.maxMemoryGb * 1024),
          maxDiskGb: want.maxDiskGb,
          vmCores: want.vmCores,
          vmMemoryMb: Math.round(want.vmMemoryGb * 1024),
          vmDiskGb: want.vmDiskGb,
          justification: why,
        },
      }).then(onClose),
    { quiet: true, success: "Request sent" },
  );
  const field = (key: keyof typeof start, label: string) =>
    // A total of 0 means there is no limit, so there is nothing to raise.
    start[key] === 0 && key.startsWith("max") ? null : (
      <Field key={key} label={label} htmlFor={`raise-${key}`} hint={`now ${start[key]}`}>
        <Input
          id={`raise-${key}`}
          type="number"
          min={start[key]}
          value={want[key]}
          onChange={(e) => setWant({ ...want, [key]: Number(e.target.value) })}
        />
      </Field>
    );
  const changed = (Object.keys(start) as (keyof typeof start)[]).some((k) => want[k] > start[k]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask for higher limits on {c.name}</DialogTitle>
          <DialogDescription>
            Change the numbers you need raised. The infrastructure team decide and you are notified.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm font-semibold">Total across your VMs</p>
        <div className="grid grid-cols-2 gap-3">
          {field("maxVms", "VMs")}
          {field("maxCores", "vCPUs")}
          {field("maxMemoryGb", "Memory (GB)")}
          {field("maxDiskGb", "Disk (GB)")}
        </div>
        <p className="text-sm font-semibold">Largest single VM</p>
        <div className="grid grid-cols-3 gap-3">
          {field("vmCores", "vCPUs")}
          {field("vmMemoryGb", "Memory (GB)")}
          {field("vmDiskGb", "Disk (GB)")}
        </div>
        <Field label="What do you need it for?" htmlFor="raise-why">
          <Textarea id="raise-why" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} />
        </Field>
        {send.error ? <Note tone="danger">{send.error.message}</Note> : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!changed || !why.trim() || send.isPending} onClick={() => send.mutate()}>
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClusterCard({ c }: { c: Cluster }) {
  const q = c.quota;
  const [raising, setRaising] = useState(false);
  return (
    <SectionCard
      actions={
        c.pendingIncrease ? (
          <StatusBadge tone="warning">higher limits requested</StatusBadge>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setRaising(true)}>
            Ask for more
          </Button>
        )
      }
      title={
        <>
          {c.name} <HelpTip topic="cluster" label={c.name} />
          <StatusBadge tone={c.approval === "none" ? "success" : "info"}>
            {c.approval === "none" ? "self-service" : "needs approval"}
          </StatusBadge>
          {c.hasGpus ? <Badge variant="secondary">{c.gpuCount} GPUs</Badge> : null}
          {c.network.isolated ? <Badge variant="secondary">isolated network</Badge> : null}
          {c.limitsRaised ? <Badge variant="secondary">raised limits</Badge> : null}
        </>
      }
    >
      {c.description ? <p className="text-sm text-muted-foreground">{c.description}</p> : null}
      {c.network.description ? (
        <p className="mt-2 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{c.network.label || "Network"}:</span>{" "}
          {c.network.description}
        </p>
      ) : null}
      {c.error ? (
        <p className="mt-3 text-sm text-destructive">Cluster unreachable: {c.error}</p>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {c.nodes.filter((n) => n.status === "online").length}/{c.nodes.length} nodes online
        </p>
      )}
      {q.maxVms || q.maxCores || q.maxMemoryMb || q.maxDiskGb ? (
        <div className="mt-3 flex flex-wrap gap-4">
          <Quota label="VMs" used={c.usage.vms} max={q.maxVms} />
          <Quota label="Cores" used={c.usage.cores} max={q.maxCores} />
          <Quota label="Memory" used={c.usage.memoryMb / 1024} max={q.maxMemoryMb / 1024} unit=" GB" />
          <Quota label="Disk" used={c.usage.diskGb} max={q.maxDiskGb} unit=" GB" />
        </div>
      ) : null}
      <p className="mt-3 text-xs text-muted-foreground">
        Up to {c.limits.maxCores} vCPUs, {c.limits.maxMemoryMb / 1024} GB memory and {c.limits.maxDiskGb} GB
        disk per VM.
      </p>
      {raising ? <RaiseLimits c={c} open onClose={() => setRaising(false)} /> : null}
    </SectionCard>
  );
}

const REQUEST_KIND: Record<MyRequest["kind"], string> = {
  vm: "New VM",
  gpu: "GPU access",
  service: "Service",
  limits: "Limits",
};

/** Everything of yours that is waiting on the infrastructure team, in one place. */
function MyRequests({ items }: { items: MyRequest[] }) {
  if (!items.length) return null;
  return (
    <SectionCard
      title={
        <>
          My requests <HelpTip topic="myRequests" label="my requests" />
          <StatusBadge tone="warning">{items.length} waiting</StatusBadge>
        </>
      }
    >
      <ul className="text-sm">
        {items.map((r) => (
          <li
            key={r.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-0"
          >
            <Badge variant="secondary">{REQUEST_KIND[r.kind]}</Badge>
            <span className="font-semibold">{r.link ? <Link href={r.link}>{r.title}</Link> : r.title}</span>
            <span className="text-muted-foreground">{r.detail}</span>
            <span className="ml-auto text-xs text-muted-foreground">asked {fmtDateTime(r.since)}</span>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}

export function MyVms() {
  const requests = useMyRequests();
  const vms = useVms();
  const clusters = useClusters();
  const labs = useLabs();
  const none = clusters.data?.length === 0;
  const inLab = (lab: Lab) => (vms.data ?? []).filter((v) => v.labId === lab.id);
  const grouped = new Set((labs.data ?? []).flatMap((l) => inLab(l).map((v) => v.id)));
  const loose = (vms.data ?? []).filter((v) => !grouped.has(v.id));
  const mine = (vms.data ?? []).filter((v) => ["active", "provisioning", "pending"].includes(v.status));
  const running = mine.filter((v) => v.power === "running").length;
  const waiting = requests.data?.length ?? 0;
  return (
    <>
      <PageHeader
        title="My VMs"
        description="Deploy and manage your virtual machines."
        actions={
          none ? null : (
            <Button asChild>
              <Link href="/images" className="text-primary-foreground no-underline">
                <Plus aria-hidden /> New VM
              </Link>
            </Button>
          )
        }
      />
      {none ? (
        <EmptyState
          title="No cluster access yet"
          description="Your account is not in a group with access to any cluster. Ask the infrastructure team to give your account access."
        />
      ) : (
        <div className="space-y-6">
          <MyRequests items={requests.data ?? []} />
          {mine.length ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile
                icon={<Power aria-hidden />}
                label="Running"
                value={running}
                detail={`of ${mine.length} VM${mine.length === 1 ? "" : "s"}`}
              />
              <StatTile
                icon={<Cpu aria-hidden />}
                label="vCPUs"
                value={mine.reduce((n, v) => n + v.cores, 0)}
                detail="allocated to you"
              />
              <StatTile
                icon={<MemoryStick aria-hidden />}
                label="Memory"
                value={`${Math.round(mine.reduce((n, v) => n + v.memoryMb, 0) / 1024)} GB`}
                detail="allocated to you"
              />
              <StatTile
                icon={<Hourglass aria-hidden />}
                label="Waiting for approval"
                value={waiting}
                tone={waiting ? "warning" : "default"}
                detail={waiting ? "the infrastructure team has been asked" : "nothing pending"}
              />
            </div>
          ) : null}
          <div className="grid gap-4 md:grid-cols-2">
            {clusters.data?.map((c) => <ClusterCard key={c.id} c={c} />) ?? <Skeleton className="h-32" />}
          </div>
          {vms.isLoading ? (
            <Skeleton className="h-40" />
          ) : vms.data?.length ? (
            <>
              {(labs.data ?? []).map((lab) =>
                inLab(lab).length ? (
                  <LabCard key={lab.id} lab={lab} vms={inLab(lab)} clusters={clusters.data ?? []} />
                ) : null,
              )}
              {loose.length ? (
                <SectionCard>
                  <VmTable vms={loose} clusters={clusters.data ?? []} actions />
                </SectionCard>
              ) : null}
            </>
          ) : (
            <EmptyState
              icon={<Server />}
              title="No VMs yet"
              description="Choose New VM to pick something from the library. It is ready in a minute or two."
            />
          )}
        </div>
      )}
    </>
  );
}
