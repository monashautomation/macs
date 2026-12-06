"use client";

import { PageHeader } from "@monashautomation/ui/page-header";
import { SectionCard } from "@monashautomation/ui/section-card";
import { StatusBadge } from "@monashautomation/ui/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@monashautomation/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@monashautomation/ui/tabs";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { type AuditRow, api, type Job, type Person } from "@/lib/client";
import { BarList } from "../charts";
import { fmtDateTime, fmtGB, JobRow, Muted, Note } from "../common";
import { HelpTip } from "../help";

export function InfraPeople() {
  const q = useQuery({ queryKey: ["people"], queryFn: () => api<Person[]>("/admin/people") });
  const top = (q.data ?? [])
    .filter((p) => p.cores > 0)
    .sort((a, b) => b.cores - a.cores)
    .slice(0, 8)
    .map((p) => ({ label: p.name, value: p.cores, detail: `${p.vms} VM${p.vms === 1 ? "" : "s"}` }));
  return (
    <>
      <PageHeader
        title="People"
        description={
          <>
            Everyone who has signed in. Access comes from their Authentik groups, refreshed at each sign-in.{" "}
            <HelpTip topic="people" label="this list" />
          </>
        }
      />
      {top.length ? (
        <div className="mb-5">
          <SectionCard title="vCPUs allocated per person">
            <BarList rows={top} unit="vCPU" />
          </SectionCard>
        </div>
      ) : null}
      <SectionCard>
        {q.data?.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Groups</TableHead>
                <TableHead>VMs</TableHead>
                <TableHead>Allocated</TableHead>
                <TableHead>Last sign-in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <span className="font-semibold">{p.name}</span>{" "}
                    {p.isAdmin ? <StatusBadge tone="info">infrastructure</StatusBadge> : null}
                    <span className="block text-xs text-muted-foreground">{p.email}</span>
                  </TableCell>
                  <TableCell className="max-w-md min-w-48 text-xs whitespace-normal text-muted-foreground">
                    {p.groups.join(", ") || "—"}
                  </TableCell>
                  <TableCell className="tabular-nums">{p.vms}</TableCell>
                  <TableCell className="text-muted-foreground tabular-nums">
                    {p.vms ? `${p.cores} vCPU · ${fmtGB(p.memoryMb)}` : "—"}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {p.lastSignInAt ? fmtDateTime(p.lastSignInAt) : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <Muted>Nobody yet.</Muted>
        )}
      </SectionCard>
    </>
  );
}

function Operations() {
  const q = useQuery({
    queryKey: ["jobs", "all"],
    queryFn: () => api<Job[]>("/jobs?scope=all&limit=100"),
    refetchInterval: 5000,
  });
  if (q.isError) return <Note tone="danger">Could not load the operations.</Note>;
  return q.data?.length ? (
    <ul>
      {q.data.map((j) => (
        <JobRow key={`${j.id}-${j.status}`} job={j} />
      ))}
    </ul>
  ) : (
    <Muted>{q.isLoading ? "Loading…" : "No operations yet."}</Muted>
  );
}

function Changes() {
  const q = useQuery({
    queryKey: ["audit"],
    queryFn: () => api<AuditRow[]>("/admin/audit"),
    refetchInterval: 15_000,
  });
  if (q.isError) return <Note tone="danger">Could not load the audit log.</Note>;
  return q.data?.length ? (
    <Table>
      <TableBody>
        {q.data.map((a) => (
          <TableRow key={a.id}>
            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
              {fmtDateTime(a.at)}
            </TableCell>
            <TableCell>{a.user?.name ?? "system"}</TableCell>
            <TableCell className="font-semibold">{a.action}</TableCell>
            <TableCell className="text-muted-foreground">{a.target}</TableCell>
            <TableCell className="max-w-md min-w-48 text-xs whitespace-normal text-muted-foreground">
              {a.detail}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : (
    <Muted>{q.isLoading ? "Loading…" : "Nothing recorded yet."}</Muted>
  );
}

/** One log, two views: what the portal ran on the clusters, and who asked for what. */
export function InfraActivity() {
  const params = useSearchParams();
  const router = useRouter();
  const show = params.get("show") === "changes" ? "changes" : "operations";
  return (
    <>
      <PageHeader
        title="Activity"
        description={
          show === "changes" ? (
            <>
              Who did what, newest first. <HelpTip topic="auditLog" label="the audit log" />
            </>
          ) : (
            <>
              Operations the portal has run on the clusters, newest first.{" "}
              <HelpTip topic="activityLog" label="operations" />
            </>
          )
        }
        actions={
          <Tabs
            value={show}
            onValueChange={(v) =>
              router.replace(v === "changes" ? "/infra/activity?show=changes" : "/infra/activity")
            }
          >
            <TabsList>
              <TabsTrigger value="operations">Operations</TabsTrigger>
              <TabsTrigger value="changes">Changes (audit log)</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      <SectionCard>{show === "changes" ? <Changes /> : <Operations />}</SectionCard>
    </>
  );
}
