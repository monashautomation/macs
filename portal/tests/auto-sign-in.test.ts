import { describe, expect, it } from "vitest";
import { shouldAutoSignIn } from "@/lib/auto-sign-in";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("shouldAutoSignIn", () => {
  it("signs in straight away when arriving signed out of the app", () => {
    expect(shouldAutoSignIn("", 1_000, memory())).toBe(true);
  });
  it("doesn't after signing out or a failed sign-in", () => {
    expect(shouldAutoSignIn("?signedout", 1_000, memory())).toBe(false);
    expect(shouldAutoSignIn("?error=signin", 1_000, memory())).toBe(false);
  });
  it("tries at most once every two minutes, so it can't loop", () => {
    const s = memory();
    expect(shouldAutoSignIn("", 1_000, s)).toBe(true);
    expect(shouldAutoSignIn("", 60_000, s)).toBe(false);
    expect(shouldAutoSignIn("", 1_000 + 2 * 60_000, s)).toBe(true);
  });
  it("still signs in when storage is blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => undefined,
    };
    expect(shouldAutoSignIn("", 1_000, blocked)).toBe(true);
  });
});
