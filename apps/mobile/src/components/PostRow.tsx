import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { splitHashtags } from "@voiceap/shared";
import type { Post } from "../lib/types";
import { timeAgo } from "../lib/auth";
import { font, useTheme } from "../lib/theme";
import { Avatar, Badge } from "./ui";
import { Icon } from "./Icon";

interface Props {
  post: Post;
  onLike: (post: Post) => void;
  /** Bigger text and no tap-through, for the top of a thread. */
  focused?: boolean;
  /** Opens the "…" menu (report, mute, block, delete). */
  onMore?: (post: Post) => void;
}

export const PostRow = memo(function PostRow({ post, onLike, focused, onMore }: Props) {
  const t = useTheme();
  const a = post.author;
  return (
    // The row itself is not one accessibility element, so VoiceOver can reach
    // "open voice", the profile and the like button separately.
    <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: t.bg }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${a.displayName}'s profile`} onPress={() => router.push(`/profile/${a.handle}`)} style={{ alignSelf: "flex-start" }}>
        <Avatar name={a.displayName} seed={a.id} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        {onMore ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`More options for this voice by @${a.handle}`}
            hitSlop={10}
            onPress={() => onMore(post)}
            style={{ position: "absolute", right: -6, top: -4, zIndex: 1, padding: 4 }}
          >
            <Icon name="more" size={18} color={t.muted} />
          </Pressable>
        ) : null}
        <Pressable
          disabled={focused}
          accessibilityRole={focused ? undefined : "button"}
          accessibilityLabel={`${a.displayName}${a.affiliation ? `, ${a.affiliation}` : ""}, @${a.handle}, ${timeAgo(post.createdAt)} ago. ${post.body}`}
          accessibilityHint={focused ? undefined : "Opens the voice and its replies"}
          onPress={() => router.push(`/post/${post.id}`)}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingRight: onMore ? 24 : 0 }}>
            <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy, flexShrink: 1 }}>{a.displayName}</Text>
            <Badge affiliation={a.affiliation} />
            <Text numberOfLines={1} style={{ color: t.muted, fontSize: 15, flexShrink: 2 }}>@{a.handle} · {timeAgo(post.createdAt)}</Text>
          </View>
          <Text style={{ color: t.ink, fontSize: focused ? 18 : 15, lineHeight: focused ? 26 : 21, marginTop: 3 }}>
            {splitHashtags(post.body).map((part, i) =>
              part.tag ? (
                <Text key={i} style={{ color: t.link, fontWeight: font.semibold }} onPress={() => router.push(`/tag/${part.tag}`)} suppressHighlighting={false}>
                  {part.text}
                </Text>
              ) : (
                part.text
              ),
            )}
          </Text>
        </Pressable>
        <View style={{ flexDirection: "row", gap: 36, marginTop: 10 }}>
          <View accessible accessibilityLabel={`${post.replyCount} ${post.replyCount === 1 ? "reply" : "replies"}`} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="reply" size={16} color={t.muted} />
            <Text style={{ color: t.muted, fontSize: 13, fontWeight: font.semibold }}>{post.replyCount}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={post.likedByViewer ? "Unlike" : "Like"}
            accessibilityValue={{ text: `${post.likeCount} ${post.likeCount === 1 ? "like" : "likes"}` }}
            accessibilityState={{ selected: post.likedByViewer }}
            hitSlop={12}
            onPress={() => onLike(post)}
            style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
          >
            <Icon name={post.likedByViewer ? "heartFill" : "heart"} size={16} color={post.likedByViewer ? t.like : t.muted} />
            <Text style={{ color: post.likedByViewer ? t.like : t.muted, fontSize: 13, fontWeight: font.semibold }}>{post.likeCount}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});

