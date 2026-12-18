import { useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { PageHeader } from "../../components/ListRow";
import { BackButton, ErrorBox, Screen } from "../../components/ui";

function SharingSettings() {
  const t = useTheme();
  const { me, reload } = useAuth();
  const [pending, setPending] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(value: boolean) {
    setError(null);
    setPending(value);
    try {
      await api("PATCH", "/me/profile", { allowSharing: value });
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save that. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Sharing" back={<BackButton />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {error ? <View style={{ paddingHorizontal: 16 }}><ErrorBox message={error} /></View> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: font.semibold }}>Let people share my voices by link</Text>
          <Switch accessibilityLabel="Let people share my voices by link" disabled={pending !== null} value={pending ?? me?.allowSharing ?? false} onValueChange={change} trackColor={{ true: t.primary }} />
        </View>
        <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, padding: 16 }}>
          Anyone with a link can read that one voice, with your name and photo, even if they aren't a UG member. They can't see replies or anything else you post.{"\n\n"}
          When this is on, you can still keep a voice to members as you write it. When it's off, links already sent stop working.
        </Text>
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><SharingSettings /></MembersOnly>;
}
