import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { timeAgo } from "../../lib/auth";
import { useUnread } from "../../lib/unread";
import { font, useTheme } from "../../lib/theme";
import { Icon, type IconName } from "../../components/Icon";
import { PushPrompt } from "../../components/PushPrompt";
import { Avatar, Button, Screen } from "../../components/ui";
import { appealResultText, dayMonth, decisionText, reasonLabel, type Decision } from "../../lib/moderation";

type Notification = {
  id: string;
  read: boolean;
  createdAt: string;
  post: { id: string; body: string; mediaCount: number; replyToId: string | null } | null;
} & (
  | { type: SocialType; actor: { id: string; handle: string; displayName: string; avatarUrl: string | null }; moderation: null; case: null }
  | { type: "moderation" | "appeal"; actor: null; moderation: Decision; case: null }
  | { type: "case"; actor: null; moderation: null; case: { id: string; overdue: boolean; reasons: string[] | null } }
);

type SocialType = "like" | "reply" | "follow" | "revoice" | "quote" | "mention";
const VERB: Record<SocialType, string> = {
  like: "liked your voice", reply: "replied to your voice", follow: "followed you",
  revoice: "revoiced your voice", quote: "quoted your voice", mention: "mentioned you",
};
const ICON: Record<SocialType, IconName> = { like: "heartFill", reply: "reply", follow: "follow", revoice: "revoice", quote: "quote", mention: "mention" };
type Filter = "all" | "mentions";

/** What a notice says about a voice: its text, or that it was photos only. */
const postText = (p: { body: string; mediaCount: number }) => p.body || (p.mediaCount === 1 ? "Photo" : "Photos");

