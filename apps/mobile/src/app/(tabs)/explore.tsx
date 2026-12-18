import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { font, useTheme } from "../../lib/theme";
import { Icon } from "../../components/Icon";
import { Button, Loading, Screen } from "../../components/ui";

interface Trend { rank: number; tag: string; display: string; authors: number; posts: number; context: string }
interface Popular { tag: string; display: string; authors: number; posts: number }

const voices = (n: number) => `${n} ${n === 1 ? "voice" : "voices"}`;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** Explore (design: Explore). Trends are per community: what UG is talking about right now. */
export default function Explore() {
  const t = useTheme();
  const [data, setData] = useState<{ trending: Trend[]; popular: Popular[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ data: { trending: Trend[]; popular: Popular[] } }>("GET", "/communities/ug/trends");
      setData(r.data);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't load trends.");
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!data && !error) return <Loading />;

  const Row = ({ tag, display, top, bottom, label }: { tag: string; display: string; top: string; bottom: string; label: string }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(`/tag/${tag}`)}
      style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: pressed ? t.surface : t.bg })}
    >
      <Text style={{ color: t.muted, fontSize: 13 }}>{top}</Text>
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy, marginTop: 2 }}>#{display}</Text>
      <Text style={{ color: t.muted, fontSize: 13, marginTop: 2 }}>{bottom}</Text>
    </Pressable>
  );

  return (
    <Screen edges={["top"]}>
      <View style={{ paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <View style={{ height: 52, justifyContent: "center" }}>
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Explore</Text>
        </View>
        <Pressable
          accessibilityRole="search"
          accessibilityLabel="Search UG"
          onPress={() => router.push("/search")}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: t.surface, opacity: pressed ? 0.7 : 1 })}
        >
          <Icon name="search" size={16} color={t.muted} />
          <Text style={{ color: t.muted, fontSize: 16 }}>Search UG</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        {error ? (
          <View style={{ padding: 24, gap: 12 }}>
            <Text style={{ color: t.muted, textAlign: "center" }}>{error}</Text>
            <Button title="Try again" variant="outline" onPress={load} />
          </View>
        ) : null}

        {data ? (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 }}>
              <Icon name="trending" size={18} color={t.gold} />
              <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: font.heavy }}>Trending in UG</Text>
            </View>
            {data.trending.length === 0 ? (
              <Text style={{ color: t.muted, fontSize: 15, lineHeight: 22, paddingHorizontal: 16, paddingBottom: 12 }}>
                Nothing is trending right now. A hashtag trends when at least 5 different people use it within an hour, more than usual for that time of day.
              </Text>
            ) : (
              data.trending.map((tr) => (
                <Row key={tr.tag} tag={tr.tag} display={tr.display}
                  top={`${tr.rank} · ${tr.context}`} bottom={`${voices(tr.posts)} from ${people(tr.authors)} in the last hour`}
                  label={`Number ${tr.rank} trending: #${tr.display}, ${voices(tr.posts)} from ${people(tr.authors)} in the last hour`} />
              ))
            )}

            {data.popular.length > 0 ? (
              <>
                <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: font.heavy, paddingHorizontal: 16, paddingTop: 24, paddingBottom: 6 }}>
                  Popular this week
                </Text>
                {data.popular.map((p) => (
                  <Row key={p.tag} tag={p.tag} display={p.display} top="Popular in UG" bottom={`${voices(p.posts)} from ${people(p.authors)} this week`}
                    label={`#${p.display}, ${voices(p.posts)} from ${people(p.authors)} this week`} />
                ))}
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
