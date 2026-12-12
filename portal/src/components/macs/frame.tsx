"use client";

import { AppShell } from "@monashautomation/ui/app-shell";
import { Badge } from "@monashautomation/ui/badge";
import { SectionNav } from "@monashautomation/ui/section-nav";
import { Cpu, Disc3, Globe, Server, Wrench } from "lucide-react";
import { usePathname } from "next/navigation";
import { type ReactNode, useSyncExternalStore } from "react";
import { SignOutButton } from "@/components/auth-buttons";
import { pendingCount, useApprovals } from "@/lib/client";
import { NotificationBell } from "./notifications";

export interface FrameProps {
  appName: string;
  libraryUrl: string;
  userName: string;
  isAdmin: boolean;
  hasGpus: boolean;
  hasServices: boolean;
  children: ReactNode;
}

const INFRA: [string, string][] = [
  ["/infra", "Overview"],
  ["/infra/approvals", "Approvals"],
  ["/infra/clusters", "Clusters"],
  ["/infra/machines", "Machines"],
  ["/infra/library", "Library"],
  ["/infra/people", "People"],
  ["/infra/settings", "Settings"],
];

const WIDE = "(min-width: 768px)";
/** True where the header nav shows (the phone bottom bar has room for short labels only). */
const useWide = () =>
  useSyncExternalStore(
    (changed) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );

/**
 * The MA AppShell for every signed-in page. Members get their workspace nav;
 * the infrastructure team also gets an "Infrastructure" entry, and inside it a
 * second row of sections.
 */
export function Frame({
  appName,
  libraryUrl,
  userName,
  isAdmin,
  hasGpus,
  hasServices,
  children,
}: FrameProps) {
  const path = usePathname();
  const wide = useWide();
  const inInfra = path === "/infra" || path.startsWith("/infra/");
  const approvals = useApprovals(isAdmin);
  const waiting = pendingCount(approvals.data);
  const at = (href: string) =>
    href === "/"
      ? path === "/" || path.startsWith("/vms")
      : path.startsWith(href) || (href === "/images" && path === "/new");
  const nav = [
    {
      label: "My VMs",
      href: "/",
      icon: <Server className="size-4" aria-hidden />,
      active: !inInfra && at("/"),
    },
    {
      label: "Library",
      href: "/images",
      icon: <Disc3 className="size-4" aria-hidden />,
      active: at("/images"),
    },
    ...(hasGpus
      ? [{ label: "GPUs", href: "/gpus", icon: <Cpu className="size-4" aria-hidden />, active: at("/gpus") }]
      : []),
    ...(hasServices
      ? [
          {
            label: "Services",
            href: "/services",
            icon: <Globe className="size-4" aria-hidden />,
            active: at("/services"),
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            label: wide ? "Infrastructure" : "Infra",
            href: "/infra",
            icon: <Wrench className="size-4" aria-hidden />,
            active: inInfra,
          },
        ]
      : []),
  ];
  return (
    <AppShell
      appName={appName}
      libraryUrl={libraryUrl}
      // The same Apps menu as every MA app (the dashboard's switcher); the link is its fallback.
      apps={
        <ma-app-switcher className="text-sm">
          <a href={libraryUrl} className="text-sm text-muted-foreground no-underline hover:text-foreground">
            All apps
          </a>
        </ma-app-switcher>
      }
      nav={nav}
      user={
        // One tight group on phones, so the app name next to the logo is not cut off.
        <span className="-ml-2 flex items-center gap-0 sm:ml-0 sm:gap-4">
          <NotificationBell />
          <span className="hidden text-sm text-muted-foreground lg:inline">{userName}</span>
          <SignOutButton />
        </span>
      }
    >
      {inInfra ? (
        <SectionNav
          label="Infrastructure"
          className="-mt-2"
          items={INFRA.map(([href, label]) => ({
            href,
            label,
            // The activity log is reached from the overview.
            active:
              href === "/infra"
                ? path === "/infra" || path.startsWith("/infra/activity")
                : path.startsWith(href),
            badge:
              href === "/infra/approvals" && waiting > 0 ? (
                <Badge variant="warning">{waiting}</Badge>
              ) : undefined,
          }))}
        />
      ) : null}
      {children}
    </AppShell>
  );
}
