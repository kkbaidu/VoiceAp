import { useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { ACCOUNT_GRACE_DAYS, deleteAccountSchema } from "@voiceap/shared";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useForm } from "../../lib/forms";
import { useTheme } from "../../lib/theme";
import { SignedInOnly } from "../../components/Guard";
import { PageHeader } from "../../components/ListRow";
import { BackButton, Button, ErrorBox, Field, Screen } from "../../components/ui";

const FACTS = [
  "Your profile, voices and photos disappear for everyone straight away, and you're signed out on every phone.",
  `For ${ACCOUNT_GRACE_DAYS} days you can change your mind: just sign in again.`,
  "After that everything is erased for good, including your likes, bookmarks and UG verification.",
  "Reports you sent stay with the moderators, without your name. If you're banned or suspended, that still applies to your UG email.",
];

function DeleteAccount() {
  const t = useTheme();
  const { me, signOut } = useAuth();
  const [password, setPassword] = useState("");
  const form = useForm(deleteAccountSchema);

  const onSubmit = () =>
    form.submit({ password }, async (data) => {
      const res = await api<{ data: { erasedAt: string } }>("POST", "/me/delete", data);
      const date = new Date(res.data.erasedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
      await signOut();
      Alert.alert("Your account is deleted", `Sign in before ${date} if you change your mind.`);
    });

  return (
    <Screen>
      <PageHeader title="Delete account" back={<BackButton />} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
          <Text style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>This deletes @{me?.handle}. Here's what happens:</Text>
          {FACTS.map((f) => (
            <View key={f} style={{ flexDirection: "row", gap: 10 }}>
              <Text accessible={false} style={{ color: t.muted, fontSize: 16, lineHeight: 23 }}>•</Text>
              <Text style={{ flex: 1, color: t.ink, fontSize: 16, lineHeight: 23 }}>{f}</Text>
            </View>
          ))}
          <Button title="Download your data first" variant="text" onPress={() => router.push("/settings/download-data")} />
          <Field label="Your password" value={password} onChangeText={(v) => { form.clear("password"); setPassword(v); }} error={form.fieldErrors.password}
            secureTextEntry autoComplete="current-password" textContentType="password" />
          <ErrorBox message={form.error} />
          <Button title="Delete my account" variant="danger" onPress={onSubmit} loading={form.busy} disabled={!password} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <SignedInOnly><DeleteAccount /></SignedInOnly>;
}