export default function Notifications() {
  const t = useTheme();
  const unread = useUnread();
  const [items, setItems] = useState<Notification[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async (f: Filter = filter) => {
    setError(null);
    try {
      const r = await api<{ data: Notification[]; nextCursor: string | null }>("GET", `/notifications?filter=${f}`);
      setItems(r.data);
      setCursor(r.nextCursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load notifications.");
    }
  }, [filter]);

  // Opening the tab loads the list (showing which are new), then marks them read and clears the badge.
  useFocusEffect(useCallback(() => {
    load().then(() => unread.markAllRead());
  }, [load])); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (unread.count > 0) load(); }, [unread.count]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMore() {
    if (!cursor) return;
    const r = await api<{ data: Notification[]; nextCursor: string | null }>("GET", `/notifications?filter=${filter}&cursor=${cursor}`).catch(() => null);
    if (r) { setItems((p) => [...(p ?? []), ...r.data]); setCursor(r.nextCursor); }
  }

  const open = (n: Notification) => {
    if (!n.actor) return; // moderator notices say it all, and case alerts open themselves
    if (n.type === "follow" || !n.post) router.push(`/profile/${n.actor.handle}`);
    else router.push(`/post/${n.post.id}`);
  };

  return (
    <Screen edges={["top"]}>
      <View style={{ paddingHorizontal: 16, height: 52, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: t.line }}>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Notifications</Text>
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: t.line }}>
        {(["all", "mentions"] as const).map((f) => {
          const on = f === filter;
          return (
            <Pressable key={f} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { setFilter(f); setItems(null); load(f); }}
              style={{ flex: 1, alignItems: "center", paddingVertical: 14 }}>
              <Text style={{ color: on ? t.ink : t.muted, fontSize: 15, fontWeight: on ? font.heavy : font.semibold }}>{f === "all" ? "All" : "Mentions"}</Text>
              {on ? <View style={{ position: "absolute", bottom: 0, width: 56, height: 4, borderRadius: 2, backgroundColor: t.primary }} /> : null}
            </Pressable>
          );
        })}
      </View>
      <FlatList
        data={items ?? []}
        ListHeaderComponent={PushPrompt}
        keyExtractor={(n) => n.id}
        onEndReached={loadMore}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          items === null && !error ? <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
          : error ? <View style={{ padding: 24, gap: 12 }}><Text style={{ color: t.muted, textAlign: "center" }}>{error}</Text><Button title="Try again" variant="outline" onPress={load} /></View>
          : <Text style={{ color: t.muted, fontSize: 15, lineHeight: 22, textAlign: "center", padding: 32 }}>{filter === "mentions" ? "When people @mention, reply to or quote you, you'll see it here." : "When people like, reply to, revoice or follow you, you'll see it here."}</Text>
        }
        renderItem={({ item: n }) => n.type === "case" ? <CaseAlert n={n} /> : !n.actor ? (
          <ModerationNotice n={n} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${n.read ? "" : "New. "}${n.actor.displayName} ${VERB[n.type]}${n.post ? `: ${postText(n.post)}` : ""}. ${timeAgo(n.createdAt)} ago`}
            onPress={() => open(n)}
            style={({ pressed }) => ({
              flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line,
              backgroundColor: pressed ? t.surface : n.read ? t.bg : t.tint,
            })}
          >
            <View style={{ width: 42, alignItems: "flex-end", paddingTop: 2 }}>
              <Icon name={ICON[n.type]} size={24} color={n.type === "like" ? t.like : n.type === "follow" ? t.gold : n.type === "revoice" ? t.revoice : t.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Avatar name={n.actor.displayName} seed={n.actor.id} url={n.actor.avatarUrl} size={32} />
              <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
                <Text style={{ fontWeight: font.heavy }}>{n.actor.displayName}</Text> {VERB[n.type]} · <Text style={{ color: t.muted }}>{timeAgo(n.createdAt)}</Text>
              </Text>
              {n.post ? <Text numberOfLines={2} style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>{postText(n.post)}</Text> : null}
            </View>
          </Pressable>
        )}
      />
    </Screen>
  );
}

/** For moderators: an urgent case is waiting. It goes away once someone decides it. */
function CaseAlert({ n }: { n: Extract<Notification, { type: "case" }> }) {
  const t = useTheme();
  const title = n.case.overdue ? "Overdue case to review" : "Urgent case to review";
  const reasons = (n.case.reasons ?? []).map(reasonLabel).join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${n.read ? "" : "New. "}${title}. ${reasons}. ${timeAgo(n.createdAt)} ago`}
      onPress={() => router.push(`/mod/${n.case.id}`)}
      style={({ pressed }) => ({ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : n.read ? t.bg : t.tint })}
    >
      <View style={{ width: 42, alignItems: "flex-end", paddingTop: 2 }}><Icon name="shield" size={24} color={t.danger} /></View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>{title} · <Text style={{ color: t.muted, fontWeight: font.regular }}>{timeAgo(n.createdAt)}</Text></Text>
        {reasons ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{reasons}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A moderator decision, or the result of an appeal against one. Decisions can be appealed for 30 days. */
function ModerationNotice({ n }: { n: Extract<Notification, { type: "moderation" | "appeal" }> }) {
  const t = useTheme();
  const m = n.moderation;
  const isResult = n.type === "appeal";
  const text = isResult ? appealResultText(m) : decisionText(m);
  const message = isResult ? m.appeal?.message : m.message;
  const ap = m.appeal;
  const appealStatus = isResult ? null
    : ap?.status === "open" ? "Appeal sent. A different moderator will review it."
    : ap ? `You appealed. ${ap.status === "overturned" ? "The decision was overturned." : "The decision was kept."}`
    : null;

  return (
    <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: n.read ? t.bg : t.tint }}>
      <View style={{ width: 42, alignItems: "flex-end", paddingTop: 2 }}>
        <Icon name="shield" size={24} color={isResult && ap?.status === "overturned" ? t.primary : t.danger} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View accessible accessibilityLabel={`${n.read ? "" : "New. "}${isResult ? "Appeal result" : "Notice"} from UG moderators. ${text}${message ? ` Message: ${message}` : ""}${n.post ? ` Your voice: ${postText(n.post)}` : ""}`} style={{ gap: 6 }}>
          <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>UG moderators · <Text style={{ color: t.muted, fontWeight: font.regular }}>{timeAgo(n.createdAt)}</Text></Text>
          <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{text}</Text>
          {message ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21, fontStyle: "italic" }}>"{message}"</Text> : null}
          {n.post ? <Text numberOfLines={3} style={{ color: t.muted, fontSize: 14, lineHeight: 20, borderLeftWidth: 3, borderLeftColor: t.line, paddingLeft: 10 }}>{postText(n.post)}</Text> : null}
        </View>
        {appealStatus ? <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20 }}>{appealStatus}</Text> : null}
        {!isResult && m.canAppeal ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 2 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Appeal this decision. You can appeal until ${dayMonth(m.appealUntil)}`}
              onPress={() => router.push({ pathname: "/appeal", params: { actionId: m.actionId, summary: decisionText(m) } })}
              style={({ pressed }) => ({ paddingHorizontal: 14, minHeight: 34, justifyContent: "center", borderRadius: 17, borderWidth: 1, borderColor: t.inputBorder, backgroundColor: pressed ? t.surface : t.bg })}
            >
              <Text style={{ color: t.ink, fontSize: 14, fontWeight: font.heavy }}>Appeal</Text>
            </Pressable>
            <Text style={{ color: t.muted, fontSize: 13 }}>Until {dayMonth(m.appealUntil)}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
