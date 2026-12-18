import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { splitEntities } from "@voiceap/shared";
import { shareVoice } from "../lib/share";
import { shownPost, type Post } from "../lib/types";
import { timeAgo, useAuth } from "../lib/auth";
import { font, useTheme } from "../lib/theme";
import { Avatar, Badge } from "./ui";
import { Icon, type IconName } from "./Icon";
import { LinkCard, openLink } from "./LinkCard";
import { Photos } from "./Photos";

export interface PostActions {
  onLike: (post: Post) => void;
  /** Opens the revoice / quote choice. */
  onRevoice?: (post: Post) => void;
  onBookmark?: (post: Post) => void;
  /** Opens the "…" menu (report, mute, block, delete). */
  onMore?: (post: Post) => void;
}

interface Props extends PostActions {
  /** A feed item. For a revoice, the original is shown under "… revoiced". Actions get the voice shown. */
  post: Post;
  /** Bigger text and no tap-through, for the top of a thread. */
  focused?: boolean;
}

/** Long addresses are shortened on screen; the site name at the front always stays. */
const shortLink = (s: string) => {
  const bare = s.replace(/^https?:\/\/(www\.)?/i, "");
  const host = bare.split(/[/?#]/)[0]!.length;
  const max = Math.max(32, host);
  return bare.length > max ? `${bare.slice(0, max)}…` : bare;
};

/** Voice text with tappable links, #hashtags and @mentions (only people who were really mentioned become links). */
export function RichText({ post, size = 15 }: { post: Post; size?: number }) {
  const t = useTheme();
  return (
    <Text style={{ color: t.ink, fontSize: size, lineHeight: Math.round(size * 1.42), marginTop: 3 }}>
      {splitEntities(post.body).map((part, i) =>
        part.tag ? (
          <Text key={i} style={{ color: t.link, fontWeight: font.semibold }} onPress={() => router.push(`/tag/${part.tag}`)}>{part.text}</Text>
        ) : part.mention && post.mentions?.includes(part.mention) ? (
          <Text key={i} style={{ color: t.link, fontWeight: font.semibold }} onPress={() => router.push(`/profile/${part.mention}`)}>{part.text}</Text>
        ) : part.link ? (
          <Text key={i} accessibilityRole="link" style={{ color: t.link, fontWeight: font.semibold }} onPress={() => openLink(part.link!)}>{shortLink(part.text)}</Text>
        ) : (
          part.text
        ),
      )}
    </Text>
  );
}

/** For screen readers: the text, then how many photos there are. */
const withPhotos = (p: Post) => [p.body, p.media.length ? `${p.media.length} ${p.media.length === 1 ? "photo" : "photos"}` : ""].filter(Boolean).join(". ");

/** The voice inside a quote: a bordered card that opens it. */
export function QuotedCard({ quoted }: { quoted: Post | null | undefined }) {
  const t = useTheme();
  if (!quoted) {
    return (
      <View style={{ marginTop: 10, borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 12, backgroundColor: t.surface }}>
        <Text style={{ color: t.muted, fontSize: 14 }}>This voice is unavailable.</Text>
      </View>
    );
  }
  const a = quoted.author;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Quoted voice by ${a.displayName}, @${a.handle}: ${withPhotos(quoted)}`}
      onPress={() => router.push(`/post/${quoted.id}`)}
      style={({ pressed }) => ({ marginTop: 10, borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 12, gap: 4, backgroundColor: pressed ? t.surface : t.bg })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Avatar name={a.displayName} seed={a.id} url={a.avatarUrl} size={20} />
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 14, fontWeight: font.heavy, flexShrink: 1 }}>{a.displayName}</Text>
        <Text numberOfLines={1} style={{ color: t.muted, fontSize: 14, flexShrink: 2 }}>@{a.handle} · {timeAgo(quoted.createdAt)}</Text>
      </View>
      {quoted.body ? <Text numberOfLines={4} style={{ color: t.ink, fontSize: 14, lineHeight: 20 }}>{quoted.body}</Text> : null}
      <Photos media={quoted.media} tappable={false} />
      <LinkCard link={quoted.link} tappable={false} />
    </Pressable>
  );
}

function Action({ icon, label, value, count, on, color, onPress }: {
  icon: IconName; label: string; value?: string; count?: number; on?: boolean; color?: string; onPress?: () => void;
}) {
  const t = useTheme();
  const c = on ? color ?? t.primary : t.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value ? { text: value } : undefined}
      accessibilityState={on !== undefined ? { selected: on } : undefined}
      disabled={!onPress}
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 44, opacity: pressed ? 0.5 : 1 })}
    >
      <Icon name={icon} size={16} color={c} />
      {count !== undefined ? <Text style={{ color: c, fontSize: 13, fontWeight: font.semibold }}>{count}</Text> : null}
    </Pressable>
  );
}

export const PostRow = memo(function PostRow({ post: item, onLike, onRevoice, onBookmark, focused, onMore }: Props) {
  const t = useTheme();
  const { me } = useAuth();
  const post = shownPost(item);
  const a = post.author;
  const revoicedBy = item.kind === "revoice" ? item.author : null;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  return (
    // The row itself is not one accessibility element, so VoiceOver can reach
    // "open voice", the profile and each action separately.
    <View style={{ paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: t.bg }}>
      {revoicedBy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${revoicedBy.id === me?.id ? "You" : revoicedBy.displayName} revoiced`}
          onPress={() => router.push(`/profile/${revoicedBy.handle}`)}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, marginLeft: 26, marginBottom: 6 }}
        >
          <Icon name="revoice" size={13} color={t.muted} />
          <Text numberOfLines={1} style={{ color: t.muted, fontSize: 13, fontWeight: font.semibold }}>
            {revoicedBy.id === me?.id ? "You" : revoicedBy.displayName} revoiced
          </Text>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${a.displayName}'s profile`} onPress={() => router.push(`/profile/${a.handle}`)} style={{ alignSelf: "flex-start" }}>
          <Avatar name={a.displayName} seed={a.id} url={a.avatarUrl} />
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
            accessibilityLabel={`${a.displayName}${a.affiliation ? `, ${a.affiliation}` : ""}, @${a.handle}, ${timeAgo(post.createdAt)} ago. ${withPhotos(post)}`}
            accessibilityHint={focused ? undefined : "Opens the voice and its replies"}
            onPress={() => router.push(`/post/${post.id}`)}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingRight: onMore ? 24 : 0 }}>
              <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy, flexShrink: 1 }}>{a.displayName}</Text>
              <Badge affiliation={a.affiliation} />
              <Text numberOfLines={1} style={{ color: t.muted, fontSize: 15, flexShrink: 2 }}>@{a.handle} · {timeAgo(post.createdAt)}</Text>
            </View>
            {post.body ? <RichText post={post} size={focused ? 18 : 15} /> : null}
          </Pressable>
          <Photos media={post.media} />
          <LinkCard link={post.link} />
          {post.kind === "quote" ? <QuotedCard quoted={post.quoted} /> : null}
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
            <Action
              icon="reply" label="Reply" value={plural(post.replyCount, "reply", "replies")} count={post.replyCount}
              onPress={() => router.push({ pathname: "/compose", params: { replyTo: post.id, replyHandle: a.handle } })}
            />
            <Action
              icon="revoice" label={post.revoicedByViewer ? "Undo revoice or quote" : "Revoice or quote"}
              value={plural(post.revoiceCount + post.quoteCount, "revoice", "revoices")}
              count={post.revoiceCount + post.quoteCount} on={post.revoicedByViewer} color={t.revoice}
              onPress={onRevoice ? () => onRevoice(post) : undefined}
            />
            <Action
              icon={post.likedByViewer ? "heartFill" : "heart"} label={post.likedByViewer ? "Unlike" : "Like"}
              value={plural(post.likeCount, "like", "likes")} count={post.likeCount} on={post.likedByViewer} color={t.like}
              onPress={() => onLike(post)}
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Action
                icon={post.bookmarkedByViewer ? "bookmarkFill" : "bookmark"} label={post.bookmarkedByViewer ? "Remove bookmark" : "Bookmark"}
                on={post.bookmarkedByViewer} color={t.primary}
                onPress={onBookmark ? () => onBookmark(post) : undefined}
              />
              {/* Always takes its space, so buttons line up from row to row. */}
              {post.canShare ? <Action icon="share" label="Share" onPress={() => shareVoice(post)} /> : <View style={{ width: 44 }} />}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
});
