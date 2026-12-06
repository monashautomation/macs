"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@monashautomation/ui/popover";
import { CircleHelp } from "lucide-react";
import { useRef, useState } from "react";

/**
 * What things are. One place for the wording, so the same term is explained
 * the same way wherever it appears. Each entry is a title, a sentence or two,
 * and optionally a short list of terms.
 */
interface Topic {
  title: string;
  body: string;
  terms?: [string, string][];
}

export const HELP = {
  cluster: {
    title: "Clusters",
    body: "A cluster is a group of servers that run VMs. Each has its own rules for who can use it and whether requests need approval.",
    terms: [["Quota", "the bars below: the most you may use here across all your VMs."]],
  },
  lab: {
    title: "Labs",
    body: "A set of VMs deployed together. They can reach each other by name and share one login. Other people's VMs still cannot reach them.",
  },
  vmStatus: {
    title: "Status",
    body: "What the VM is doing right now.",
    terms: [
      ["Running", "switched on."],
      ["Stopped", "switched off, disk kept."],
      ["Working", "the portal is changing it."],
      ["Awaiting approval", "the infrastructure team has not decided yet."],
      ["Expired", "shut down until someone extends it."],
    ],
  },
  gpuColumn: {
    title: "GPU",
    body: "GPUs are shared and booked by the hour.",
    terms: [
      ["Eligible", "approved to book GPU time."],
      ["Requested", "waiting for the infrastructure team."],
      ["Attached", "a GPU is plugged in right now."],
    ],
  },
  newWhere: {
    title: "Where it runs",
    body: "Pick the cluster for this VM.",
    terms: [
      ["Self-service", "created straight away, within your quota."],
      ["Needs approval", "a request goes to the infrastructure team first."],
    ],
  },
  newHow: {
    title: "How it is set up",
    body: "Two ways to get to a working machine.",
    terms: [
      ["Automatic", "a prepared image, with your login and network configured for you."],
      ["Manual", "an empty VM boots an installer and you set it up on the console, like a real PC."],
    ],
  },
  newWhat: {
    title: "What goes on it",
    body: "You can change the size later on self-service clusters.",
    terms: [
      ["Image", "the operating system it starts from."],
      ["Setup", "software installed on top once it boots."],
      ["vCPUs, memory, disk", "processor cores, RAM and storage."],
    ],
  },
  newApproval: {
    title: "Approval",
    body: "Tell the approvers what the VM is for. GPU access is approved separately, per VM, and lets you book GPU time once granted.",
  },
  login: {
    title: "Your login",
    body: "The user name and a generated password for the terminal, the console and sudo. It is shown once and the portal does not keep it. Lost it? Reset it under Access & settings.",
  },
  details: {
    title: "Details",
    body: "Where the VM lives and how big it is.",
    terms: [
      ["Node", "the physical server it is on right now."],
      ["VMID", "its number in Proxmox. Quote it when asking for help."],
    ],
  },
  node: {
    title: "Node",
    body: "The physical server this VM is running on. On the research cluster VMs move between nodes, for example to reach a free GPU.",
  },
  vmid: {
    title: "VMID",
    body: "The VM's number in Proxmox. Quote it when asking the infrastructure team about this VM.",
  },
  expiry: {
    title: "Runs until",
    body: "To free unused resources, VMs on this cluster are shut down on this date unless someone extends them. Nothing is deleted, and extending is one click.",
  },
  firstSteps: {
    title: "First steps",
    body: "A suggested order for getting started. Ticks are saved in this browser only; nothing on the VM depends on them.",
  },
  usage: {
    title: "Usage",
    body: "CPU, memory and network over time, measured from outside the VM. Useful for spotting a VM that is too small, or one doing nothing.",
  },
  connect: {
    title: "Ways to connect",
    body: "Terminal and console work even when the VM's network is broken.",
    terms: [
      ["Terminal", "a text login in your browser, with copy and paste."],
      ["Console", "the VM's screen and keyboard, as if you sat in front of it."],
      ["SSH / remote desktop", "from your own computer, over the network this cluster is reachable on."],
    ],
  },
  services: {
    title: "Public services",
    body: "VMs here are isolated: nothing can connect to them except you, on the login port. Publishing a port opens just that port to the addresses this cluster allows, so others can use a website or server you run.",
  },
  gpu: {
    title: "GPU time",
    body: "GPUs are shared. Once this VM is approved, you book a time slot. The GPU is plugged in when the slot starts and removed when it ends, and the VM restarts both times.",
  },
  snapshots: {
    title: "Snapshots",
    body: "A snapshot remembers the disk exactly as it is now, in seconds. Rolling back returns to that moment and loses everything since. Snapshots live with the VM: deleting or rebuilding it removes them.",
  },
  backups: {
    title: "Backups",
    body: "A full copy on a separate backup server, so it survives even if the VM is deleted.",
    terms: [
      ["Archive", "back up, then remove the VM from the cluster to free your quota."],
      ["Restore", "bring it back from a backup."],
    ],
  },
  activity: {
    title: "Activity",
    body: "Everything the portal has done to this VM, newest first. Open an entry to read its log: the first place to look when something failed.",
  },
  size: {
    title: "Size",
    body: "Changing CPU or memory restarts a running VM. A disk can grow but never shrink.",
    terms: [
      ["vCPUs", "processor cores."],
      ["Memory", "RAM."],
      ["Disk", "storage."],
    ],
  },
  schedule: {
    title: "Power schedule",
    body: "Switch the VM off and on automatically at set times, so it is not running when you are not using it. A stopped VM keeps its disk and everything on it.",
  },
  keys: {
    title: "SSH keys",
    body: "A key lets you sign in over SSH without a password. Paste the public half: the line starting ssh-ed25519 or ssh-rsa, from the .pub file. Never paste a private key.",
  },
  sharing: {
    title: "Sharing",
    body: "Give teammates access to use this VM without handing it over. They can start, stop and sign in to it. Only you can delete, rebuild, resize or share it.",
  },
  startOver: {
    title: "Starting over",
    body: "Neither of these can be undone.",
    terms: [
      ["Rebuild", "erase the disk and install the same thing again, keeping the name and address."],
      ["Delete", "remove the VM completely and free your quota."],
    ],
  },
  idle: {
    title: "Idle VMs",
    body: "A VM that uses almost no CPU or network for several days is treated as forgotten and shut down to free resources. Keep running tells the portal it is still needed.",
  },
  bookGpu: {
    title: "Booking GPU time",
    body: "Choose one of your approved VMs and a time slot. The VM restarts when the slot starts and ends, so save your work before the end.",
  },
  gpuHours: {
    title: "GPU hours per day",
    body: "How many GPU hours are booked on each day. Quieter days are the easiest time to get a long slot.",
  },
  libSetups: {
    title: "Ready-made setups",
    body: "A new VM with one piece of software already installed and reachable. The portal creates the VM, your login and the network, runs the install, and publishes its address.",
    terms: [
      ["Install", "one click, with sensible defaults."],
      ["Customise", "choose the name, size and login first."],
    ],
  },
  libOs: {
    title: "Operating systems",
    body: "A clean machine cloned from a prepared image, ready to sign in to within a minute or two. Nothing else is installed.",
    terms: [["GPU-ready", "NVIDIA drivers are already installed, for VMs that will book GPU time."]],
  },
  libManual: {
    title: "Install it yourself",
    body: "An empty VM that boots an installer disc (ISO). You pick the user, password, disks and network on the console, exactly like installing on a real PC. The portal cannot set up your login for you here.",
  },
  serviceList: {
    title: "Published services",
    body: "Websites and servers other members run on their VMs and have chosen to share. You need to be on a network that can reach them. They are run by their owners, not by the infrastructure team.",
  },
  gpuDevice: {
    title: "A GPU",
    body: "One physical graphics card in one of the cluster's servers. It can be plugged into a single VM at a time.",
    terms: [
      ["Free", "no VM has it right now."],
      ["In use", "attached to the VM shown, usually for a booking."],
    ],
  },
  gpuSchedule: {
    title: "Schedule",
    body: "Every booking for the week, one row per VM. Bookings are for a GPU from the pool, not a particular card: whichever is free is attached when the slot starts.",
  },
  infraCluster: {
    title: "Cluster summary",
    body: "What the portal sees on this cluster right now.",
    terms: [
      ["Portal VMs", "VMs the portal created or adopted, and tracks an owner for."],
      ["Not managed", "VMs that exist in Proxmox but the portal has no record of."],
      ["Allocated", "the sizes VMs were given, whether or not they are running."],
    ],
  },
  approvals: {
    title: "Approvals",
    body: "Requests that wait for a decision. The requester is notified either way, and a note you add is shown to them.",
    terms: [
      ["New VM", "approving creates it straight away."],
      ["GPU access", "lets an existing VM book GPU time. It does not attach a GPU."],
      ["Publish a service", "opens one port on the VM's firewall to the addresses the cluster allows."],
    ],
  },
  myRequests: {
    title: "My requests",
    body: "Everything of yours that is waiting for the infrastructure team to decide: new VMs on clusters that need approval, GPU access, services you asked to publish and higher limits. You get a notification when each one is decided.",
  },
  allVms: {
    title: "All virtual machines",
    body: "Every VM the portal manages, whoever owns it. Open one to act on it as an admin: you can do everything its owner can, and each action is recorded in the audit log.",
  },
  unmanaged: {
    title: "Not managed by the portal",
    body: "VMs that exist on the cluster but were not created here, so nobody can see or control them in the portal. Adopting one records an owner for it and puts it under the portal's rules, including the firewall on isolated clusters. Nothing on its disk changes.",
  },
  gpuAssign: {
    title: "Assigning GPUs by hand",
    body: "Infrastructure can give a GPU to a VM or take it back outside the booking system. Both restart the VM. A VM holding a GPU without a booking gives it up when someone else's booking starts.",
  },
  imagesListed: {
    title: "In the library",
    body: "What members can pick when they create a VM on this cluster.",
    terms: [
      ["Template", "a prepared Proxmox VM that is cloned. Needs cloud-init and the guest agent."],
      ["ISO", "an installer disc the member runs by hand."],
      ["Hidden", "kept for existing VMs but no longer offered."],
    ],
  },
  imagesUnlisted: {
    title: "Templates not yet listed",
    body: "Templates found in Proxmox on this cluster that the library does not offer yet. Add one to let members deploy from it.",
  },
  imagesIso: {
    title: "ISO installers",
    body: "Installer discs on the cluster's ISO storage. Upload them in Proxmox; add one here to offer it under Install it yourself.",
  },
  setupsAdmin: {
    title: "Ready-made setups",
    body: "Each setup is a bash script the portal runs as root inside a member's new VM, through the guest agent. Only the infrastructure team can read or change the scripts, so review them like any code that runs with full rights.",
    terms: [
      ["Hidden", "no longer offered; existing VMs are unaffected."],
      ["Labs only", "used by a lab blueprint, not shown in the library."],
    ],
  },
  networkPolicy: {
    title: "Network policy",
    body: "How this cluster's VMs sit on the network. Change it by editing the cluster.",
    terms: [
      [
        "Isolated",
        "each VM's Proxmox firewall drops inbound traffic except the owner's access ports, lab peers and published services.",
      ],
      ["Open LAN", "the portal does not filter traffic."],
      [
        "Re-apply",
        "rewrites the portal's own firewall rules on every VM. Rules added by hand are left alone.",
      ],
    ],
  },
  allServices: {
    title: "All published services",
    body: "Every port any member has published or asked to publish. Unpublishing closes the port on the VM's firewall immediately.",
  },
  people: {
    title: "People",
    body: "Everyone who has signed in at least once.",
    terms: [
      [
        "Groups",
        "their Authentik groups as of their last sign-in. These decide which clusters they can use and who is an admin.",
      ],
      ["Allocated", "the total size of their VMs, running or not."],
    ],
  },
  activityLog: {
    title: "Operations",
    body: "Jobs the portal ran on the clusters: creating, starting, backing up, moving GPUs and so on, each with its log. Look here when something failed.",
  },
  auditLog: {
    title: "Changes",
    body: "The audit log: a record of who asked for what and when, including things that are not jobs: approvals, sharing, password resets, console sessions. Secrets are never written here.",
  },
  clusterLoad: {
    title: "Cluster load",
    body: "Average CPU and memory in use across the cluster's servers over the last day, from Proxmox. It counts everything running there, not just portal VMs.",
  },
  clustersAdmin: {
    title: "Clusters",
    body: "Every cluster the portal manages is set up here, not in a file. Adding one needs only its API address and an API token; the rest are rules you can change at any time.",
    terms: [
      ["Out of service", "its settings or secret cannot be used; fix them and save."],
      ["Remove", "possible once no VMs managed here are on it. Proxmox is not touched."],
    ],
  },
  clusterConnection: {
    title: "Connection",
    body: "How the portal reaches Proxmox. Test connection tries these settings without saving and reports the nodes it finds.",
    terms: [
      [
        "Token secret",
        "stored encrypted, or read from an environment variable. Never shown again either way.",
      ],
      ["API address", "any one node of the cluster, reachable from where the portal runs."],
    ],
  },
  clusterPolicy: {
    title: "Access and approval",
    body: "Who sees this cluster, and what happens when they ask for a VM.",
    terms: [
      ["Self-service", "VMs are created immediately, within the limits. People can ask for higher limits."],
      ["Approval", "each request waits for the infrastructure team."],
      ["Groups", "leave empty to offer the cluster to everyone who can sign in."],
    ],
  },
  clusterLimits: {
    title: "Limits",
    body: "Applied to everyone on this cluster except administrators. Someone who needs more asks from My VMs, and their request appears under Approvals.",
    terms: [
      ["Largest single VM", "the most one VM may have."],
      ["Total per person", "the most one person's VMs may add up to. 0 means no limit."],
    ],
  },
  clusterPlacement: {
    title: "Where VMs go",
    body: "The storage and network new VMs are created on, and the block of VM IDs the portal may use. Use the names exactly as Proxmox shows them.",
  },
  clusterLifecycle: {
    title: "Features and housekeeping",
    body: "What is offered on this cluster, and how unused VMs are reclaimed. Expired and idle VMs are shut down, never deleted.",
    terms: [
      ["Lifetime", "days before a VM is shut down unless its owner extends it."],
      [
        "Idle",
        "days of almost no CPU or network before the owner is warned; the VM stops after the second number.",
      ],
    ],
  },
  clusterGpus: {
    title: "GPUs",
    body: "List each GPU and the node it is in. People with approved VMs book time, and the portal attaches a free GPU when the booking starts.",
    terms: [
      [
        "Resource mapping",
        "one Proxmox PCI mapping that contains every GPU. API tokens can only attach mapped devices.",
      ],
    ],
  },
  raiseLimits: {
    title: "Asking for more",
    body: "If the limits here are too small for what you are doing, say what you need and why. The infrastructure team decide, and you are notified either way. Your existing VMs are not affected.",
  },
  increases: {
    title: "Higher limits",
    body: "Requests from people who need more than a cluster's limits. Approving raises the limits for that person on that cluster only. You can change the numbers before approving, and take raised limits back later; their VMs are never touched.",
  },
  settingsAccess: {
    title: "Who can use it",
    body: "Access is decided by the groups your identity provider reports at sign-in, so changes here reach each person the next time they sign in.",
    terms: [
      ["Use the portal", "members of these groups can sign in and see the clusters they are allowed on."],
      [
        "Administrators",
        "get the Infrastructure workspace: clusters, approvals, every VM and these settings.",
      ],
      [
        "Always administrators",
        "set where the portal is installed, not here, so a mistake on this page cannot lock everyone out.",
      ],
    ],
  },
  settingsNotify: {
    title: "Notifications",
    body: "People always see their notifications under the bell. A webhook lets another system, such as a chat bot, pass them on. It identifies each person by their sign-in id, never by email, and anything it does not accept is retried for a day.",
  },
} as const satisfies Record<string, Topic>;

