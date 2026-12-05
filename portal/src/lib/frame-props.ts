import { env, libraryUrl } from "@/env";
import type { Principal } from "@/lib/authz";
import { canUse, hasGpus } from "@/server/config";
import { core } from "@/server/core";

/** What the app frame needs to draw the nav for this person. */
export function frameProps(principal: Extract<Principal, { kind: "user" }>) {
  const e = env();
  const clusters = core().cfg.clusters.filter((c) => canUse(c, principal));
  return {
    appName: e.APP_NAME,
    libraryUrl: libraryUrl(),
    userName: principal.name,
    isAdmin: principal.roles.has("admin"),
    hasGpus: clusters.some(hasGpus),
    hasServices: clusters.some((c) => c.network.services),
  };
}
