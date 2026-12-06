"use client";

import { Button } from "@monashautomation/ui/button";
import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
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

/**
 * Signs in by itself: anyone already signed in to Monash Automation (Authentik), for example
 * arriving from the dashboard, goes straight through without a second click. Not after signing
 * out, a failed sign-in, or a recent attempt (see shouldAutoSignIn). The button is the fallback.
 */
export function SignInButton({ callbackPath = "/", org = "" }: { callbackPath?: string; org?: string }) {
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!shouldAutoSignIn(window.location.search)) return;
    setAuto(true);
    void signIn(callbackPath);
  }, [callbackPath]);

  return (
    <div className="flex flex-col items-center gap-3">
      {auto ? (
        <p role="status" className="text-sm text-muted-foreground">
          Signing you in…
        </p>
      ) : null}
      <Button onClick={() => signIn(callbackPath)}>{org ? `Sign in with ${org}` : "Sign in"}</Button>
    </div>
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
