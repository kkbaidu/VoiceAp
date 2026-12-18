import { ScrollView, Text } from "react-native";
import { router } from "expo-router";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { SupportContacts } from "../components/Support";
import { Button, Screen } from "../components/ui";

/** Shown after posting a voice that suggests someone is struggling. It offers help and never scolds (docs/08 §2.4). */
function Support() {
  const t = useTheme();
  const text = { color: t.ink, fontSize: 16, lineHeight: 24 } as const;
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 32, gap: 16 }}>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 26, lineHeight: 32, fontWeight: font.heavy }}>Are you OK?</Text>
        <Text style={text}>
          Your voice is posted. Something in it made us want to check on you. If we misread it, you can close this.
        </Text>
        <Text style={text}>
          If you're thinking about hurting yourself, you don't have to handle it alone. Talk to someone you trust now: a friend, family, or your hall tutor.
        </Text>
        <Text style={text}>If you or someone else is in danger right now, call for help or go to the nearest hospital.</Text>
        <SupportContacts />
        <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20 }}>
          You're not in trouble. We've also asked a UG moderator to look at your voice, in case you need help.
        </Text>
        <Button title="Close" onPress={() => router.back()} />
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Support /></MembersOnly>;
}
