"use client";

import { Badge } from "@monashautomation/ui/badge";
import { Button } from "@monashautomation/ui/button";
import { Input } from "@monashautomation/ui/input";
import { PageHeader } from "@monashautomation/ui/page-header";
import { SectionCard } from "@monashautomation/ui/section-card";
import { useEffect, useState } from "react";
import { type AdminSettings, api, useAct, useAdminSettings } from "@/lib/client";
import { Field, Note } from "../common";
import { HelpTip } from "../help";

const words = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * Settings that used to live in deployment files: who may use and administer
 * the portal, the organisation's name, and where notifications go.
 */
export function InfraSettings() {
  const q = useAdminSettings();
  const [d, setD] = useState<{
    orgName: string;
    memberGroups: string;
    adminGroups: string;
    notifyUrl: string;
    notifyToken: string;
  } | null>(null);
  const [tested, setTested] = useState<{ ok: boolean; status: number; error?: string } | null>(null);
  // Fill the form once; later refetches must not undo typing.
  useEffect(() => {
    if (q.data && !d) {
      setD({
        orgName: q.data.orgName,
        memberGroups: q.data.memberGroups.join(", "),
        adminGroups: q.data.adminGroups.join(", "),
        notifyUrl: q.data.notifyUrl,
        notifyToken: "",
      });
    }
  }, [q.data, d]);
  const save = useAct(
    (extra: { notifyToken?: string } = {}) =>
      api<AdminSettings>("/admin/settings", {
        method: "PUT",
        body: {
          orgName: d?.orgName ?? "",
          memberGroups: words(d?.memberGroups ?? ""),
          adminGroups: words(d?.adminGroups ?? ""),
          notifyUrl: d?.notifyUrl.trim() ?? "",
          ...(d?.notifyToken ? { notifyToken: d.notifyToken } : {}),
          ...extra,
        },
      }).then(() => setD((cur) => (cur ? { ...cur, notifyToken: "" } : cur))),
    { quiet: true, success: (extra) => (extra?.notifyToken === "" ? "Token removed" : "Settings saved") },
  );
  const test = useAct(
    () =>
      api<{ ok: boolean; status: number; error?: string }>("/admin/settings/test-webhook", {
        method: "POST",
        body: {},
      }).then(setTested),
    { quiet: true },
  );
  if (!d || !q.data) return null;
  const set = (patch: Partial<typeof d>) => setD({ ...d, ...patch });
  const s = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Settings"
        description="How this portal is set up for your organisation. Changes apply within a few seconds of saving."
        actions={
          <Button disabled={save.isPending} onClick={() => save.mutate({})}>
            {save.isPending ? "Saving…" : "Save changes"}
          </Button>
        }
      />
      {save.error ? <Note tone="danger">{save.error.message}</Note> : null}
      {!s.saved ? (
        <Note>
          These values come from the deployment's defaults. Saving here takes over from them for good.
        </Note>
      ) : null}

      <SectionCard title="Organisation">
        <div className="max-w-md">
          <Field
            label="Organisation name"
            htmlFor="s-org"
            hint='Shown on the sign-in page: "Sign in with …". Leave empty for a plain "Sign in".'
          >
            <Input
              id="s-org"
              value={d.orgName}
              onChange={(e) => set({ orgName: e.target.value })}
              maxLength={80}
            />
          </Field>
        </div>
      </SectionCard>

      <SectionCard
        title={
          <>
            Who can use it <HelpTip topic="settingsAccess" label="access settings" />
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Groups that may use the portal"
            htmlFor="s-members"
            hint="Group names from your identity provider, separated by commas. Empty = everyone who can sign in. Each cluster can narrow this further."
          >
            <Input
              id="s-members"
              value={d.memberGroups}
              onChange={(e) => set({ memberGroups: e.target.value })}
              placeholder="staff, students"
            />
          </Field>
          <Field
            label="Extra administrator groups"
            htmlFor="s-admins"
            hint="Members of these groups get the Infrastructure workspace too."
          >
            <Input
              id="s-admins"
              value={d.adminGroups}
              onChange={(e) => set({ adminGroups: e.target.value })}
            />
          </Field>
        </div>
        <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          Always administrators (set in the deployment, so nobody can be locked out):
          {s.fixedAdminGroups.length ? (
            s.fixedAdminGroups.map((g) => (
              <Badge key={g} variant="secondary">
                {g}
              </Badge>
            ))
          ) : (
            <span className="text-destructive">none set</span>
          )}
        </p>
      </SectionCard>

      <SectionCard
        title={
          <>
            Notifications <HelpTip topic="settingsNotify" label="notification settings" />
          </>
        }
        actions={
          <Button variant="outline" disabled={test.isPending || !s.notifyUrl} onClick={() => test.mutate()}>
            {test.isPending ? "Sending…" : "Send a test"}
          </Button>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Webhook address"
            htmlFor="s-url"
            hint="Each notification is also sent here as JSON, for a chat bot to pass on. Empty = in the app only."
          >
            <Input
              id="s-url"
              value={d.notifyUrl}
              onChange={(e) => set({ notifyUrl: e.target.value })}
              placeholder="https://bot.example.org/hooks/portal"
            />
          </Field>
          <Field
            label={s.hasNotifyToken ? "New token" : "Token"}
            htmlFor="s-token"
            hint={
              s.hasNotifyToken
                ? "One is saved. Leave empty to keep it. It is stored encrypted and never shown again."
                : "Sent as a Bearer token with each notification. Stored encrypted and never shown again."
            }
          >
            <Input
              id="s-token"
              type="password"
              autoComplete="new-password"
              value={d.notifyToken}
              onChange={(e) => set({ notifyToken: e.target.value })}
            />
          </Field>
        </div>
        {s.hasNotifyToken ? (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            disabled={save.isPending}
            onClick={() => save.mutate({ notifyToken: "" })}
          >
            Remove the saved token
          </Button>
        ) : null}
        {tested ? (
          <div className="mt-3">
            {tested.ok ? (
              <Note tone="success">The webhook accepted the test (HTTP {tested.status}).</Note>
            ) : (
              <Note tone="danger">
                The webhook did not accept it: {tested.error ?? `HTTP ${tested.status}`}. Tests use the saved
                address and token, so save first if you have just changed them.
              </Note>
            )}
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
