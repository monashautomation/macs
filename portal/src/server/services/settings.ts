import { z } from "zod";
import { env } from "@/env";
import { db } from "@/lib/db";
import { type Role, rolesForGroups } from "@/lib/roles";
import { open, seal } from "@/server/secretbox";

/**
 * Settings the infrastructure team manage in the app rather than in files:
 * the organisation's name, which groups may use the portal or administer it,
 * and where notifications are sent.
 *
 * Until someone saves them, the values come from the environment (ORG_NAME,
 * MEMBER_GROUPS, NOTIFY_WEBHOOK_*), so an install can start with sensible
 * defaults. Three things stay in the deployment on purpose, because the app
 * needs them before anyone can sign in to change anything: the database, the
 * sign-in provider, and ADMIN_GROUPS. Groups listed there are always
 * administrators, whatever is saved here, so nobody can lock the team out.
 */
const group = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^\s,][^,]*$/, "group names cannot contain commas");

export const SiteValues = z.object({
  orgName: z.string().trim().max(80).default(""),
  /** Groups that may use the portal. Empty = everyone who can sign in. */
  memberGroups: z.array(group).max(50).default([]),
  /** Administrator groups in addition to ADMIN_GROUPS. */
  adminGroups: z.array(group).max(20).default([]),
  /** Where notifications are also POSTed. Empty = in the app only. */
  notifyUrl: z.union([z.literal(""), z.url({ protocol: /^https?$/ })]).default(""),
});
export type SiteValues = z.infer<typeof SiteValues>;

export interface SiteSettings extends SiteValues {
  /** ADMIN_GROUPS from the deployment plus adminGroups: who is an administrator. */
  allAdminGroups: string[];
  /** Server-side only. Never send this to a browser. */
  notifyToken: string;
  /** false while the values still come from the environment. */
  saved: boolean;
}

const KEY = "site";
const TTL_MS = 5000;
const cache = globalThis as unknown as { macsSettings?: { at: number; value: SiteSettings } };

export function forgetSettings() {
  cache.macsSettings = undefined;
}

/** The settings in force. Read from the database at most every few seconds. */
export async function siteSettings(): Promise<SiteSettings> {
  const hit = cache.macsSettings;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const e = env();
  const row = await db.setting.findUnique({ where: { key: KEY } });
  const parsed = row ? SiteValues.safeParse(row.value) : null;
  const values: SiteValues = parsed?.success
    ? parsed.data
    : {
        orgName: e.ORG_NAME,
        memberGroups: e.MEMBER_GROUPS,
        adminGroups: [],
        notifyUrl: e.NOTIFY_WEBHOOK_URL,
      };
  const value: SiteSettings = {
    ...values,
    allAdminGroups: [...new Set([...e.ADMIN_GROUPS, ...values.adminGroups])],
    notifyToken: row ? (row.secretEnc ? (open(row.secretEnc) ?? "") : "") : e.NOTIFY_WEBHOOK_TOKEN,
    saved: !!parsed?.success,
  };
  cache.macsSettings = { at: Date.now(), value };
  return value;
}

/** A person's roles from their groups, under the settings in force. */
export async function rolesFor(groups: readonly string[]): Promise<Set<Role>> {
  const s = await siteSettings();
  return rolesForGroups(groups, s.allAdminGroups, s.memberGroups);
}

/**
 * Save the settings. `notifyToken`: a string sets it, "" clears it, undefined
 * keeps what is saved (or, the first time, carries the environment's over).
 */
export async function saveSettings(values: SiteValues, notifyToken?: string): Promise<SiteSettings> {
  const current = await db.setting.findUnique({ where: { key: KEY } });
  const carried = current
    ? current.secretEnc
    : env().NOTIFY_WEBHOOK_TOKEN
      ? seal(env().NOTIFY_WEBHOOK_TOKEN)
      : "";
  const secretEnc = notifyToken === undefined ? carried : notifyToken ? seal(notifyToken) : "";
  await db.setting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: values, secretEnc },
    update: { value: values, secretEnc },
  });
  forgetSettings();
  return siteSettings();
}
