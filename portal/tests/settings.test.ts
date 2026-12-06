import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import * as infra from "@/server/handlers/infra";
import * as m from "@/server/handlers/manage";
import * as st from "@/server/handlers/settings";
import * as h from "@/server/handlers/vms";
import { open } from "@/server/secretbox";
import { rolesFor, siteSettings } from "@/server/services/settings";
import { expectHttp, hasDb, KEY, Portal } from "./portal";

const values = { orgName: "", memberGroups: [], adminGroups: [], notifyUrl: "" };

describe.skipIf(!hasDb)("settings managed in the app", () => {
  let p: Portal;
  beforeEach(async () => {
    p = await Portal.create();
  });

  it("starts from the deployment's defaults and is taken over on the first save", async () => {
    expect(await st.getSettings()).toMatchObject({
      saved: false,
      memberGroups: [],
      fixedAdminGroups: ["admins"],
    });
    expect([...(await rolesFor(["anyone"]))]).toEqual(["member"]); // MEMBER_GROUPS empty: everyone
    expect([...(await rolesFor(["admins"]))].sort()).toEqual(["admin", "member"]);

    const admin = p.who("admin");
    await st.updateSettings(admin, {
      ...values,
      orgName: "Example University",
      memberGroups: ["staff", "students"],
      adminGroups: ["lab-leads"],
    });
    expect(await st.getSettings()).toMatchObject({
      saved: true,
      orgName: "Example University",
      memberGroups: ["staff", "students"],
      adminGroups: ["lab-leads"],
    });
    // Roles follow the saved groups straight away.
    expect([...(await rolesFor(["anyone"]))]).toEqual([]);
    expect([...(await rolesFor(["students"]))]).toEqual(["member"]);
    expect([...(await rolesFor(["lab-leads"]))].sort()).toEqual(["admin", "member"]);
    // The deployment's admin group cannot be taken away from here.
    expect((await rolesFor(["admins"])).has("admin")).toBe(true);
    const audit = (await db.audit.findMany({ where: { action: "edit-settings" } }))[0]!;
    expect(audit.detail).toContain('memberGroups=["staff","students"]');
  });

  it("refuses a change that would remove the saver's own admin access, and bad input", async () => {
    const lead = { ...p.who("bob"), groups: ["lab-leads"], roles: new Set(["member", "admin"] as const) };
    await st.updateSettings(p.who("admin"), { ...values, adminGroups: ["lab-leads"] });
    await expectHttp(
      st.updateSettings(lead, { ...values, adminGroups: [] }),
      422,
      /your own administrator access/,
    );
    await st.updateSettings(lead, { ...values, adminGroups: ["lab-leads", "ops"] });
    expect((await siteSettings()).allAdminGroups.sort()).toEqual(["admins", "lab-leads", "ops"]);
    expect(st.SettingsUpdate.safeParse({ ...values, notifyUrl: "ftp://x" }).success).toBe(false);
    expect(st.SettingsUpdate.safeParse({ ...values, notifyUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(st.SettingsUpdate.safeParse({ ...values, memberGroups: ["a,b"] }).success).toBe(false);
    expect(
      st.SettingsUpdate.safeParse({ ...values, notifyUrl: "http://bot.internal:8080/hook" }).success,
    ).toBe(true);
  });

  it("keeps the webhook token encrypted and out of every response, and uses it to deliver", async () => {
    const admin = p.who("admin");
    const calls: { url: string; auth: string | null; kind: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({
        url,
        auth: new Headers(init.headers).get("authorization"),
        kind: JSON.parse(String(init.body)).kind,
      });
      return new Response(null, { status: 204 });
    });
    try {
      await expectHttp(st.testWebhook(admin), 409, /save a webhook address first/);
      const saved = await st.updateSettings(admin, {
        ...values,
        notifyUrl: "https://bot.example.org/hooks/portal",
        notifyToken: "s3cret-token",
      });
      expect(saved).toMatchObject({
        hasNotifyToken: true,
        notifyUrl: "https://bot.example.org/hooks/portal",
      });
      expect(JSON.stringify(saved)).not.toContain("s3cret-token");
      const row = await db.setting.findUniqueOrThrow({ where: { key: "site" } });
      expect(JSON.stringify(row)).not.toContain("s3cret-token");
      expect(open(row.secretEnc)).toBe("s3cret-token");
      expect(JSON.stringify(await db.audit.findMany())).not.toContain("s3cret-token");

      expect(await st.testWebhook(admin)).toEqual({ ok: true, status: 204 });
      // Saving other settings keeps the token; "" removes it.
      await st.updateSettings(admin, {
        ...values,
        notifyUrl: "https://bot.example.org/hooks/portal",
        orgName: "X",
      });
      expect((await st.getSettings()).hasNotifyToken).toBe(true);

      // A real notification goes to the saved webhook with the token.
      const vm = await h.createVm(p.who("alice"), {
        clusterId: "research",
        name: "asked",
        imageSlug: "jam",
        cores: 2,
        memoryMb: 2048,
        diskGb: 30,
        sshPublicKey: KEY,
        justification: "thesis",
      });
      await infra.reviewVm(admin, vm.id, { approve: false, grantGpu: false, note: "no" });
      await vi.waitFor(() => expect(calls.some((c) => c.kind === "vm.rejected")).toBe(true));
      expect(calls.every((c) => c.url === "https://bot.example.org/hooks/portal")).toBe(true);
      expect(calls.every((c) => c.auth === "Bearer s3cret-token")).toBe(true);
      expect((await m.listNotifications(p.who("alice"))).unread).toBe(1);

      await st.updateSettings(admin, {
        ...values,
        notifyUrl: "https://bot.example.org/hooks/portal",
        notifyToken: "",
      });
      expect((await st.getSettings()).hasNotifyToken).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
