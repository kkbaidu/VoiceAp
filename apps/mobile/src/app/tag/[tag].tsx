import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFeed } from "../../lib/useFeed";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { FeedList } from "../../components/FeedList";
import { BackButton, Screen } from "../../components/ui";

/** Voices with one hashtag, newest first. */
function TagFeed() {
  const t = useTheme();
  const { tag } = useLocalSearchParams<{ tag: string }>();
  const feed = useFeed(`/communities/ug/hashtags/${encodeURIComponent(tag)}/posts`);
  // The feed response carries the tag's preferred spelling, e.g. "VoltaHall".
  const display = (feed.meta.hashtag as { display?: string } | undefined)?.display ?? tag;

  return (
    <Screen edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <BackButton />
        <Text accessibilityRole="header" numberOfLines={1} style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy, flex: 1 }}>#{display}</Text>
      </View>
      <FeedList feed={feed} empty={`No voices with #${display} yet.`} />
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><TagFeed /></MembersOnly>;
}
