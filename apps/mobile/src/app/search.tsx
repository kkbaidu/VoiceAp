import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { SEARCH_MIN_LENGTH, type Affiliation } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import type { PersonLite } from "../lib/types";
import { useFeed } from "../lib/useFeed";
import { font, useTheme } from "../lib/theme";
import { FeedList } from "../components/FeedList";
import { MembersOnly } from "../components/Guard";
import { Icon } from "../components/Icon";
import { Avatar, BackButton, Badge, Button, Screen } from "../components/ui";

type Tab = "posts" | "users" | "hashtags";
const TABS: { key: Tab; label: string }[] = [
  { key: "posts", label: "Voices" },
  { key: "users", label: "People" },
  { key: "hashtags", label: "Hashtags" },
];
/** Wait for a pause in typing before searching. */
const DEBOUNCE_MS = 300;

interface Person extends PersonLite { bio: string | null; affiliation: Affiliation | null }
interface Tag { tag: string; display: string; posts: number; authors: number }

const path = (type: Tab, q: string) => `/communities/ug/search?type=${type}&q=${encodeURIComponent(q)}`;

function VoiceResults({ q }: { q: string }) {
  const feed = useFeed(path("posts", q));
  return <FeedList feed={feed} empty={`No voices match "${q}".`} />;
}

/** People or hashtags: one short ranked list, so no paging. */
function ListResults<T>({ type, q, empty, keyOf, row }: { type: Tab; q: string; empty: string; keyOf: (x: T) => string; row: (x: T) => React.ReactElement }) {
  const t = useTheme();
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setError(null);
    api<{ data: T[] }>("GET", path(type, q))
      .then((r) => { if (current) setRows(r.data); })
      .catch((e) => { if (current) setError(e instanceof ApiError ? e.message : "Couldn't search."); });
    return () => { current = false; };
  }, [type, q, attempt]);

  return (
    <FlatList
      data={rows ?? []}
      keyExtractor={keyOf}
      renderItem={({ item }) => row(item)}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingBottom: 48 }}
      ListEmptyComponent={
        error ? (
          <View style={{ padding: 24, gap: 12 }}>
            <Text style={{ color: t.muted, fontSize: 15, textAlign: "center" }}>{error}</Text>
            <Button title="Try again" variant="outline" onPress={() => setAttempt((n) => n + 1)} />
          </View>
        ) : rows === null ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />
        ) : (
          <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 32, lineHeight: 22 }}>{empty}</Text>
        )
      }
    />
  );
}

function PersonRow({ p }: { p: Person }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${p.displayName}, ${p.affiliation ?? "member"}, @${p.handle}`}
      onPress={() => router.push(`/profile/${p.handle}`)}
      style={({ pressed }) => ({ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
    >
      <Avatar name={p.displayName} seed={p.id} url={p.avatarUrl} size={42} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy, flexShrink: 1 }}>{p.displayName}</Text>
          <Badge affiliation={p.affiliation} />
        </View>
        <Text numberOfLines={1} style={{ color: t.muted, fontSize: 14 }}>@{p.handle}</Text>
        {p.bio ? <Text numberOfLines={2} style={{ color: t.ink, fontSize: 14, lineHeight: 20, marginTop: 2 }}>{p.bio}</Text> : null}
      </View>
    </Pressable>
  );
}

function TagRow({ h }: { h: Tag }) {
  const t = useTheme();
  const count = `${h.posts} ${h.posts === 1 ? "voice" : "voices"} from ${h.authors} ${h.authors === 1 ? "person" : "people"}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`#${h.display}, ${count}`}
      onPress={() => router.push(`/tag/${h.tag}`)}
      style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
    >
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>#{h.display}</Text>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 2 }}>{count}</Text>
    </Pressable>
  );
}

/** Search UG's voices, people and hashtags. Opened from the search bar in Explore. */
function Search() {
  const t = useTheme();
  const params = useLocalSearchParams<{ q?: string }>();
  const [text, setText] = useState(params.q ?? "");
  const [q, setQ] = useState(text.trim());
  const [tab, setTab] = useState<Tab>("posts");

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const ready = q.length >= SEARCH_MIN_LENGTH;

  return (
    <Screen edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 56 }}>
        <BackButton />
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingLeft: 14, borderRadius: 22, backgroundColor: t.surface }}>
          <Icon name="search" size={16} color={t.muted} />
          <TextInput
            accessibilityLabel="Search UG"
            placeholder="Search UG"
            placeholderTextColor={t.muted}
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => setQ(text.trim())}
            autoFocus={!params.q}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            maxLength={80}
            style={{ flex: 1, height: 44, color: t.ink, fontSize: 16 }}
          />
          {text ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => { setText(""); setQ(""); }} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" size={14} color={t.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: t.line }}>
        {TABS.map(({ key, label }) => {
          const on = tab === key;
          return (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(key)} style={{ flex: 1, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: on ? t.ink : t.muted, fontSize: 15, fontWeight: on ? font.heavy : "500" }}>{label}</Text>
              <View style={{ position: "absolute", bottom: 0, height: 3, width: 52, borderRadius: 2, backgroundColor: on ? t.primary : "transparent" }} />
            </Pressable>
          );
        })}
      </View>

      {/* Keyed by search, so a slow answer to an earlier one can never replace the current results. */}
      {!ready ? (
        <Text style={{ color: t.muted, fontSize: 15, lineHeight: 22, textAlign: "center", padding: 32 }}>
          Find voices, people and hashtags in the UG community.
        </Text>
      ) : tab === "posts" ? (
        <VoiceResults key={q} q={q} />
      ) : tab === "users" ? (
        <ListResults<Person> key={`u:${q}`} type="users" q={q} empty={`No one in UG matches "${q}".`} keyOf={(p) => p.id} row={(p) => <PersonRow p={p} />} />
      ) : (
        <ListResults<Tag> key={`h:${q}`} type="hashtags" q={q} empty={`No hashtags match "${q}".`} keyOf={(h) => h.tag} row={(h) => <TagRow h={h} />} />
      )}
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Search /></MembersOnly>;
}
