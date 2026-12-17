import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { timeAgo } from "../../lib/auth";
import { useUnread } from "../../lib/unread";
import { font, useTheme } from "../../lib/theme";
import { Icon, type IconName } from "../../components/Icon";
import { Avatar, Button, Screen } from "../../components/ui";

interface Notification {
  id: string;
  type: "like" | "reply" | "follow";
  read: boolean;
  createdAt: string;
  actor: { id: string; handle: string; displayName: string };
  post: { id: string; body: string; replyToId: string | null } | null;
}

const VERB: Record<Notification["type"], string> = { like: "liked your voice", reply: "replied to your voice", follow: "followed you" };
const ICON: Record<Notification["type"], IconName> = { like: "heartFill", reply: "reply", follow: "follow" };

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
        renderItem={({ item: n }) => (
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
