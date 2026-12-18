import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { timeAgo } from "../../lib/auth";
import { useUnread } from "../../lib/unread";
import { font, useTheme } from "../../lib/theme";
import { Icon, type IconName } from "../../components/Icon";
import { Avatar, Button, Screen } from "../../components/ui";

interface Moderation {
  action: "remove" | "warn" | "suspend" | "ban";
  message: string | null;
  rule: { position: number; title: string } | null;
  endsAt: string | null;
}

type Notification = {
  id: string;
  read: boolean;
  createdAt: string;
  post: { id: string; body: string; replyToId: string | null } | null;
} & (
  | { type: "like" | "reply" | "follow"; actor: { id: string; handle: string; displayName: string }; moderation: null }
  | { type: "moderation"; actor: null; moderation: Moderation }
);

type SocialType = "like" | "reply" | "follow";
const VERB: Record<SocialType, string> = { like: "liked your voice", reply: "replied to your voice", follow: "followed you" };
const ICON: Record<SocialType, IconName> = { like: "heartFill", reply: "reply", follow: "follow" };

/** What a moderation notice says: what happened, and which rule (docs/08 §1.2). */
function moderationText(m: Moderation, aboutPost: boolean): string {
  const rule = m.rule ? ` for breaking rule ${m.rule.position}, "${m.rule.title}"` : "";
  const removed = aboutPost ? " Your voice was removed." : "";
  switch (m.action) {
    case "remove": return `A UG moderator removed your voice${rule}.`;
    case "warn": return `You got a warning${rule}.${removed} Repeated breaks can lead to a suspension.`;
    case "suspend": return `You can't post, reply or like${m.endsAt ? ` until ${new Date(m.endsAt).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}${rule}.${removed}`;
    case "ban": return `You were banned from VoiceAp UG${rule}.`;
  }
}

export default function Notifications() {
  const t = useTheme();
  const unread = useUnread();
  const [items, setItems] = useState<Notification[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ data: Notification[]; nextCursor: string | null }>("GET", "/notifications");
      setItems(r.data);
      setCursor(r.nextCursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load notifications.");
    }
  }, []);

  // Opening the tab loads the list (showing which are new), then marks them read and clears the badge.
  useFocusEffect(useCallback(() => {
    load().then(() => unread.markAllRead());
  }, [load])); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (unread.count > 0) load(); }, [unread.count]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMore() {
    if (!cursor) return;
    const r = await api<{ data: Notification[]; nextCursor: string | null }>("GET", `/notifications?cursor=${cursor}`).catch(() => null);
    if (r) { setItems((p) => [...(p ?? []), ...r.data]); setCursor(r.nextCursor); }
  }

  const open = (n: Notification) => {
    if (n.type === "moderation") return; // the notice says it all; the voice is gone
    if (n.type === "follow" || !n.post) router.push(`/profile/${n.actor.handle}`);
    else router.push(`/post/${n.post.id}`);
  };

  return (
    <Screen edges={["top"]}>
      <View style={{ paddingHorizontal: 16, height: 52, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: t.line }}>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Notifications</Text>
      </View>
      <FlatList
        data={items ?? []}
        keyExtractor={(n) => n.id}
        onEndReached={loadMore}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          items === null && !error ? <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
          : error ? <View style={{ padding: 24, gap: 12 }}><Text style={{ color: t.muted, textAlign: "center" }}>{error}</Text><Button title="Try again" variant="outline" onPress={load} /></View>
          : <Text style={{ color: t.muted, fontSize: 15, lineHeight: 22, textAlign: "center", padding: 32 }}>When people like, reply to or follow you, you'll see it here.</Text>
        }
        renderItem={({ item: n }) => n.type === "moderation" ? (
          <View
            accessible
            accessibilityLabel={`${n.read ? "" : "New. "}Notice from UG moderators. ${moderationText(n.moderation, !!n.post)}${n.moderation.message ? ` Message: ${n.moderation.message}` : ""}${n.post ? ` Your voice: ${n.post.body}` : ""}`}
            style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: n.read ? t.bg : t.tint }}
          >
            <View style={{ width: 42, alignItems: "flex-end", paddingTop: 2 }}>
              <Icon name="shield" size={24} color={t.danger} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>UG moderators · <Text style={{ color: t.muted, fontWeight: font.regular }}>{timeAgo(n.createdAt)}</Text></Text>
              <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{moderationText(n.moderation, !!n.post)}</Text>
              {n.moderation.message ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21, fontStyle: "italic" }}>"{n.moderation.message}"</Text> : null}
              {n.post ? <Text numberOfLines={3} style={{ color: t.muted, fontSize: 14, lineHeight: 20, borderLeftWidth: 3, borderLeftColor: t.line, paddingLeft: 10 }}>{n.post.body}</Text> : null}
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${n.read ? "" : "New. "}${n.actor.displayName} ${VERB[n.type]}${n.post ? `: ${n.post.body}` : ""}. ${timeAgo(n.createdAt)} ago`}
            onPress={() => open(n)}
            style={({ pressed }) => ({
              flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line,
              backgroundColor: pressed ? t.surface : n.read ? t.bg : t.tint,
            })}
          >
            <View style={{ width: 42, alignItems: "flex-end", paddingTop: 2 }}>
              <Icon name={ICON[n.type]} size={24} color={n.type === "like" ? t.like : n.type === "follow" ? t.gold : t.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Avatar name={n.actor.displayName} seed={n.actor.id} size={32} />
              <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
                <Text style={{ fontWeight: font.heavy }}>{n.actor.displayName}</Text> {VERB[n.type]} · <Text style={{ color: t.muted }}>{timeAgo(n.createdAt)}</Text>
              </Text>
              {n.post ? <Text numberOfLines={2} style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>{n.post.body}</Text> : null}
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}