export type HelpTopic = keyof typeof HELP;

/**
 * A small "?" that explains a term in a card: on hover with a mouse, and on
 * click, tap or Enter otherwise (which also pins it open).
 */
export function HelpTip({ topic, label }: { topic: HelpTopic; label?: string }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const help: Topic = HELP[topic];
  const hover = (next: boolean) => (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || pinned.current) return;
    clearTimeout(timer.current);
    // A short delay either way: no flicker when passing over, time to reach the card.
    timer.current = setTimeout(() => setOpen(next), next ? 120 : 180);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        clearTimeout(timer.current);
        pinned.current = next;
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`What is ${label ?? help.title}?`}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:text-primary"
          onPointerEnter={hover(true)}
          onPointerLeave={hover(false)}
        >
          <CircleHelp className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        alignOffset={-12}
        sideOffset={6}
        collisionPadding={12}
        className="w-80 max-w-[calc(100vw-1.5rem)] rounded-xl p-0 text-left font-normal whitespace-normal shadow-lg"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
      >
        <p className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-sm font-semibold text-foreground">
          <CircleHelp className="size-4 text-primary" aria-hidden />
          {help.title}
        </p>
        <div className="space-y-2.5 px-4 py-3 text-[13px] leading-relaxed tracking-normal text-muted-foreground">
          <p>{help.body}</p>
          {help.terms ? (
            <dl className="space-y-1.5">
              {help.terms.map(([term, text]) => (
                <div key={term} className="flex gap-2">
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                  <div>
                    <dt className="inline font-semibold text-foreground">{term}</dt>{" "}
                    <dd className="inline">{text}</dd>
                  </div>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
