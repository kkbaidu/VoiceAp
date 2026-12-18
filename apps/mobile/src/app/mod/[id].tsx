import { useCallback, useState } from "react";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { MOD_ACTIONS, SUSPENSION_HOURS, modActionSchema, type ModAction } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { timeAgo } from "../../lib/auth";
import { ACTION_LABEL, priority, reasonLabel, type CaseDetail } from "../../lib/moderation";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { PageHeader, SectionTitle } from "../../components/ListRow";
import { Photos } from "../../components/Photos";
import { Avatar, BackButton, Button, ErrorBox, Field, Loading, Note, Screen } from "../../components/ui";

const CHOICE_LABEL: Record<ModAction, string> = {
  no_action: "Clear: no rule broken",
  remove: "Remove the voice",
  warn: "Warn (strike)",
  suspend: "Suspend posting",
  ban: "Ban from UG",
};
const HOURS_LABEL: Record<number, string> = { 24: "24 hours", 72: "3 days", 168: "7 days" };

function Chip({ label, on, onPress, danger }: { label: string; on: boolean; onPress: () => void; danger?: boolean }) {
  const t = useTheme();
  const c = danger ? t.danger : t.primary;
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={onPress}
      style={{ paddingHorizontal: 14, minHeight: 38, paddingVertical: 8, borderRadius: 19, justifyContent: "center", borderWidth: 1, borderColor: on ? c : t.inputBorder, backgroundColor: on ? t.tint : t.bg }}>
      <Text style={{ color: on ? c : t.ink, fontSize: 14, fontWeight: font.semibold }}>{label}</Text>
    </Pressable>
  );
}

function CaseScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [c, setC] = useState<CaseDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [action, setAction] = useState<ModAction | null>(null);
  const [rule, setRule] = useState<number | undefined>();
  const [hours, setHours] = useState<24 | 72 | 168 | undefined>();
  const [userMessage, setUserMessage] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    api<{ data: CaseDetail }>("GET", `/mod/cases/${id}`)
      .then((r) => setC(r.data))
      .catch((e) => setLoadError(e instanceof ApiError ? e.message : "Couldn't load this case."));
  }, [id]));

  if (loadError) return <Screen><PageHeader title="Case" back={<BackButton />} /><Text style={{ color: t.muted, padding: 24, textAlign: "center" }}>{loadError}</Text></Screen>;
  if (!c) return <Loading />;

  const isPost = c.target.type === "post";
  const choices = MOD_ACTIONS.filter((a) => isPost || a !== "remove");
  const pr = priority(c.severity);
  const h = c.history;

  function submit() {
    const input = { action, rule: action === "no_action" ? undefined : rule, suspensionHours: action === "suspend" ? hours : undefined,
                    userMessage: userMessage.trim() || undefined, note: note.trim() || undefined };
    const parsed = modActionSchema.safeParse(input);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the form"); return; }
    const what = action === "no_action" ? (c!.autoHidden ? "clear this case and show the voice again" : "clear this case")
      : `${CHOICE_LABEL[action!].toLowerCase()}${isPost && action !== "remove" ? " and remove the voice" : ""}`;
    Alert.alert("Confirm decision", `You're about to ${what}. @${c!.target.user.handle} will ${action === "no_action" ? "not be told" : "get a notice with the rule"}.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", style: action === "no_action" ? "default" : "destructive", onPress: async () => {
        setBusy(true);
        setError(null);
        try {
          await api("POST", `/mod/cases/${id}/actions`, parsed.data);
          router.back();
        } catch (e) {
          setError(e instanceof ApiError ? e.message : "Couldn't save the decision. Try again.");
        } finally {
          setBusy(false);
        }
      } },
    ]);
  }

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Case" back={<BackButton />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <View style={{ padding: 16, gap: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Text style={{ color: pr.urgent ? t.danger : t.muted, fontSize: 13, fontWeight: font.heavy }}>
            {pr.label.toUpperCase()} · {c.reportCount} {c.reportCount === 1 ? "REPORT" : "REPORTS"} · OPENED {timeAgo(c.openedAt).toUpperCase()} AGO
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Avatar name={c.target.user.displayName} seed={c.target.user.id} url={c.target.user.avatarUrl} size={40} />
            <View>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>{c.target.user.displayName}</Text>
              <Text style={{ color: t.muted, fontSize: 14 }}>@{c.target.user.handle}</Text>
            </View>
          </View>
          {c.target.post ? (
            <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 12, gap: 6 }}>
              {c.target.post.body ? <Text style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>{c.target.post.body}</Text> : null}
              <Photos media={c.target.post.media} />
              <Text style={{ color: t.muted, fontSize: 13 }}>
                Posted {timeAgo(c.target.post.createdAt)} ago · {c.target.post.state === "hidden" ? "Hidden until reviewed" : c.target.post.state === "visible" ? "Visible to members" : `Voice ${c.target.post.state}`}
              </Text>
            </View>
          ) : <Text style={{ color: t.muted, fontSize: 14 }}>This report is about the account, not one voice.</Text>}
        </View>

        <SectionTitle>Reports</SectionTitle>
        {c.reports.map((r, i) => (
          <View key={i} style={{ paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold }}>{reasonLabel(r.reason)} <Text style={{ color: t.muted, fontWeight: font.regular }}>· {timeAgo(r.createdAt)} ago</Text></Text>
            {r.details ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21, marginTop: 4 }}>"{r.details}"</Text> : null}
          </View>
        ))}
        <Text style={{ color: t.muted, fontSize: 13, paddingHorizontal: 16, paddingTop: 8 }}>Reporters stay anonymous, even to moderators.</Text>

        <SectionTitle>{`@${c.target.user.handle} in UG`}</SectionTitle>
        <View style={{ paddingHorizontal: 16, gap: 4 }}>
          <Text style={{ color: t.ink, fontSize: 15 }}>{h.voices} voices · {h.activeStrikes} active {h.activeStrikes === 1 ? "strike" : "strikes"}{h.status && h.status !== "active" ? ` · ${h.status}` : ""}</Text>
          {h.suspendedUntil ? <Text style={{ color: t.danger, fontSize: 15 }}>Suspended until {new Date(h.suspendedUntil).toLocaleString()}</Text> : null}
          {h.pastDecisions.length ? h.pastDecisions.map((d, i) => (
            <Text key={i} style={{ color: t.muted, fontSize: 14 }}>{ACTION_LABEL[d.action]}{d.rule ? ` · rule ${d.rule}` : ""} · {timeAgo(d.createdAt)} ago{d.overturned ? " · overturned on appeal" : ""}</Text>
          )) : <Text style={{ color: t.muted, fontSize: 14 }}>No earlier decisions.</Text>}
        </View>

        {c.status === "resolved" ? (
          <>
            <SectionTitle>Decision</SectionTitle>
            {c.actions.map((a, i) => (
              <View key={i} style={{ paddingHorizontal: 16, gap: 4 }}>
                <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold }}>{ACTION_LABEL[a.action]}{a.rule ? ` · rule ${a.rule}` : ""}</Text>
                {a.userMessage ? <Text style={{ color: t.ink, fontSize: 14 }}>To the author: "{a.userMessage}"</Text> : null}
                {a.note ? <Text style={{ color: t.muted, fontSize: 14 }}>Note: {a.note}</Text> : null}
              </View>
            ))}
          </>
        ) : (
          <>
          <SectionTitle>Your decision</SectionTitle>
          <View style={{ paddingHorizontal: 16 }}>
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {choices.map((a) => <Chip key={a} label={CHOICE_LABEL[a]} on={a === action} danger={a === "ban"} onPress={() => { setAction(a); setError(null); }} />)}
            </View>
            {action && action !== "no_action" ? (
              <>
                {isPost && action !== "remove" ? <View style={{ marginTop: 12 }}><Note>This also removes the voice.</Note></View> : null}
                <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold, marginTop: 18, marginBottom: 8 }}>Which rule was broken?</Text>
                <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
                  {c.rules.map((r) => <Chip key={r.position} label={`${r.position}. ${r.title}`} on={r.position === rule} onPress={() => { setRule(r.position); setError(null); }} />)}
                </View>
                {action === "suspend" ? (
                  <>
                    <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold, marginTop: 18, marginBottom: 8 }}>For how long?</Text>
                    <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
                      {SUSPENSION_HOURS.map((hh) => <Chip key={hh} label={HOURS_LABEL[hh]!} on={hh === hours} onPress={() => { setHours(hh); setError(null); }} />)}
                    </View>
                  </>
                ) : null}
                <Field label={`Message to @${c.target.user.handle} (optional)`} value={userMessage} onChangeText={setUserMessage} multiline maxLength={500}
                  style={{ height: 80, paddingTop: 12, textAlignVertical: "top" }} hint={<Text style={{ color: t.muted, fontSize: 13 }}>They'll see the rule and this message. They won't see your name.</Text>} />
              </>
            ) : null}
            {action ? (
              <>
                <Field label="Note for other moderators (optional)" value={note} onChangeText={setNote} multiline maxLength={1000} style={{ height: 72, paddingTop: 12, textAlignVertical: "top" }} />
                <ErrorBox message={error} />
                <View style={{ marginTop: 18 }}><Button title="Save decision" onPress={submit} loading={busy} /></View>
              </>
            ) : null}
          </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><CaseScreen /></MembersOnly>;
}
