import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Page, Post } from "./types";

let postedAt = 0;
/** Compose calls this, so feeds know there's a new voice of yours to show. */
export const markPosted = () => { postedAt = Date.now(); };
export const lastPostedAt = () => postedAt;

/** Loads a cursor-paged list of posts, with pull-to-refresh, load-more and optimistic likes. */
export function useFeed(path: string | null) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "refreshing" | "more">("loading");
  const [error, setError] = useState<string | null>(null);
  /** Extra fields the endpoint returned next to `data` (e.g. `hashtag` on hashtag feeds). */
  const [meta, setMeta] = useState<Record<string, unknown>>({});
  const loadingMore = useRef(false);
  /** Counts loads, so a slow answer for an earlier tab or refresh is ignored. */
  const turn = useRef(0);

  const load = useCallback(async (mode: "loading" | "refreshing") => {
    if (!path) return;
    const mine = ++turn.current;
    if (mode === "loading") { setPosts([]); setCursor(null); }
    setState(mode);
    setError(null);
    try {
      const { data, nextCursor, ...rest } = await api<Page<Post> & Record<string, unknown>>("GET", path);
      if (mine !== turn.current) return;
      setPosts(data);
      setCursor(nextCursor);
      setMeta(rest);
    } catch (e) {
      if (mine === turn.current) setError(e instanceof ApiError ? e.message : "Couldn't load voices.");
    } finally {
      if (mine === turn.current) setState("ready");
    }
  }, [path]);

  useEffect(() => { load("loading"); }, [load]);

  const loadMore = useCallback(async () => {
    if (!path || !cursor || loadingMore.current) return;
    loadingMore.current = true;
    const mine = turn.current;
    setState("more");
    try {
      const sep = path.includes("?") ? "&" : "?";
      const res = await api<Page<Post>>("GET", `${path}${sep}cursor=${cursor}`);
      if (mine !== turn.current) return;
      setPosts((p) => [...p, ...res.data.filter((n) => !p.some((o) => o.id === n.id))]);
      setCursor(res.nextCursor);
    } catch {
      // keep what we have; the user can scroll again to retry
    } finally {
      loadingMore.current = false;
      if (mine === turn.current) setState("ready");
    }
  }, [path, cursor]);

  const update = useCallback<Update>((id, fn) => setPosts((list) => list.map((p) => applyUpdate(p, id, fn))), []);

  return { posts, setPosts, state, error, meta, refresh: () => load("refreshing"), reload: () => load("loading"), loadMore, update };
}

/** Change one voice in place: `fn` gets the current version, so quick taps don't undo each other. */
export type Update = (id: string, fn: (p: Post) => Post) => void;

/** Apply an update to a list item: the voice itself, the original inside a revoice, or a quoted voice. */
export function applyUpdate(p: Post, id: string, fn: (p: Post) => Post): Post {
  if (p.id === id) return fn(p);
  if (p.revoiceOf?.id === id) return { ...p, revoiceOf: fn(p.revoiceOf) };
  if (p.revoiceOf?.quoted?.id === id) return { ...p, revoiceOf: { ...p.revoiceOf, quoted: fn(p.revoiceOf.quoted) } };
  if (p.quoted?.id === id) return { ...p, quoted: fn(p.quoted) };
  return p;
}

/** Like or unlike, updating the screen first and undoing it if the request fails. */
export async function likeOptimistically(post: Post, update: Update) {
  const on = !post.likedByViewer;
  update(post.id, (p) => ({ ...p, likedByViewer: on, likeCount: p.likeCount + (on ? 1 : -1) }));
  try {
    const res = await api<{ data: { likeCount: number } }>(on ? "POST" : "DELETE", `/posts/${post.id}/like`);
    update(post.id, (p) => ({ ...p, likeCount: res.data.likeCount }));
  } catch {
    update(post.id, (p) => ({ ...p, likedByViewer: !on, likeCount: p.likeCount + (on ? -1 : 1) }));
  }
}

/** Revoice or undo, the same way. */
export async function revoiceOptimistically(post: Post, update: Update) {
  const on = !post.revoicedByViewer;
  update(post.id, (p) => ({ ...p, revoicedByViewer: on, revoiceCount: p.revoiceCount + (on ? 1 : -1) }));
  try {
    const res = await api<{ data: { revoiceCount: number } }>(on ? "POST" : "DELETE", `/posts/${post.id}/revoice`);
    update(post.id, (p) => ({ ...p, revoiceCount: res.data.revoiceCount }));
  } catch {
    update(post.id, (p) => ({ ...p, revoicedByViewer: !on, revoiceCount: p.revoiceCount + (on ? -1 : 1) }));
  }
}

/** Bookmark or remove. Private, so there's no count. */
export async function bookmarkOptimistically(post: Post, update: Update) {
  const on = !post.bookmarkedByViewer;
  update(post.id, (p) => ({ ...p, bookmarkedByViewer: on }));
  try {
    await api(on ? "POST" : "DELETE", `/posts/${post.id}/bookmark`);
  } catch {
    update(post.id, (p) => ({ ...p, bookmarkedByViewer: !on }));
  }
}
