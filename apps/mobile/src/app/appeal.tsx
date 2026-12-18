import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { appealSchema } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { font, useTheme } from "../lib/theme";
import { SignedInOnly } from "../components/Guard";
import { Icon } from "../components/Icon";
import { Button, ErrorBox, Field, Note, Screen } from "../components/ui";

/**
 * Appeal a moderator's decision (docs/08 §1.2). A different moderator reviews it.
 * Signed-in only, not members-only: people who were banned can still appeal.
 */
export default function Page() {
  return <SignedInOnly><Appeal /></SignedInOnly>;
}

function Appeal() {
  const t = useTheme();
  const p = useLocalSearchParams<{ actionId: string; summary?: string }>();
  const [statement, setStatement] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function send() {
    const parsed = appealSchema.safeParse({ actionId: p.actionId, statement });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check your appeal."); return; }
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/appeals", parsed.data);
      setSent(true);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send your appeal. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const header = (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Appeal</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => router.back()}>
        <Icon name="close" size={20} color={t.ink} />
      </Pressable>
    </View>
  );

  if (sent) {
    return (
      <Screen>
        {header}
        <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
          <Icon name="shield" size={40} color={t.gold} />
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 24, fontWeight: font.heavy }}>Appeal sent</Text>
          <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>
            A different UG moderator from the one who decided will review it. You'll get a notification with the result.
          </Text>
          <Button title="Done" onPress={() => router.back()} />
        </ScrollView>
      </Screen>
    );
  }

  const left = 1000 - statement.length;
  return (
    <Screen>
      {header}
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: font.heavy }}>Think we got it wrong?</Text>
        {p.summary ? (
          <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21, marginTop: 10, borderLeftWidth: 3, borderLeftColor: t.line, paddingLeft: 10 }}>{p.summary}</Text>
        ) : null}
        <Field
          label="Tell the moderators why"
          placeholder="For example: what you meant, or context they might have missed."
          value={statement}
          onChangeText={(v) => { setStatement(v); setError(null); }}
          multiline
          maxLength={1000}
          style={{ height: 140, paddingTop: 12, textAlignVertical: "top" }}
          hint={<Text style={{ color: left < 100 ? t.danger : t.muted, fontSize: 13 }}>{left} characters left</Text>}
        />
        <View style={{ marginTop: 14 }}>
          <Note>You can appeal each decision once. A different moderator will review it, and they won't see who reported you.</Note>
        </View>
        <ErrorBox message={error} />
        <View style={{ marginTop: 18 }}>
          <Button title="Send appeal" onPress={send} loading={busy} />
        </View>
      </ScrollView>
    </Screen>
  );
}
