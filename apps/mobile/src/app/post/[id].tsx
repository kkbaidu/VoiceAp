import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { likeOptimistically, useFeed } from "../../lib/useFeed";
import type { Post } from "../../lib/types";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { FeedList } from "../../components/FeedList";
import { PostRow } from "../../components/PostRow";
import { BackButton, Screen } from "../../components/ui";

interface ThreadRes { data: { post: Post; replies: { data: Post[]; nextCursor: string | null } } }

function Thread() {
  const t = useTheme();
  const { me } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [post, setPost] = useState<Post | null>(null);
  const [error, setError] = useState<string | null>(null);
  const replies = useFeed(null);

  const load = useCallback(async () => {
    try {
      const res = await api<ThreadRes>("GET", `/posts/${id}/thread`);
      setPost(res.data.post);
      replies.setPosts(res.data.replies.data);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load this voice.");
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function remove() {
    await api("DELETE", `/posts/${id}`).catch(() => {});
    router.back();
  }

  const header = post ? (
    <View>
      <PostRow post={post} focused onLike={(p) => likeOptimistically(p, setPost as (p: Post) => void)} />
      <View style={{ flexDirection: "row", gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/compose", params: { replyTo: post.id, replyHandle: post.author.handle } })}
          style={{ flex: 1, height: 44, borderRadius: 999, borderWidth: 1, borderColor: t.inputBorder, justifyContent: "center", paddingHorizontal: 16 }}
        >
          <Text style={{ color: t.muted, fontSize: 15 }}>Post your reply</Text>
        </Pressable>
        {me?.id === post.author.id ? (
          <Pressable accessibilityRole="button" onPress={remove} style={{ height: 44, justifyContent: "center", paddingHorizontal: 8 }}>
            <Text style={{ color: t.danger, fontSize: 15, fontWeight: font.semibold }}>Delete</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  ) : null;

  return (
    <Screen edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <BackButton />
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Voice</Text>
      </View>
      {error ? (
        <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 32 }}>{error}</Text>
      ) : (
        <FeedList feed={{ ...replies, state: post ? "ready" : "loading" }} header={header} empty={post ? "No replies yet." : ""} />
      )}
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Thread /></MembersOnly>;
}
