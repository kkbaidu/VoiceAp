import { useState, type ReactElement } from "react";
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from "react-native";
import type { useFeed } from "../lib/useFeed";
import { bookmarkOptimistically, likeOptimistically } from "../lib/useFeed";
import { useTheme } from "../lib/theme";
import { PostRow } from "./PostRow";
import { PostMenu } from "./PostMenu";
import { RevoiceSheet } from "./RevoiceSheet";
import type { Post } from "../lib/types";
import { Button } from "./ui";

export function FeedList({ feed, empty, header }: { feed: ReturnType<typeof useFeed>; empty: string; header?: ReactElement | null }) {
  const t = useTheme();
  const [menuFor, setMenuFor] = useState<Post | null>(null);
  const [revoiceFor, setRevoiceFor] = useState<Post | null>(null);
  return (
    <>
    <PostMenu
      post={menuFor}
      onClose={() => setMenuFor(null)}
      update={feed.update}
      onHideAuthor={(authorId) => feed.setPosts((ps) => ps.filter((p) => p.author.id !== authorId && p.revoiceOf?.author.id !== authorId))}
      onDeleted={(postId) => feed.setPosts((ps) => ps.filter((p) => p.id !== postId && p.revoiceOf?.id !== postId))}
    />
    <RevoiceSheet post={revoiceFor} onClose={() => setRevoiceFor(null)} update={feed.update} />
    <FlatList
      data={feed.posts}
      keyExtractor={(p) => p.id}
      renderItem={({ item }) => (
        <PostRow
          post={item}
          onLike={(p) => likeOptimistically(p, feed.update)}
          onRevoice={setRevoiceFor}
          onBookmark={(p) => bookmarkOptimistically(p, feed.update)}
          onMore={setMenuFor}
        />
      )}
      ListHeaderComponent={header ?? undefined}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onEndReached={feed.loadMore}
      onEndReachedThreshold={0.5}
      refreshControl={<RefreshControl refreshing={feed.state === "refreshing"} onRefresh={feed.refresh} tintColor={t.primary} />}
      ListEmptyComponent={
        feed.state === "loading" ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
        ) : feed.error ? (
          <View style={{ padding: 24, gap: 12 }}>
            <Text style={{ color: t.muted, fontSize: 15, textAlign: "center" }}>{feed.error}</Text>
            <Button title="Try again" variant="outline" onPress={feed.reload} />
          </View>
        ) : (
          <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 32, lineHeight: 22 }}>{empty}</Text>
        )
      }
      ListFooterComponent={feed.state === "more" ? <ActivityIndicator style={{ margin: 16 }} color={t.primary} /> : undefined}
      contentContainerStyle={{ paddingBottom: 120 }}
    />
    </>
  );
}
