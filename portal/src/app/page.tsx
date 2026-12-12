import { Alert, AlertDescription, AlertTitle } from "@monashautomation/ui/alert";
import { AppShell } from "@monashautomation/ui/app-shell";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { headers } from "next/headers";
import { SignIn, SignOutButton } from "@/components/auth-buttons";
import { Frame } from "@/components/macs/frame";
import { MyVms } from "@/components/macs/my-vms";
import { env, libraryUrl } from "@/env";
import { getPrincipal } from "@/lib/authz";
import { frameProps } from "@/lib/frame-props";
import { siteSettings } from "@/server/services/settings";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const e = env();
  const { orgName } = await siteSettings();
  const principal = await getPrincipal(await headers());
  const { denied } = await searchParams;

  if (!principal || principal.kind !== "user") {
    return (
      <AppShell appName={e.APP_NAME} libraryUrl={libraryUrl()}>
        <SignIn
          appName={e.APP_NAME}
          description={`Sign in with your ${orgName ? `${orgName} ` : ""}account to deploy and manage your VMs and GPU time.`}
          org={orgName}
        />
      </AppShell>
    );
  }
  if (!principal.roles.has("member")) {
    return (
      <AppShell appName={e.APP_NAME} libraryUrl={libraryUrl()} user={<SignOutButton />}>
        <EmptyState
          title="No access yet"
          description="Your account doesn't have access to this app. Ask the infrastructure team if you think it should."
        />
      </AppShell>
    );
  }
  return (
    <Frame {...frameProps(principal)}>
      {denied ? (
        <Alert className="mb-6">
          <AlertTitle>Not allowed</AlertTitle>
          <AlertDescription>You don't have permission for that page.</AlertDescription>
        </Alert>
      ) : null}
      <MyVms />
    </Frame>
  );
}
