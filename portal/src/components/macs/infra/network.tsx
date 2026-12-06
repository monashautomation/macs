"use client";

import { Button } from "@monashautomation/ui/button";
import { PageHeader } from "@monashautomation/ui/page-header";
import { SectionCard } from "@monashautomation/ui/section-card";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { useConfirm } from "@/components/providers";
import { api, type Overview, type Service, useAct } from "@/lib/client";
import { Muted, Note, ServiceAddress } from "../common";
import { HelpTip } from "../help";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 border-b border-border py-2 text-sm last:border-0">
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

const list = (items: (string | number)[], none: string) => (items.length ? items.join(", ") : none);

/** A cluster's network policy, shown on its card, with the one action that goes with it. */
export function ClusterNetwork({ c }: { c: Overview }) {
  const n = c.network;
  const confirm = useConfirm();
  const sync = useAct(() =>
    api(`/admin/clusters/${c.id}/network-sync`, { method: "POST", body: {} }).then(() =>
      toast.success("Started. Follow it under Overview, Activity."),
    ),
  );
  return (
    <div className="mt-4 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Network</h3>
        <HelpTip topic="networkPolicy" label="network policy" />
        <StatusBadge tone={n.isolated ? "info" : "neutral"}>
          {n.isolated ? "isolated" : "open LAN"}
        </StatusBadge>
        {n.isolated ? (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            disabled={sync.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: `Re-apply the firewall on every VM in ${c.name}?`,
                  description: "Only the portal's own rules are rewritten.",
                  confirm: "Re-apply",
                })
              )
                sync.mutate();
            }}
          >
            Re-apply firewall rules
          </Button>
        ) : null}
      </div>
      {n.firewallOk === false ? (
        <div className="mt-2">
          <Note tone="danger">The datacenter firewall is off: none of this is being enforced.</Note>
        </div>
      ) : null}
      <dl className="mt-1">
        <Row label="Network">
          {n.label || "—"}{" "}
          <span className="text-muted-foreground">
            ({n.bridge || "template default bridge"}
            {n.vlan ? `, VLAN ${n.vlan}` : ""})
          </span>
        </Row>
        {n.isolated ? (
          <>
            <Row label="Between VMs">Blocked. Each VM's firewall drops inbound traffic by default.</Row>
            <Row label="Owner access">
              Ports {list(n.accessPorts, "none")} from {list(n.accessSources, "anywhere")}
            </Row>
            <Row label="Services">
              {n.services
                ? `Reachable from ${list(n.publicSources, "anywhere")} · ${n.serviceApproval === "required" ? "each needs approval" : "self-service"} · ${n.published} open`
                : "Not offered"}
            </Row>
          </>
        ) : (
          <Row label="Between VMs">Not filtered by the portal. VMs sit directly on this network.</Row>
        )}
      </dl>
      {n.isolated ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Change these under Edit. After changing sources or ports, re-apply the firewall rules.
        </p>
      ) : null}
    </div>
  );
}

export function InfraServices() {
  const confirm = useConfirm();
  const services = useQuery({
    queryKey: ["admin-services"],
    queryFn: () => api<Service[]>("/admin/services"),
    refetchInterval: 15_000,
  });
  const remove = useAct((id: string) => api(`/services/${id}`, { method: "DELETE" }));
  return (
    <>
      <PageHeader
        title="Services"
        description={
          <>
            Every port any member has published or asked to publish.{" "}
            <HelpTip topic="allServices" label="this list" />
          </>
        }
      />
      <div className="space-y-5">
        <SectionCard>
          {services.data?.length ? (
            <ul className="text-sm">
              {services.data.map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border py-2 last:border-0"
                >
                  <StatusBadge
                    tone={
                      s.status === "published" ? "success" : s.status === "pending" ? "warning" : "neutral"
                    }
                  >
                    {s.status}
                  </StatusBadge>
                  <span className="font-semibold">{s.name}</span>
                  <ServiceAddress s={s} />
                  <span className="text-xs text-muted-foreground">
                    <Link href={`/vms/${s.vmId}`}>{s.vmName}</Link> · {s.owner.name}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    onClick={async () => {
                      if (
                        await confirm({
                          title: `Close ${s.protocol}/${s.port} on ${s.vmName}?`,
                          confirm: "Close port",
                        })
                      )
                        remove.mutate(s.id);
                    }}
                  >
                    {s.status === "published" ? "Close port" : "Remove"}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Muted>No services.</Muted>
          )}
        </SectionCard>
      </div>
    </>
  );
}
