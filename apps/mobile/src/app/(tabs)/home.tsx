import { useCallback, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { initialWindowMetrics } from "react-native-safe-area-context";
import { useAuth } from "../../lib/auth";
import { lastPostedAt, useFeed } from "../../lib/useFeed";
import { font, useTheme } from "../../lib/theme";
import { FeedList } from "../../components/FeedList";
import { Avatar, Screen } from "../../components/ui";
import { Icon } from "../../components/Icon";

type Tab = "for-you" | "latest" | "following";
const TABS: [Tab, string][] = [["for-you", "For you"], ["latest", "Latest"], ["following", "Following"]];
const EMPTY: Record<Tab, string> = {
  "for-you": "No voices yet. Be the first to say something to UG.",
  latest: "No voices yet. Be the first to say something to UG.",
  following: "Voices from people you follow show up here. Tap a name to visit their profile and follow them.",
};
/** Coming back to For you keeps your place, unless you've been away a while or just posted. */
const STALE_MS = 10 * 60_000;

// Screen content runs under the native tab bar and no hook reports its height,
// so keep + above it: device bottom inset (home indicator) + standard bar height + a gap.
const TAB_BAR_HEIGHT = Platform.OS === "ios" ? 49 : 80;
const FAB_BOTTOM = (initialWindowMetrics?.insets.bottom ?? 0) + TAB_BAR_HEIGHT + 16;

function Home() {
  const t = useTheme();
  const { me } = useAuth();
  const [tab, setTab] = useState<Tab>("for-you");
  const feed = useFeed(`/communities/ug/timeline/${tab}`);

  // Coming back (from Compose, a voice or another tab) brings in what's new. For you would also reshuffle,
  // so it only does that when there's a reason to. Opening a tab loads it anyway (useFeed).
  const { refresh } = feed;
  const loaded = useRef({ tab, at: Date.now() });
  useFocusEffect(useCallback(() => {
    const last = loaded.current;
    const opening = last.tab !== tab;
    const keep = tab === "for-you" && lastPostedAt() < last.at && Date.now() - last.at < STALE_MS;
    if (opening || !keep) loaded.current = { tab, at: Date.now() };
    if (!opening && !keep) refresh();
  }, [tab])); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen edges={["top"]}>
      <View style={{ paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 52 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPress={() => router.navigate("/me")}>
          {me ? <Avatar name={me.displayName} seed={me.id} url={me.avatarUrl} size={36} /> : null}
        </Pressable>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>
          VoiceAp <Text style={{ color: t.gold }}>UG</Text>
        </Text>
        <View style={{ width: 36 }} />
      </View>

      <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: t.line }}>
        {TABS.map(([key, label]) => {
          const on = tab === key;
          return (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(key)} style={{ flex: 1, alignItems: "center", paddingTop: 14 }}>
              <Text style={{ color: on ? t.ink : t.muted, fontSize: 15, fontWeight: on ? font.heavy : font.semibold }}>
                {label}
              </Text>
              <View style={{ width: 56, height: 4, borderRadius: 4, marginTop: 11, backgroundColor: on ? t.primary : "transparent" }} />
            </Pressable>
          );
        })}
      </View>

      <FeedList
        feed={feed}
        empty={EMPTY[tab]}
      />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Write a voice"
        onPress={() => router.push("/compose")}
        style={({ pressed }) => ({
          position: "absolute", right: 18, bottom: FAB_BOTTOM, width: 58, height: 58, borderRadius: 29,
          backgroundColor: t.primary, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.85 : 1,
          shadowColor: "#2F4A75", shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 8 }, elevation: 6,
        })}
      >
        <Icon name="plus" size={26} color={t.onPrimary} />
      </Pressable>
    </Screen>
  );
}

export default Home;
