import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { SCREEN_REASONS, screenTermSchema, type ScreenReason } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { reasonLabel } from "../../lib/moderation";
import { font, useTheme } from "../../lib/theme";
import { ModeratorsOnly } from "../../components/ModeratorsOnly";
import { PageHeader } from "../../components/ListRow";
import { BackButton, Button, ErrorBox, Field, Screen } from "../../components/ui";

interface Term { id: string; phrase: string; reason: ScreenReason }
const URL = "/communities/ug/mod/terms";

/** Words moderators want to be told about, on top of the built-in phrases (docs/08 §2.2). */
function Words() {
  const t = useTheme();
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [phrase, setPhrase] = useState("");
  const [reason, setReason] = useState<ScreenReason | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    api<{ data: Term[] }>("GET", URL).then((r) => setTerms(r.data))
      .catch((e) => { setTerms([]); setError(e instanceof ApiError ? e.message : "Couldn't load the words."); });
  }, []));

  async function add() {
    const parsed = screenTermSchema.safeParse({ phrase, reason: reason ?? undefined });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Enter a word or phrase"); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: Term }>("POST", URL, parsed.data);
      setTerms((ts) => [r.data, ...(ts ?? []).filter((x) => x.id !== r.data.id)]);
      setPhrase("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't add that word. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(term: Term) {
    setError(null);
    try {
      await api("DELETE", `${URL}/${term.id}`);
      setTerms((ts) => (ts ?? []).filter((x) => x.id !== term.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't remove that word. Try again.");
    }
  }

  const form = (
    <View style={{ paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, marginTop: 14 }}>
        New voices with these words come to the queue. They stay up until a moderator decides. Common threats and slurs in English are already covered, so add local words, in any language. All UG moderators share this list.
      </Text>
      <Field label="Word or phrase" value={phrase} onChangeText={(v) => { setPhrase(v); setError(null); }} autoCapitalize="none" autoCorrect={false} returnKeyType="done" maxLength={50} />
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold, marginTop: 16, marginBottom: 8 }}>What is it a sign of?</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {SCREEN_REASONS.map(({ id }) => {
          const on = id === reason;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => { setReason(id); setError(null); }}
              style={{ paddingHorizontal: 14, minHeight: 36, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: on ? t.primary : t.inputBorder, backgroundColor: on ? t.tint : t.bg }}
            >
              <Text style={{ color: on ? t.primary : t.ink, fontSize: 14, fontWeight: font.semibold }}>{reasonLabel(id)}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorBox message={error} />
      <View style={{ marginTop: 16 }}><Button title="Add" onPress={add} loading={busy} disabled={!phrase.trim() || !reason} /></View>
    </View>
  );

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Words to watch" back={<BackButton />} />
      <FlatList
        data={terms ?? []}
        keyExtractor={(x) => x.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={form}
        ListEmptyComponent={terms === null ? <ActivityIndicator style={{ marginTop: 24 }} color={t.primary} /> : <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 24 }}>No words added yet.</Text>}
        renderItem={({ item }) => (
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.semibold }}>{item.phrase}</Text>
              <Text style={{ color: t.muted, fontSize: 13, marginTop: 2 }}>{reasonLabel(item.reason)}</Text>
            </View>
            <Button compact variant="text" title="Remove" onPress={() => remove(item)} />
          </View>
        )}
      />
    </Screen>
  );
}

export default function Page() {
  return <ModeratorsOnly><Words /></ModeratorsOnly>;
}
