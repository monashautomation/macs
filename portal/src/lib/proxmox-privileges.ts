/**
 * The Proxmox privileges the portal's API token needs, shared by the setup
 * guide (which prints the commands) and the connection test (which checks a
 * token against them). No imports: used on both server and client.
 */

const VM = [
  "VM.Allocate",
  "VM.Clone",
  "VM.Audit",
  "VM.PowerMgmt",
  "VM.Console",
  "VM.Migrate",
  "VM.Backup",
  "VM.Snapshot",
  "VM.Snapshot.Rollback",
  "VM.Config.CDROM",
  "VM.Config.CPU",
  "VM.Config.Cloudinit",
  "VM.Config.Disk",
  "VM.Config.HWType",
  "VM.Config.Memory",
  "VM.Config.Network",
  "VM.Config.Options",
];
const OTHER = ["Datastore.AllocateSpace", "Datastore.Audit", "SDN.Use", "Sys.Audit", "Mapping.Use"];
/** Running scripts, adding SSH keys and resetting passwords inside VMs. Proxmox VE 9 split VM.Monitor into these. */
const AGENT_9 = ["VM.GuestAgent.Audit", "VM.GuestAgent.Unrestricted"];
const AGENT_8 = ["VM.Monitor"];

export const ROLE = "MACSPortal";
export const PRIVS_9 = [...VM, ...AGENT_9, ...OTHER].join(" ");
export const PRIVS_8 = [...VM, ...AGENT_8, ...OTHER].join(" ");

/** What each privilege is checked on, and what breaks without it. */
const NEEDS: { path: string; privs: string[]; gpu?: true }[] = [
  { path: "/vms", privs: VM },
  { path: "/storage", privs: ["Datastore.AllocateSpace", "Datastore.Audit"] },
  { path: "/nodes", privs: ["Sys.Audit"] },
  { path: "/sdn", privs: ["SDN.Use"] },
  { path: "/mapping/pci", privs: ["Mapping.Use"], gpu: true },
];

/** Privileges held on `path`: granted there or on any parent path (ACLs propagate). */
function heldOn(perms: Record<string, Record<string, unknown>>, path: string): Set<string> {
  const held = new Set<string>();
  for (const [at, privs] of Object.entries(perms)) {
    const covers = at === "/" || path === at || path.startsWith(`${at}/`);
    if (!covers || !privs) continue;
    for (const [p, v] of Object.entries(privs)) if (v) held.add(p);
  }
  return held;
}

/**
 * Required privileges the token lacks, as "Priv on /path", from Proxmox's
 * GET /access/permissions. Either generation of the guest-agent privileges
 * is accepted.
 */
export function missingPrivileges(perms: Record<string, Record<string, unknown>>, gpus: boolean): string[] {
  const missing: string[] = [];
  for (const need of NEEDS) {
    if (need.gpu && !gpus) continue;
    const held = heldOn(perms, need.path);
    for (const p of need.privs) if (!held.has(p)) missing.push(`${p} on ${need.path}`);
  }
  const vms = heldOn(perms, "/vms");
  if (!AGENT_9.every((p) => vms.has(p)) && !AGENT_8.every((p) => vms.has(p)))
    missing.push(`${AGENT_9.join(" + ")} (Proxmox VE 9) or ${AGENT_8[0]} (VE 8) on /vms`);
  return missing;
}
