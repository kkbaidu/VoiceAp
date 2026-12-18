import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, Linking, ScrollView, Switch, Text, View } from "react-native";
import type { NotificationPrefs } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { askForPush, pushAvailable, pushPermission, type PushPermission } from "../../lib/push";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { PageHeader, SectionTitle } from "../../components/ListRow";
import { BackButton, Button, ErrorBox, Screen } from "../../components/ui";

const KINDS: [keyof NotificationPrefs, string][] = [
  ["replies", "Replies"], ["mentions", "Mentions"], ["quotes", "Quotes"],
  ["revoices", "Revoices"], ["likes", "Likes"], ["follows", "New followers"],
];

function NotificationSettings() {
  const t = useTheme();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api<{ data: NotificationPrefs }>("GET", "/me/notification-prefs").then((r) => setPrefs(r.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load your settings."));
  }, []);
  useEffect(load, [load]);

  // They may come back from the phone's Settings having changed it there.
  useEffect(() => {
    const check = () => { pushPermission().then(setPermission).catch(() => {}); };
    check();
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, []);

  async function change(key: keyof NotificationPrefs, value: boolean) {
    setError(null);
    setPrefs((p) => p && { ...p, [key]: value });
    try {
      await api("PATCH", "/me/notification-prefs", { [key]: value });
    } catch (e) {
      setPrefs((p) => p && { ...p, [key]: !value });
      setError(e instanceof ApiError ? e.message : "Couldn't save that. Try again.");
    }
  }

  const row = (key: keyof NotificationPrefs, label: string, detail?: string) => (
    <View key={key} style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.semibold }}>{label}</Text>
        {detail ? <Text style={{ color: t.muted, fontSize: 14, marginTop: 2 }}>{detail}</Text> : null}
      </View>
      <Switch accessibilityLabel={label} accessibilityHint={detail} value={prefs![key]} onValueChange={(v) => change(key, v)} trackColor={{ true: t.primary }} />
    </View>
  );

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Notifications" back={<BackButton />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {pushAvailable && permission && permission !== "on" ? (
          <View style={{ padding: 16, gap: 12, borderBottomWidth: 1, borderBottomColor: t.line, backgroundColor: t.surface }}>
            <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>
              {permission === "ask" ? "Notifications are off on this phone." : "Notifications are off for VoiceAp in your phone's settings."}
            </Text>
            <Button title={permission === "ask" ? "Turn on" : "Open phone settings"}
              onPress={() => { permission === "ask" ? askForPush().then(setPermission).catch(() => {}) : Linking.openSettings(); }} />
          </View>
        ) : null}
        {error ? <View style={{ paddingHorizontal: 16 }}><ErrorBox message={error} /></View> : null}
        {prefs ? (
          <>
            <SectionTitle>Notify me about</SectionTitle>
            {KINDS.map(([key, label]) => row(key, label))}
            <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, padding: 16 }}>
              You always get notices from moderators. Everything still shows in the Notifications tab, even when it's off here.
            </Text>
            <SectionTitle>Privacy</SectionTitle>
            {row("previews", "Show voice text", "Anyone who sees your lock screen can read it")}
          </>
        ) : error ? <View style={{ padding: 16 }}><Button title="Try again" variant="outline" onPress={load} /></View>
          : <ActivityIndicator style={{ marginTop: 40 }} color={t.primary} />}
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><NotificationSettings /></MembersOnly>;
}
