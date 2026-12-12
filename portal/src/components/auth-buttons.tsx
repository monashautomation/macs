"use client";

import { Button } from "@monashautomation/ui/button";
import { SignInCard } from "@monashautomation/ui/sign-in-card";
import { LogOut } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { shouldAutoSignIn } from "@/lib/auto-sign-in";

function signIn(callbackPath: string) {
  return authClient.signIn.social({
    provider: "authentik",
    callbackURL: callbackPath,
    // A failed sign-in comes back with ?error, so we show the button instead of looping.
    errorCallbackURL: "/?error=signin",
  });
}

/** The fallback button: starts Authentik sign-in when clicked. */
export function SignInButton({ callbackPath = "/", org = "" }: { callbackPath?: string; org?: string }) {
  return <Button onClick={() => signIn(callbackPath)}>{org ? `Sign in with ${org}` : "Sign in"}</Button>;
}

/**
 * The signed-out card. Anyone already signed in to Monash Automation (Authentik), for example
 * arriving from the dashboard, goes straight through: the card says "Signing you in…" (never a
 * login prompt) while it redirects. Not after signing out, a failed sign-in, or a recent attempt
 * (see shouldAutoSignIn): then the sign-in prompt shows.
 */
export function SignIn({
  appName,
  description,
  org = "",
  callbackPath = "/",
}: {
  appName: string;
  description?: ReactNode;
  org?: string;
  callbackPath?: string;
}) {
  const [signingIn, setSigningIn] = useState(true);
  useEffect(() => {
    if (!shouldAutoSignIn(window.location.search)) {
      setSigningIn(false);
      return;
    }
    void signIn(callbackPath);
  }, [callbackPath]);

  return (
    <SignInCard
      appName={appName}
      description={description}
      signingIn={signingIn}
      action={<SignInButton callbackPath={callbackPath} org={org} />}
    />
  );
}

export function SignOutButton() {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="px-2 sm:px-3"
      aria-label="Sign out"
      // Lands on ?signedout so the sign-in page doesn't sign straight back in.
      onClick={() =>
        authClient.signOut({ fetchOptions: { onSuccess: () => window.location.assign("/?signedout") } })
      }
    >
      <LogOut className="sm:hidden" aria-hidden />
      <span className="hidden sm:inline">Sign out</span>
    </Button>
  );
}
