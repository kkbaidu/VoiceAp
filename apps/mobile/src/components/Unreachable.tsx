import { Text, View } from "react-native";
import { useAuth } from "../lib/auth";
import { font, useTheme } from "../lib/theme";
import { Button, Screen } from "./ui";

/** The app opened but couldn't reach the server. The person is still signed in. */
export function Unreachable() {
  const t = useTheme();
  const auth = useAuth();
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 14 }}>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 24, fontWeight: font.heavy }}>Can't reach VoiceAp</Text>
        <Text style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>Check your connection and try again. You're still signed in.</Text>
        <Button title="Try again" onPress={auth.restore} />
      </View>
    </Screen>
  );
}
