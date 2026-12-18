import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, tokens } from "./api";
import { clearPush } from "./push";
import type { Me, Membership } from "./types";

type Status = "loading" | "signedOut" | "signedIn";

interface AuthState {
  status: Status;
  me: Me | null;
  memberships: Membership[];
  /** The UG membership, if the user has an active one. */
  ug: Membership | null;
  signUp(input: { email: string; password: string; handle: string; displayName: string }): Promise<void>;
  signIn(input: { email: string; password: string; restore?: boolean }): Promise<void>;
  signOut(): Promise<void>;
  /** Re-read the profile and memberships (e.g. after verifying). */
  reload(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [me, setMe] = useState<Me | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);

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
    setStatus("signedOut");
  }, []);

  useEffect(() => {
    tokens.onSignedOut(reset);
    tokens
      .load()
      .then((has) => (has ? reload() : reset()))
      .catch(reset);
  }, [reload, reset]);

  const value = useMemo<AuthState>(() => {
    const ug = memberships.find((m) => m.slug === "ug" && m.status === "active") ?? null;
    return {
      status,
      me,
      memberships,
      ug,
      reload,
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
  }, [status, me, memberships, reload, reset]);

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

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(iso);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
