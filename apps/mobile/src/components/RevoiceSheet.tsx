import { router } from "expo-router";
import type { Post } from "../lib/types";
import { revoiceOptimistically, type Update } from "../lib/useFeed";
import { Sheet } from "./Sheet";

/** Tapping revoice asks: revoice as it is (or undo), or quote it with your own words. */
export function RevoiceSheet({ post, onClose, update }: { post: Post | null; onClose: () => void; update: Update }) {
  if (!post) return <Sheet visible={false} onClose={onClose} options={[]} />;
  return (
    <Sheet
      visible
      onClose={onClose}
      options={[
        post.revoicedByViewer
          ? { label: "Undo revoice", icon: "revoice", onPress: () => revoiceOptimistically(post, update) }
          : { label: "Revoice", icon: "revoice", onPress: () => revoiceOptimistically(post, update) },
        { label: "Quote", icon: "quote", onPress: () => router.push({ pathname: "/compose", params: { quoteOf: post.id } }) },
      ]}
    />
  );
}
