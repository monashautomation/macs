# Adding a cluster

Clusters are added in the app, under **Infrastructure → Clusters → Add cluster**.
That page shows these same steps with copy buttons. This page is for reading
ahead, or for whoever runs the Proxmox side.

## 1. On Proxmox (once per cluster)

Run these as root in a shell on any one node of the cluster (Node → Shell in
the Proxmox web UI).

1. **Check the version**, because the privilege names differ between 8 and 9:

   ```bash
   pveversion
   ```

2. **Create a role for the portal.** Proxmox VE 9:

   ```bash
   pveum role add MACSPortal -privs "VM.Allocate VM.Clone VM.Audit VM.PowerMgmt VM.Console VM.Migrate VM.Backup VM.Snapshot VM.Snapshot.Rollback VM.Config.CDROM VM.Config.CPU VM.Config.Cloudinit VM.Config.Disk VM.Config.HWType VM.Config.Memory VM.Config.Network VM.Config.Options VM.GuestAgent.Audit VM.GuestAgent.Unrestricted Datastore.AllocateSpace Datastore.Audit SDN.Use Sys.Audit Mapping.Use"
   ```

   Proxmox VE 8 (`VM.Monitor` instead of the two guest-agent privileges):

   ```bash
   pveum role add MACSPortal -privs "VM.Allocate VM.Clone VM.Audit VM.PowerMgmt VM.Console VM.Migrate VM.Backup VM.Snapshot VM.Snapshot.Rollback VM.Config.CDROM VM.Config.CPU VM.Config.Cloudinit VM.Config.Disk VM.Config.HWType VM.Config.Memory VM.Config.Network VM.Config.Options VM.Monitor Datastore.AllocateSpace Datastore.Audit SDN.Use Sys.Audit Mapping.Use"
   ```

   If the role already exists on this Proxmox, skip this step.

3. **Create the portal's user and give it the role.** The role limits what the
   portal can do; granting it at `/` lets it use every node, storage and network.

   ```bash
   pveum user add macs@pve --comment "MACS portal"
   ```

   ```bash
   pveum acl modify / --users macs@pve --roles MACSPortal
   ```

4. **Create the API token.** Copy the `value` it prints: Proxmox shows it once.

   ```bash
   pveum user token add macs@pve portal --privsep 0
   ```

   The token ID is `macs@pve!portal`.

5. **Only for GPUs: map the cards.** Datacenter → Resource Mappings → PCI
   Devices → Add. One mapping holding every GPU, one entry per node. API tokens
   cannot attach a card without a mapping.

6. **Only to isolate VMs from each other: turn on the datacenter firewall.**
   Datacenter → Firewall → Options → Firewall: Yes. Check its rules first so the
   web UI and SSH stay reachable.

Templates offered in the library need cloud-init and `qemu-guest-agent`.

## 2. In the app

1. **Connection:** a name and ID, the API address of any node as the portal
   reaches it (for example `https://pve1.example.org:8006`), the token ID and the
   secret from step 4.
2. **Test connection.** The rest of the form stays closed until this succeeds.
   It lists the nodes and templates it finds, names any privilege the token is
   missing, and fills in what it can read from the cluster: storage for disks,
   ISOs and backups, the network bridge, a free VM ID range, and the GPU mapping
   and its cards. Change anything it picked before saving.
3. **Who can use it** (Authentik groups, self-service or approval), **limits**,
   **network** and **GPUs**, then **Add cluster**.
4. **Library:** add the cluster's templates and ISOs under Infrastructure →
   Library.

The secret is stored encrypted and never shown again. To use a secret from the
deployment instead (for example from OpenBao), choose "From an environment
variable" and give the variable's name; the deployment must then supply it.

The portal reaches Proxmox on port 8006 from its pod. The deployment's network
policy allows 8006 to any address; if Systems & Infra have narrowed it, add the
new cluster's management network.
