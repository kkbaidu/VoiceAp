import { Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useFeed } from "../../../lib/useFeed";
import { font, useTheme } from "../../../lib/theme";
import { MembersOnly } from "../../../components/Guard";
import { FeedList } from "../../../components/FeedList";
import { BackButton, Screen } from "../../../components/ui";

/** Quote revoices of one voice, newest first. */
function Quotes() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const feed = useFeed(`/posts/${id}/quotes`);
  return (
    <Screen edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <BackButton />
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Quotes</Text>
      </View>
      <FeedList feed={feed} empty="Nobody has quoted this voice yet." />
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Quotes /></MembersOnly>;
}
