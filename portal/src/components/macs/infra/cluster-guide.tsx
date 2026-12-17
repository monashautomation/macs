"use client";

import { Button } from "@monashautomation/ui/button";
import { CopyField } from "@monashautomation/ui/copy-field";
import { SectionCard } from "@monashautomation/ui/section-card";
import { type ReactNode, useState } from "react";
import { PRIVS_8, PRIVS_9, ROLE } from "@/lib/proxmox-privileges";

const USER = "macs@pve";
const TOKEN = "portal";

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pb-5 text-sm">
        <h3 className="font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

const cmd = (value: string, label: string) => <CopyField value={value} label={`Copy: ${label}`} />;

/**
 * What to do on Proxmox before adding a cluster, and where each value goes in
 * the form below. Open by default when adding, closed when editing.
 */
export function ClusterGuide({ open: initiallyOpen }: { open: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <SectionCard
      title="Setting up a new cluster"
      actions={
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Hide steps" : "Show steps"}
        </Button>
      }
    >
      {open ? (
        <>
          <p className="-mt-2 mb-4 text-sm text-muted-foreground">
            The portal talks to Proxmox with an API token. Do steps 1 to 4 once per cluster, as root in a
            shell on any one of its nodes (Node → Shell in the Proxmox web UI). Steps 5 and 6 are only for
            clusters that need them.
          </p>
          <ol>
            <Step n={1} title="Check the Proxmox version">
              {cmd("pveversion", "check the version")}
              <p className="text-muted-foreground">
                The privilege names in step 2 differ between versions 8 and 9.
              </p>
            </Step>
            <Step n={2} title={`Create a role for the portal`}>
              <p>Proxmox VE 9:</p>
              {cmd(`pveum role add ${ROLE} -privs "${PRIVS_9}"`, "create the role on version 9")}
              <p>Proxmox VE 8:</p>
              {cmd(`pveum role add ${ROLE} -privs "${PRIVS_8}"`, "create the role on version 8")}
              <p className="text-muted-foreground">
                If it says the role already exists (from another cluster sharing this Proxmox), skip this
                step.
              </p>
            </Step>
            <Step n={3} title="Create the portal's user and give it the role">
              {cmd(`pveum user add ${USER} --comment "MACS portal"`, "create the user")}
              {cmd(`pveum acl modify / --users ${USER} --roles ${ROLE}`, "grant the role")}
              <p className="text-muted-foreground">
                The role limits what the portal can do; granting it at <code>/</code> lets it work with every
                node, storage and network. Any user name works if you change it in steps 3 and 4.
              </p>
            </Step>
            <Step n={4} title="Create the API token">
              {cmd(`pveum user token add ${USER} ${TOKEN} --privsep 0`, "create the token")}
              <p>
                Copy the <code>value</code> it prints into <strong>Token secret</strong> below: Proxmox shows
                it only once. The <strong>Token ID</strong> is <code>{`${USER}!${TOKEN}`}</code>.
              </p>
            </Step>
            <Step n={5} title="Only for GPUs: map the cards">
              <p>
                In the Proxmox web UI: Datacenter → Resource Mappings → PCI Devices → Add. Make one mapping
                and add every GPU to it, one entry per node. Put its name under{" "}
                <strong>GPUs → PCI resource mapping</strong>, and list each card there. API tokens cannot
                attach a card without a mapping.
              </p>
            </Step>
            <Step n={6} title="Only to isolate VMs: turn on the datacenter firewall">
              <p>
                Datacenter → Firewall → Options → Firewall: Yes. Check its rules first so the web UI and SSH
                stay reachable. Without it, <strong>Isolate VMs from each other</strong> has no effect.
              </p>
            </Step>
          </ol>
          <div className="space-y-2 border-t border-border pt-4 text-sm">
            <h3 className="font-semibold">Then fill in the form</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              <li>
                <strong className="text-foreground">Proxmox API address:</strong> any node, as the portal
                reaches it, e.g. <code>https://pve1.example.org:8006</code>.
              </li>
              <li>
                <strong className="text-foreground">Test connection</strong> checks the address and token,
                lists the nodes and templates it finds, and names any privilege the token is missing.
              </li>
              <li>
                <strong className="text-foreground">Where VMs go:</strong> storage names are listed by{" "}
                <code>pvesm status</code>, bridges under Node → System → Network. Pick a VM ID range nothing
                else on the cluster uses.
              </li>
              <li>
                <strong className="text-foreground">After saving:</strong> add the cluster's templates and
                ISOs under Infrastructure → Library. Templates need cloud-init and{" "}
                <code>qemu-guest-agent</code>.
              </li>
            </ul>
          </div>
        </>
      ) : null}
    </SectionCard>
  );
}
