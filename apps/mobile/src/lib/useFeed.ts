import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Page, Post } from "./types";

/** Loads a cursor-paged list of posts, with pull-to-refresh, load-more and optimistic likes. */
export function useFeed(path: string | null) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "refreshing" | "more">("loading");
  const [error, setError] = useState<string | null>(null);
  /** Extra fields the endpoint returned next to `data` (e.g. `hashtag` on hashtag feeds). */
  const [meta, setMeta] = useState<Record<string, unknown>>({});
  const loadingMore = useRef(false);

  const load = useCallback(async (mode: "loading" | "refreshing") => {
    if (!path) return;
    setState(mode);
    setError(null);
    try {
      const { data, nextCursor, ...rest } = await api<Page<Post> & Record<string, unknown>>("GET", path);
      setPosts(data);
      setCursor(nextCursor);
      setMeta(rest);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load voices.");
    } finally {
      setState("ready");
    }
  }, [path]);

  useEffect(() => { load("loading"); }, [load]);

  const loadMore = useCallback(async () => {
    if (!path || !cursor || loadingMore.current) return;
    loadingMore.current = true;
    setState("more");
    try {
      const sep = path.includes("?") ? "&" : "?";
      const res = await api<Page<Post>>("GET", `${path}${sep}cursor=${cursor}`);
      setPosts((p) => [...p, ...res.data.filter((n) => !p.some((o) => o.id === n.id))]);
      setCursor(res.nextCursor);
    } catch {
      // keep what we have; the user can scroll again to retry
    } finally {
      loadingMore.current = false;
      setState("ready");
    }
  }, [path, cursor]);

  const replace = useCallback((post: Post) => setPosts((list) => list.map((p) => (p.id === post.id ? post : p))), []);

  return { posts, setPosts, state, error, meta, refresh: () => load("refreshing"), reload: () => load("loading"), loadMore, replace };
}

/** Like or unlike, updating the screen first and undoing it if the request fails. */
export async function likeOptimistically(post: Post, replace: (p: Post) => void) {
  const next = { ...post, likedByViewer: !post.likedByViewer, likeCount: post.likeCount + (post.likedByViewer ? -1 : 1) };
  replace(next);
  try {
    const res = await api<{ data: { likeCount: number } }>(next.likedByViewer ? "POST" : "DELETE", `/posts/${post.id}/like`);
    replace({ ...next, likeCount: res.data.likeCount });
  } catch {
    replace(post);
  }
}
