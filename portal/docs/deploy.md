# Deploying MACS to macs.monashautomation.com

The deployment is defined in two places:

- **central-platform-argocd `apps/macs/`**: the Argo CD Application, the Helm
  values (image, env, ingress). Merging there is the deploy. It holds no
  cluster settings: clusters are added in the app once it is running.
- **this repo, `portal/deploy/extra/`**: the ExternalSecret, the Postgres
  StatefulSet and nightly dump, and the NetworkPolicies. The platform pins a
  commit of this repo, so a push here deploys nothing until that pin moves.

Nothing below has been applied to the cluster. Steps marked **S&I** need a
Systems & Infra member.

## Before the first deploy

1. **MA-App-UI must be public.** `@monashautomation/ui` is installed as a
   tarball of a pinned `MA-App-UI` commit (the URL is case-sensitive), fetched anonymously, so both CI and
   the image build fail with a 404 while that repository is private.
2. **CI builds the image.** On every push to `main` that touches `portal/`,
   `.github/workflows/portal-ci.yml` builds, scans and signs
   `ghcr.io/monashautomation/macs`. It opens the image-bump PR against
   `apps/macs/values.yaml` only once this repository has the platform deploy
   app's credentials (`PLATFORM_DEPLOY_APP_ID` variable and
   `PLATFORM_DEPLOY_APP_KEY` secret, from Systems & Infra) and that folder is
   on the platform's `main` (step 7). Until then, copy the tag and digest from
   the workflow run into `values.yaml` by hand.
3. **Authentik (S&I).** Create an OAuth2/OpenID provider and application with
   slug `macs`: confidential client, redirect URI
   `https://macs.monashautomation.com/api/auth/oauth2/callback/authentik`,
   scopes `openid profile email` plus a `groups` scope mapping that puts the
   user's group names in a `groups` claim. Bind the application to the groups
   allowed in. Check `ADMIN_GROUPS` and each cluster's `allowed_groups` in the
   values against the real group names.
4. **Proxmox (S&I).** On each cluster create a user and API token for the
   portal (for example `macs@pve!portal`, privilege separation off) with a role
   holding: `VM.Allocate VM.Clone VM.Config.CDROM VM.Config.CPU
   VM.Config.Cloudinit VM.Config.Disk VM.Config.HWType VM.Config.Memory
   VM.Config.Network VM.Config.Options VM.Audit VM.PowerMgmt VM.Console
   VM.Migrate VM.Snapshot VM.Snapshot.Rollback VM.Backup VM.Monitor
   VM.GuestAgent.Audit VM.GuestAgent.Unrestricted Datastore.AllocateSpace
   Datastore.Audit SDN.Use Sys.Audit Mapping.Use`, on `/vms`, the VM and backup
   storages, the SDN zone/bridge and `/mapping/pci/<name>`. For GPUs create a
   **PCI resource mapping** covering every card (API tokens cannot attach raw
   PCI ids). Turn the **datacenter firewall on** on the homelab cluster
   (isolation depends on it) after checking its rules allow what must keep
   working. Templates need `qemu-guest-agent` and cloud-init.
