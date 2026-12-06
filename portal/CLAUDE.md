# MACS portal — agent rules

Built from monashautomation/MA-App-Template. Platform rules: central-platform-argocd (`CLAUDE.md`, `docs/standards/app-standard.md`, `docs/brand/`).

## Commands

```bash
pnpm install && docker compose up -d && cp .env.example .env   # then fill .env
pnpm db:migrate        # create/apply migrations (dev)
pnpm dev               # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test && pnpm build   # what CI runs
# engine tests need an EMPTY Postgres database, else they are skipped:
TEST_DATABASE_URL=postgresql://postgres:dev@localhost:5432/macs_test pnpm test
node scripts/mock-authentik.mjs   # dev-only sign-in; with MACS_CONFIG=./config.dev.yaml nothing real is touched
```

## Hard rules

- Every API route is wrapped in `api(role, handler)` (`src/server/http.ts`), which is the template's `withAuth` plus error mapping. Throw `HttpError(status, message)` for anything the caller should see. Pages use `requireUser`. Hiding UI is not access control.
- Rows members own carry `ownerId`; every query filters on it (see `getVm` in `src/server/handlers/vms.ts`). Someone else's id → 404.
- Identity is the Authentik `sub`. Never match or link users by email. Don't re-enable better-auth account linking.
- Roles come from Authentik groups (`ADMIN_GROUPS`, `MEMBER_GROUPS`), checked per request. Never store a role a user can edit.
- Validate every input with zod. Return `toPublicUser()` for other people; no emails/groups unless the view needs them.
- Build URLs with `absoluteUrl()` / `safeRedirectPath()` (`src/lib/url.ts`), never from `request.url` or Host.
- Services call with their own key (`SERVICE_KEYS`), never a shared secret.
- No secrets in Git. New env var → `src/env.ts`, `.env.example`, and the OpenBao entry (tell Systems & Infra).
- UI: use the components from the `@monashautomation/ui` package (`import { Button } from "@monashautomation/ui/button"`; catalogue in MA-App-UI's `COMPONENTS.md`). `AppShell` frames every page, one primary button per view, `StatusBadge` for states. Never copy a shared component into this repo. Need one that doesn't exist? Add it to MA-App-UI, release it, and bump the dependency here.
- Colours only from brand tokens (`bg-primary`, `text-muted-foreground`…); no hex or raw palette classes (`pnpm lint` runs `ma-brand-lint`).
- Schema changes: new Prisma migration, forward-only. Data work against local Postgres unless a human says "live".
- Logs: `logger` (JSON); log user ids, never emails or tokens.

## This app

- Layout: route files in `src/app/api/v1` stay thin; behaviour lives in `src/server/handlers` (authorisation, validation) and `src/server/services` (the Proxmox engine). Screens are in `src/components/macs`.
- Proxmox is reached only through the `ProxmoxDriver` interface (`src/server/proxmox/types.ts`). Add a call to the interface, the real client **and** the mock, and cover it in `tests/`.
- Anything slow on Proxmox runs as a job (`startJob`): one running job per VM, enforced by a partial unique index.
- The engine keeps state in memory (`src/server/core.ts`): the app is a single replica. Don't add anything that assumes two.
- GPU holders are always derived from live `hostpci` config, never stored.
- Firewall rules the portal owns are marked `macs:`; never touch others.
- Cluster settings keys are snake_case (`clusterSchema` in `src/server/config.ts`); everything else is camelCase.
- Nothing site-specific in code: no cluster names, addresses, group names, VPN or team names. Clusters live in the database and are managed in the app (`services/clusters.ts`); wording stays generic ("the infrastructure team"); an organisation's own names come from settings (`ORG_NAME`, a cluster's network description).
- Configuration an administrator may want to change belongs in the app (clusters; `services/settings.ts` for site settings), not in env vars or files. Only what is needed before anyone can sign in stays in the deployment (database, sign-in provider, `APP_URL`, `ADMIN_GROUPS`). Roles are resolved with `rolesFor(groups)`, never from `env()` directly.
- A cluster's API secret is stored only encrypted (`secretbox.ts`) or as the name of an environment variable. No API response, log or audit entry may contain it; admin output goes through `adminClusters`, which never includes it.
- Limits and quotas are always read through `limitsFor(cluster, userId)`, which applies a person's approved increase; never read `cluster.limits` or `cluster.quota` directly when checking a request.
- Setup scripts run as root in members' VMs: only admin routes may read or write `Setup.script`, and member-facing output must never include it.
- A generated VM password is returned once from create and passed to provisioning through `core.setIntent`; never write it to the database, a job log or the audit log.
- The same goes for a rebuild's or reset's password and a lab's secret (`labSecret` derives it; it is not stored). Passwords reach a guest only through `cipassword` or `setGuestPassword`, never inside a script.
- `getVm(who, id)` means owner or admin. Pass `"use"` only for what someone a VM is shared with may do: view, power, console/terminal, extend, add a key.
- Anything typed by a user that ends up in a guest script (SSH keys) is rebuilt from validated parts first (`normalizeKeys`).
- Tell people about things that happen while they are away with `notify`/`notifyVm`; identify them to the webhook by `sub`, never email.
- Never point tests or `config.dev.yaml` (a seed file of simulated clusters) at a real cluster.
