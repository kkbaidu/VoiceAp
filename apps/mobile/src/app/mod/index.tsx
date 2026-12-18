import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { timeAgo } from "../../lib/auth";
import { ACTION_LABEL, actionLabel, caseSources, lookingLabel, priority, type AppealSummary, type CaseSummary } from "../../lib/moderation";
import { font, useTheme } from "../../lib/theme";
import { ModeratorsOnly } from "../../components/ModeratorsOnly";
import { PageHeader } from "../../components/ListRow";
import { BackButton, Screen } from "../../components/ui";

type Tab = "open" | "appeals" | "resolved";
const TAB_LABEL: Record<Tab, string> = { open: "To review", appeals: "Appeals", resolved: "Resolved" };

/** The moderation queue: most severe first, then oldest (docs/08 §2). Appeals, oldest first, in their own tab. */
function Queue() {
  const t = useTheme();
  const [status, setStatus] = useState<Tab>("open");
  const [cases, setCases] = useState<CaseSummary[] | null>(null);
  const [appeals, setAppeals] = useState<AppealSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (s = status) => {
    setError(null);
    try {
      if (s === "appeals") {
        const r = await api<{ data: AppealSummary[] }>("GET", "/communities/ug/mod/appeals");
        setAppeals(r.data);
      } else {
        const r = await api<{ data: CaseSummary[] }>("GET", `/communities/ug/mod/cases?status=${s}`);
        setCases(r.data);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load the queue.");
    }
  }, [status]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Moderation" back={<BackButton />} />
      <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: t.line }}>
        {(["open", "appeals", "resolved"] as const).map((s) => {
          const on = s === status;
          return (
            <Pressable key={s} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { setStatus(s); setCases(null); setAppeals(null); load(s); }}
              style={{ flex: 1, alignItems: "center", paddingVertical: 14 }}>
              <Text style={{ color: on ? t.ink : t.muted, fontSize: 15, fontWeight: on ? font.heavy : font.semibold }}>{TAB_LABEL[s]}</Text>
              {on ? <View style={{ position: "absolute", bottom: 0, width: 56, height: 4, borderRadius: 2, backgroundColor: t.primary }} /> : null}
            </Pressable>
          );
        })}
      </View>
      {status === "open" ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/mod/words")} style={({ pressed }) => ({ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}>
          <Text style={{ color: t.link, fontSize: 15, fontWeight: font.semibold }}>Words to watch</Text>
          <Text style={{ color: t.muted, fontSize: 15 }}>›</Text>
        </Pressable>
      ) : null}
      {status === "appeals" ? (
        <FlatList
          data={appeals ?? []}
          keyExtractor={(a) => a.id}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={
            appeals === null && !error ? <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
            : <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 32 }}>{error ?? "No appeals waiting."}</Text>
          }
          renderItem={({ item: a }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Appeal from @${a.appellant.handle} against: ${actionLabel(a.decision)}. ${a.decision.byYou ? "You made this decision. " : ""}${a.statement}`}
              onPress={() => router.push(`/mod/appeal/${a.id}`)}
              style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 14, gap: 6, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: t.surface }}>
                  <Text style={{ color: t.muted, fontSize: 12, fontWeight: font.heavy }}>{actionLabel(a.decision)}{a.decision.rule ? ` · rule ${a.decision.rule.position}` : ""}</Text>
                </View>
                {a.decision.byYou ? <Text style={{ color: t.muted, fontSize: 12 }}>Your decision</Text> : null}
                <Text style={{ color: t.muted, fontSize: 13, marginLeft: "auto" }}>{timeAgo(a.createdAt)}</Text>
              </View>
              <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>{a.appellant.displayName} @{a.appellant.handle}</Text>
              <Text numberOfLines={2} style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{a.statement}</Text>
            </Pressable>
          )}
        />
      ) : (
      <FlatList
        data={cases ?? []}
        keyExtractor={(c) => c.id}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          cases === null && !error ? <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
          : <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 32 }}>{error ?? (status === "open" ? "Nothing to review. Nice." : "No resolved cases yet.")}</Text>
        }
        renderItem={({ item: c }) => {
          const pr = priority(c.severity);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${pr.label}. ${c.overdue ? "Overdue. " : ""}${c.target.type === "post" ? "Voice" : "Account"} by @${c.target.user.handle}. ${caseSources(c)}${c.looking.length ? `. ${lookingLabel(c.looking)}` : ""}`}
              onPress={() => router.push(`/mod/${c.id}`)}
              style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 14, gap: 6, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: pr.urgent ? t.danger : c.severity >= 3 ? t.note : t.surface }}>
                  <Text style={{ color: pr.urgent ? "#FFFFFF" : c.severity >= 3 ? t.noteInk : t.muted, fontSize: 12, fontWeight: font.heavy }}>{pr.label}</Text>
                </View>
                {c.overdue ? <Text style={{ color: t.danger, fontSize: 12, fontWeight: font.heavy }}>Overdue</Text> : null}
                {c.autoHidden && c.status === "open" ? <Text style={{ color: t.muted, fontSize: 12 }}>Hidden until reviewed</Text> : null}
                <Text style={{ color: t.muted, fontSize: 13, marginLeft: "auto" }}>{timeAgo(c.status === "open" ? c.openedAt : c.resolvedAt ?? c.openedAt)}</Text>
              </View>
              <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>
                {c.target.type === "post" ? "Voice" : "Account"} · {c.target.user.displayName} @{c.target.user.handle}
              </Text>
              {c.target.post ? <Text numberOfLines={2} style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>{c.target.post.body || (c.target.post.media.length === 1 ? "Photo" : "Photos")}</Text> : null}
              <Text style={{ color: t.muted, fontSize: 13 }}>
                {caseSources(c)}
                {c.status === "resolved" && c.target.post ? ` · ${c.target.post.state === "removed" ? ACTION_LABEL.remove : "Voice " + c.target.post.state}` : ""}
              </Text>
              {c.looking.length ? <Text style={{ color: t.primary, fontSize: 13, fontWeight: font.semibold }}>{lookingLabel(c.looking)}</Text> : null}
            </Pressable>
          );
        }}
      />
      )}
    </Screen>
  );
}

export default function Page() {
  return <ModeratorsOnly><Queue /></ModeratorsOnly>;
}
