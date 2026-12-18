import { Text, View } from "react-native";
import { useFeed } from "../lib/useFeed";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { FeedList } from "../components/FeedList";
import { BackButton, Screen } from "../components/ui";

/** Voices you saved. Only you can see this list. */
function Bookmarks() {
  const t = useTheme();
  const feed = useFeed("/me/bookmarks");
  return (
    <Screen edges={["top"]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, height: 52, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <BackButton />
        <View>
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Bookmarks</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>Only you can see these</Text>
        </View>
      </View>
      <FeedList feed={feed} empty="Tap the bookmark on any voice to save it here." />
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Bookmarks /></MembersOnly>;
}
