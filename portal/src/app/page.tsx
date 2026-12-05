import { Alert, AlertDescription, AlertTitle } from "@monashautomation/ui/alert";
import { AppShell } from "@monashautomation/ui/app-shell";
import { EmptyState } from "@monashautomation/ui/empty-state";
import { SignInCard } from "@monashautomation/ui/sign-in-card";
import { headers } from "next/headers";
import { SignInButton, SignOutButton } from "@/components/auth-buttons";
import { Frame } from "@/components/macs/frame";
import { MyVms } from "@/components/macs/my-vms";
import { env, libraryUrl } from "@/env";
import { getPrincipal } from "@/lib/authz";
import { frameProps } from "@/lib/frame-props";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const e = env();
  const principal = await getPrincipal(await headers());
  const { denied } = await searchParams;

  if (!principal || principal.kind !== "user") {
    return (
      <AppShell appName={e.APP_NAME} libraryUrl={libraryUrl()}>
        <SignInCard
          appName={e.APP_NAME}
          description={`Sign in with your ${e.ORG_NAME ? `${e.ORG_NAME} ` : ""}account to deploy and manage your VMs and GPU time.`}
          action={<SignInButton org={e.ORG_NAME} />}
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
