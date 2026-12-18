import type { ReactNode } from "react";
import { Redirect } from "expo-router";
import { nextStep, useAuth } from "../lib/auth";
import { Loading } from "./ui";
import { Unreachable } from "./Unreachable";

/**
 * Screens for verified UG members only. Anyone else is sent to the step they still need:
 * the welcome screen, email verification, or the rules.
 */
export function MembersOnly({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "unreachable") return <Unreachable />;
  const step = nextStep(auth);
  if (step !== "/home") return <Redirect href={step} />;
  return children;
}

/** Screens for signed-in users who may not have verified yet. */
export function SignedInOnly({ children }: { children: ReactNode }) {
  const auth = useAuth();
  if (auth.status === "loading") return <Loading />;
  if (auth.status === "unreachable") return <Unreachable />;
  if (auth.status !== "signedIn") return <Redirect href="/" />;
  return children;
}
