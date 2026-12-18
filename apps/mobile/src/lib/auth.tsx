import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ApiError, api, tokens } from "./api";
import { clearPush } from "./push";
import type { Me, Membership } from "./types";

type Status = "loading" | "signedOut" | "signedIn" | "unreachable";

interface AuthState {
  status: Status;
  me: Me | null;
  memberships: Membership[];
  /** The UG membership, if the user has an active one. */
  ug: Membership | null;
  /** Whether this phone has passed the moderator code, as far as the app knows. The API has the last word. */
  moderatorConfirmed: boolean;
  setModeratorConfirmed(): void;
  signUp(input: { email: string; password: string; handle: string; displayName: string }): Promise<void>;
  signIn(input: { email: string; password: string; restore?: boolean }): Promise<void>;
  /** Try the saved session again after `unreachable`. */
  restore(): Promise<void>;
  signOut(): Promise<void>;
  /** Re-read the profile and memberships (e.g. after verifying). */
  reload(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [moderatorConfirmed, setConfirmed] = useState(false);
  const setModeratorConfirmed = useCallback(() => setConfirmed(true), []);

  const reload = useCallback(async () => {
    const [meRes, mRes] = await Promise.all([
      api<{ data: Me }>("GET", "/me"),
      api<{ data: Membership[] }>("GET", "/me/memberships"),
    ]);
    setMe(meRes.data);
    setMemberships(mRes.data);
    setStatus("signedIn");
  }, []);

  const reset = useCallback(() => {
    clearPush();
    setMe(null);
    setMemberships([]);
    setConfirmed(false); // it belongs to the sign-in that just ended
    setStatus("signedOut");
  }, []);

  /** Pick up the saved session. Only the API can end it: with no connection they stay signed in and can try again. */
  const restore = useCallback(async () => {
    setStatus("loading");
    if (!(await tokens.load().catch(() => false))) return reset();
    try {
      await reload();
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) reset();
      else setStatus("unreachable");
    }
  }, [reload, reset]);

  useEffect(() => {
    tokens.onSignedOut(reset);
    restore();
  }, [restore, reset]);

  const value = useMemo<AuthState>(() => {
    const ug = memberships.find((m) => m.slug === "ug" && m.status === "active") ?? null;
    return {
      status,
      me,
      memberships,
      ug,
      moderatorConfirmed,
      setModeratorConfirmed,
      reload,
      restore,
      async signUp(input) {
        const { data } = await api<{ data: { accessToken: string; refreshToken: string } }>("POST", "/auth/signup", input);
        await tokens.save(data.accessToken, data.refreshToken);
        await reload();
      },
      async signIn(input) {
        const { data } = await api<{ data: { accessToken: string; refreshToken: string } }>("POST", "/auth/login", input);
        await tokens.save(data.accessToken, data.refreshToken);
        await reload();
      },
      async signOut() {
        await api("POST", "/auth/logout").catch(() => {});
        await tokens.clear();
        reset();
      },
    };
  }, [status, me, memberships, moderatorConfirmed, setModeratorConfirmed, reload, restore, reset]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** Where a signed-in user should be, based on how far through joining they are. */
export function nextStep(state: Pick<AuthState, "status" | "ug">): "/" | "/join/email" | "/join/rules" | "/home" {
  if (state.status !== "signedIn") return "/";
  if (!state.ug) return "/join/email";
  if (!state.ug.rulesAccepted) return "/join/rules";
  return "/home";
}

export { timeAgo } from "@voiceap/shared/moderation";
