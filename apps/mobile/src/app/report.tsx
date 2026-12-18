import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { REPORT_REASONS, type ReportReason } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { confirmBlock, mute } from "../lib/safety";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { SupportContacts } from "../components/Support";
import { Icon } from "../components/Icon";
import { Button, ErrorBox, Field, Note, Screen } from "../components/ui";

type Params = { targetType: "post" | "user"; targetId: string; authorId: string; handle: string };

/** Report a voice or a person (docs/08 §2.3: "report in 3 taps"). Reporters stay anonymous. */
function Report() {
  const t = useTheme();
  const p = useLocalSearchParams<Params>();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [after, setAfter] = useState<"muted" | "blocked" | null>(null);
  const what = p.targetType === "post" ? "voice" : "account";
  const author = { id: p.authorId, handle: p.handle };
  const chosen = REPORT_REASONS.find((r) => r.id === reason);

  async function send() {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/reports", { targetType: p.targetType, targetId: p.targetId, reason, details: details.trim() || undefined });
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send your report. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Report {what}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => router.back()}>
        <Icon name="close" size={20} color={t.ink} />
      </Pressable>
    </View>
  );

  if (sent) {
    const hidden = p.targetType === "post" && chosen?.severity === 5;
    return (
      <Screen>
        {header}
        <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Icon name="shield" size={40} color={t.gold} />
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 24, fontWeight: font.heavy }}>Thanks for telling us</Text>
          <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>
            {hidden
              ? "We've hidden this voice while a UG moderator looks at it."
              : `A UG moderator will review it. If it breaks the community rules, they'll act on it.`}{" "}
            @{p.handle} won't be told who reported them.
          </Text>
          {reason === "self_harm" ? <CrisisNote /> : null}
          {after ? (
            <Note>{after === "blocked" ? `You blocked @${p.handle}.` : `You muted @${p.handle}. Their voices won't show in your feeds.`}</Note>
          ) : (
            <View style={{ gap: 10, marginTop: 6 }}>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>Want to see less of @{p.handle}?</Text>
              <Button variant="outline" title={`Mute @${p.handle}`} onPress={async () => { if (await mute(author)) setAfter("muted"); }} />
              <Button variant="outline" title={`Block @${p.handle}`} onPress={async () => { if (await confirmBlock(author)) setAfter("blocked"); }} />
            </View>
          )}
          <Button title="Done" onPress={() => router.back()} />
        </ScrollView>
      </Screen>
    );
  }

  return (
    <Screen>
      {header}
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: font.heavy, paddingHorizontal: 20, paddingTop: 18 }}>
          What's wrong with this {what}?
        </Text>
        <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 }}>
          Your report is private. Pick the closest reason.
        </Text>
        <View accessibilityRole="radiogroup">
          {REPORT_REASONS.map((r) => {
            const on = r.id === reason;
            return (
              <Pressable
                key={r.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${r.label}. ${r.hint}`}
                onPress={() => setReason(r.id)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 12, backgroundColor: on ? t.tint : pressed ? t.surface : t.bg })}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.semibold }}>{r.label}</Text>
                  <Text style={{ color: t.muted, fontSize: 14, lineHeight: 19, marginTop: 2 }}>{r.hint}</Text>
                </View>
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? t.primary : t.inputBorder, alignItems: "center", justifyContent: "center" }}>
                  {on ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: t.primary }} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {reason ? (
          <View style={{ paddingHorizontal: 20 }}>
            {reason === "self_harm" ? <View style={{ marginTop: 16 }}><CrisisNote /></View> : null}
            <Field
              label="Anything else moderators should know? (optional)"
              value={details}
              onChangeText={setDetails}
              multiline
              maxLength={500}
              style={{ height: 96, paddingTop: 12, textAlignVertical: "top" }}
            />
            <ErrorBox message={error} />
            <View style={{ marginTop: 18 }}>
              <Button title="Send report" onPress={send} loading={busy} />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

/** Shown when someone may be at risk. */
function CrisisNote() {
  return (
    <View style={{ gap: 10 }}>
      <Note>If someone is in danger right now, call for help or get someone nearby. A moderator will also see your report.</Note>
      <SupportContacts />
    </View>
  );
}

export default function Page() {
  return <MembersOnly><Report /></MembersOnly>;
}
