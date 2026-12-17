import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Redirect, router } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { font, useTheme } from "../../lib/theme";
import { SignedInOnly } from "../../components/Guard";
import { Button, ErrorBox, Loading, Screen, StepHeader, Title } from "../../components/ui";

interface Rule { position: number; title: string; body: string }

function Rules() {
  const t = useTheme();
  const { ug, reload } = useAuth();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ data: { rules: Rule[] } }>("GET", "/communities/ug")
      .then((r) => setRules(r.data.rules))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load the rules."));
  }, []);

  if (!ug) return <Redirect href="/join/email" />;
  if (!rules && !error) return <Loading />;

  async function accept() {
    setBusy(true);
    try {
      await api("POST", "/communities/ug/rules/accept");
      await reload();
      router.replace("/home");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ paddingHorizontal: 24 }}>
        <StepHeader step={3} back={false} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }}>
        <Title sub="These keep VoiceAp UG a place where people can speak up.">You're in. One last thing.</Title>
        {rules?.map((r) => (
          <View key={r.position} style={{ flexDirection: "row", gap: 14, marginTop: 18 }}>
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: t.note, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: t.noteInk, fontWeight: font.heavy, fontSize: 13 }}>{r.position}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>{r.title}</Text>
              <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, marginTop: 2 }}>{r.body}</Text>
            </View>
          </View>
        ))}
        <ErrorBox message={error} />
      </ScrollView>
      <View style={{ paddingHorizontal: 24, paddingTop: 8, paddingBottom: 8, borderTopWidth: 1, borderTopColor: t.line }}>
        <Button title="I agree, take me in" onPress={accept} loading={busy} />
      </View>
    </Screen>
  );
}

export default function Page() {
  return <SignedInOnly><Rules /></SignedInOnly>;
}
