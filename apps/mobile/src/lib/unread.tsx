import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { onPushReceived, setAppBadge } from "./push";

interface Unread { count: number; refresh(): Promise<void>; markAllRead(): Promise<void> }

const UnreadContext = createContext<Unread | null>(null);
const POLL_MS = 30_000;

/** Unread notification count for the tab badge. Polls while the app is open, and checks at once when a push arrives. */
export function UnreadProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ data: { count: number } }>("GET", "/notifications/unread-count");
      setCount(r.data.count);
      setAppBadge(r.data.count);
    } catch {
      // keep the last known count
    }
  }, []);

  const markAllRead = useCallback(async () => {
    setCount(0);
    setAppBadge(0);
    await api("POST", "/notifications/read", {}).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    const stopPush = onPushReceived(refresh);
    return () => { clearInterval(timer); sub.remove(); stopPush(); };
  }, [refresh]);

  const value = useMemo(() => ({ count, refresh, markAllRead }), [count, refresh, markAllRead]);
  return <UnreadContext.Provider value={value}>{children}</UnreadContext.Provider>;
}

export function useUnread(): Unread {
  const ctx = useContext(UnreadContext);
  if (!ctx) throw new Error("useUnread must be used inside UnreadProvider");
  return ctx;
}
