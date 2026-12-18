import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { askForPush, dismissPrompt, promptDismissed, pushAvailable, pushPermission } from "../lib/push";
import { font, useTheme } from "../lib/theme";

/** Asks in our own words before the system prompt, which iOS only shows once. Hidden once answered. */
export function PushPrompt() {
  const t = useTheme();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!pushAvailable) return;
    Promise.all([pushPermission(), promptDismissed()]).then(([p, dismissed]) => setShow(p === "ask" && !dismissed)).catch(() => {});
  }, []);

  if (!show) return null;
  const button = (label: string, primary: boolean, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={{ paddingHorizontal: 18, minHeight: 44, justifyContent: "center", borderRadius: 22, backgroundColor: primary ? t.primary : "transparent" }}>
      <Text style={{ color: primary ? t.onPrimary : t.primary, fontSize: 15, fontWeight: font.heavy }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ padding: 16, gap: 6, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: t.surface }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>Know when someone replies</Text>
      <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>Get a notification for replies, mentions and other activity. You choose which ones in Settings.</Text>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
        {button("Turn on", true, () => { askForPush().catch(() => {}).finally(() => setShow(false)); })}
        {button("Not now", false, () => { dismissPrompt().catch(() => {}); setShow(false); })}
      </View>
    </View>
  );
}