5. **Clusters are added after the first deploy**, in the app (see "First
   run"). Have ready for each: the API address as the pods reach it, the token
   id and secret from step 4, the storage and bridge names, a free VMID range,
   and for GPUs the node of each card and the PCI mapping name.
6. **OpenBao (S&I).** The same shape as every other app (platform
   `docs/MIGRATION.md`, "Moving an app's secrets into OpenBao"), in the OpenBao UI:
   1. **Secrets engine:** enable a KV **version 2** engine at path `macs`.
   2. **Policy** `macs-policy`:

      ```hcl
      path "macs/data/*"     { capabilities = ["read"] }
      path "macs/metadata/*" { capabilities = ["read", "list"] }
      ```

   3. **Kubernetes-auth role** `macs` (auth mount `kubernetes`): bound service
      account `macs-eso`, bound namespace `macs`, alias source
      `serviceaccount_uid`, policy `macs-policy`.
   4. **Secret** `app` in the `macs` engine (so its full path is `macs/app`),
      with these keys. Every key becomes an environment variable of the portal:

   | Key                                              | Value                                                           |
   | ------------------------------------------------ | --------------------------------------------------------------- |
   | `POSTGRES_PASSWORD`                              | `openssl rand -hex 24` (hex, so it is safe inside a URL)        |
   | `DATABASE_URL`                                   | `postgresql://macs:<POSTGRES_PASSWORD>@macs-postgres:5432/macs` |
   | `BETTER_AUTH_SECRET`                             | `openssl rand -base64 48`                                       |
   | `AUTHENTIK_CLIENT_ID`, `AUTHENTIK_CLIENT_SECRET` | from step 3                                                     |
   | `SERVICE_KEYS`                                   | `{}`                                                            |
   | `RESEARCH_PVE_TOKEN`, `HOMELAB_PVE_TOKEN`        | token secrets from step 4                                       |

   Optional later: `NOTIFY_WEBHOOK_URL` and `NOTIFY_WEBHOOK_TOKEN` (Discord bot).
   External Secrets refreshes hourly; to pick up a change sooner, refresh the
   `macs-secrets` ExternalSecret in Argo and restart the Deployment.
   The image is private: the `macs` namespace is labelled `ma/ghcr-pull`, so
   the platform copies the shared registry login in as `ghcr-pull-secret`.

   `BETTER_AUTH_SECRET` also derives lab secrets: rotating it signs everyone
   out and changes the shared secret of existing labs.
7. **Platform PR (S&I review).** Merge the `apps/macs/` PR in
   central-platform-argocd, after pointing its `app.yaml` at a commit of
   `macs` that is on `main`. Argo creates namespace `macs` and syncs. The app
   pod waits in its `migrate` init container until the secret and the database
   exist; that is expected on first sync.
8. **Route (S&I).** `macs.monashautomation.com` → Traefik through the
   Cloudflare tunnel, publicly reachable like the other apps: people need only
   their Authentik sign-in to use the portal, not NetBird. Websockets must be
   allowed: the console and terminal use
   `wss://macs.monashautomation.com/console-ws`. Everything except
   `/api/healthz` and `/api/readyz` requires a signed-in session, and the
   websocket needs a one-time token issued to that session. (Connecting to a
   VM itself over SSH or remote desktop still goes over NetBird; the in-browser
   console and terminal do not.)
9. **Egress.** The portal pod must reach each Proxmox API on 8006 from the
   Kubernetes pod network. Narrow the NetworkPolicy's 8006 rule to the Proxmox
   management network once the addresses are known.

## First run

- Sign in as a Systems & Infra member, open Infrastructure → Clusters → Add
  cluster, fill in the connection and press **Test connection** before saving.
  Set self-service or approval, limits and network rules there too. Then
  Infrastructure → Overview: each cluster should show its nodes. "Cluster
  unreachable" there is step 4 or 9.
- Infrastructure → Image library: add the templates and ISOs found on each
  cluster. A new cluster offers nothing until it has at least one image.
- Infrastructure → Virtual machines → adopt: bring existing VMs under the
  portal instead of recreating them.
- Infrastructure → Network → Re-apply after any change to network sources.
- Try one homelab VM end to end (deploy, terminal, snapshot, delete) before
  announcing it. None of the Proxmox calls have run against a real node yet;
  the README's "Known gaps" lists what to watch.

## Operating notes

- **One replica, `Recreate`.** A deploy restarts the app: running jobs are
  marked failed, open consoles drop, GPU bookings resume on the next scheduler
  pass. Deploy outside booked GPU hand-over times when you can.
- **Migrations** run in the `migrate` init container (`prisma migrate deploy`)
  before the app starts. They are forward-only.
- **Backups.** `macs-postgres-backup` dumps the database nightly to its own
  volume and keeps 14 days. That volume is in the same cluster as the
  database: it protects against mistakes, not against losing the storage.
- **Rollback** is reverting the image-bump commit in central-platform-argocd.
  A rollback across a migration needs the database restored too.
- **Who may use the portal, extra administrator groups, the organisation name
  and the notification webhook** are changed under Infrastructure → Settings.
  The values in `apps/macs/values.yaml` (`MEMBER_GROUPS`, `ORG_NAME`) are only
  the starting point until someone saves that page. `ADMIN_GROUPS` there is
  permanent: those groups are always administrators.
- **Adding or changing clusters, limits and approval rules** is done in the
  app (Infrastructure → Clusters) and applies immediately; no PR or restart.
- **Cluster token secrets** typed into the app are encrypted with a key derived
  from `BETTER_AUTH_SECRET`. If that secret changes, each cluster shows "out of
  service" until its token is entered again.
