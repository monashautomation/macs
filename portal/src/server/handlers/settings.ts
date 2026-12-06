import { z } from "zod";
import { env } from "@/env";
import { core } from "@/server/core";
import { HttpError, type Who } from "@/server/http";
import { SiteValues, saveSettings, siteSettings } from "@/server/services/settings";

/** Site settings, changed by the infrastructure team in the app. */

function out(s: Awaited<ReturnType<typeof siteSettings>>) {
  return {
    orgName: s.orgName,
    memberGroups: s.memberGroups,
    adminGroups: s.adminGroups,
    /** From the deployment: always administrators, not editable here. */
    fixedAdminGroups: env().ADMIN_GROUPS,
    notifyUrl: s.notifyUrl,
    /** Whether a webhook token is saved. The token itself is never returned. */
    hasNotifyToken: !!s.notifyToken,
    saved: s.saved,
  };
}

export async function getSettings() {
  return out(await siteSettings());
}

export const SettingsUpdate = SiteValues.extend({
  /** A new webhook token. Omit to keep the saved one; "" removes it. */
  notifyToken: z.string().max(1000).optional(),
});

export async function updateSettings(who: Who, body: z.infer<typeof SettingsUpdate>) {
  const { notifyToken, ...values } = body;
  const before = await siteSettings();
  // Whoever is saving must still be an administrator afterwards.
  const admins = new Set([...env().ADMIN_GROUPS, ...values.adminGroups]);
  if (!who.groups.some((g) => admins.has(g))) {
    throw new HttpError(422, "that would remove your own administrator access");
  }
  const after = await saveSettings(values, notifyToken);
  const changed = (["orgName", "memberGroups", "adminGroups", "notifyUrl"] as const).filter(
    (k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]),
  );
  // Group names are worth recording; the token never is.
  const detail = [
    ...changed.map((k) => `${k}=${JSON.stringify(after[k])}`),
    ...(notifyToken !== undefined ? [`notifyToken ${notifyToken ? "set" : "removed"}`] : []),
  ];
  await core().audit(who.id, "edit-settings", "", detail.join(" ") || "no changes");
  return out(after);
}

/** Send a sample notification to the saved webhook and report what came back. */
export async function testWebhook(who: Who) {
  const { notifyUrl, notifyToken } = await siteSettings();
  if (!notifyUrl) throw new HttpError(409, "save a webhook address first");
  try {
    const res = await fetch(notifyUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(notifyToken ? { Authorization: `Bearer ${notifyToken}` } : {}),
      },
      body: JSON.stringify({
        id: "test",
        kind: "test",
        title: "Test notification",
        body: `Sent by ${who.name} from the settings page.`,
        url: null,
        user: { sub: null, name: who.name },
        createdAt: new Date().toISOString(),
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, status: 0, error: (e as Error).message };
  }
}
