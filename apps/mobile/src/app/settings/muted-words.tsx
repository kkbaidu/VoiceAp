import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { mutedWordSchema } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { PageHeader } from "../../components/ListRow";
import { BackButton, Button, ErrorBox, Field, Screen } from "../../components/ui";

interface Word { id: string; phrase: string; expiresAt: string | null }
const DURATIONS = [
  { days: undefined, label: "Forever" },
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

function MutedWords() {
  const t = useTheme();
  const [words, setWords] = useState<Word[] | null>(null);
  const [phrase, setPhrase] = useState("");
  const [days, setDays] = useState<1 | 7 | 30 | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    api<{ data: Word[] }>("GET", "/me/muted-words").then((r) => setWords(r.data)).catch(() => setWords([]));
  }, []));

  async function add() {
    const parsed = mutedWordSchema.safeParse({ phrase, days });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Enter a word or phrase"); return; }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ data: Word }>("POST", "/me/muted-words", parsed.data);
      setWords((ws) => [r.data, ...(ws ?? []).filter((w) => w.id !== r.data.id)]);
      setPhrase("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't add that word. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(w: Word) {
    setWords((ws) => (ws ?? []).filter((x) => x.id !== w.id));
    await api("DELETE", `/me/muted-words/${w.id}`).catch(() => setWords((ws) => [w, ...(ws ?? [])]));
  }

  const form = (
    <View style={{ paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, marginTop: 14 }}>
        Voices containing these words or hashtags won't show in your Home and hashtag feeds. Matching ignores capital letters and only matches whole words.
      </Text>
      <Field label="Word, phrase or #hashtag" value={phrase} onChangeText={(v) => { setPhrase(v); setError(null); }} autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={add} maxLength={50} />
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold, marginTop: 16, marginBottom: 8 }}>For how long?</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {DURATIONS.map((d) => {
          const on = d.days === days;
          return (
            <Pressable
              key={d.label}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setDays(d.days)}
              style={{ paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: "center", borderWidth: 1, borderColor: on ? t.primary : t.inputBorder, backgroundColor: on ? t.tint : t.bg }}
            >
              <Text style={{ color: on ? t.primary : t.ink, fontSize: 14, fontWeight: font.semibold }}>{d.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorBox message={error} />
      <View style={{ marginTop: 16 }}><Button title="Mute" onPress={add} loading={busy} disabled={!phrase.trim()} /></View>
    </View>
  );

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Muted words" back={<BackButton />} />
      <FlatList
        data={words ?? []}
        keyExtractor={(w) => w.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={form}
        ListEmptyComponent={words === null ? <ActivityIndicator style={{ marginTop: 24 }} color={t.primary} /> : <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 24 }}>No muted words yet.</Text>}
        renderItem={({ item }) => (
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.semibold }}>{item.phrase}</Text>
              <Text style={{ color: t.muted, fontSize: 13, marginTop: 2 }}>
                {item.expiresAt ? `Until ${new Date(item.expiresAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Forever"}
              </Text>
            </View>
            <Button compact variant="text" title="Remove" onPress={() => remove(item)} />
          </View>
        )}
      />
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><MutedWords /></MembersOnly>;
}
