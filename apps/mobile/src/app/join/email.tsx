import { useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { router } from "expo-router";
import { startVerificationSchema } from "@voiceap/shared";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useForm } from "../../lib/forms";
import { font, useTheme } from "../../lib/theme";
import { SignedInOnly } from "../../components/Guard";
import { Button, ErrorBox, Field, Note, Screen, StepHeader, Title, s } from "../../components/ui";

/** UG email domains, for instant feedback only. The server makes the real decision. */
function recognise(email: string): "student" | "staff" | null {
  const domain = email.trim().toLowerCase().split("@")[1];
  if (domain === "st.ug.edu.gh") return "student";
  if (domain === "ug.edu.gh") return "staff";
  return null;
}

function VerifyEmail() {
  const t = useTheme();
  const { signOut } = useAuth();
  const [email, setEmail] = useState("");
  const form = useForm(startVerificationSchema);
  const kind = recognise(email);
  const typedDomain = email.includes("@") && email.split("@")[1]!.includes(".");

  const onSubmit = () =>
    form.submit({ method: "email_domain", email }, async (data) => {
      const res = await api<{ data: { verificationId: string; email: string } }>("POST", "/communities/ug/verifications", data);
      router.push({ pathname: "/join/code", params: { id: res.data.verificationId, email: res.data.email } });
    });

  return (
    <Screen>
      <KeyboardAvoidingView style={s.pad} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <StepHeader step={1} back={false} />
        <Title sub="Everyone on VoiceAp UG has proved they belong to the University of Ghana.">Find your community</Title>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderWidth: 2, borderColor: t.primary, borderRadius: 16, backgroundColor: t.tint, marginTop: 16 }}>
          <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: "#2F4A75", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#B79A64", fontWeight: font.heavy, fontSize: 17 }}>UG</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>University of Ghana</Text>
            <Text style={{ color: t.muted, fontSize: 14 }}>Join with a UG student or staff email</Text>
          </View>
        </View>

        <Field
          label="Your UG email" value={email} onChangeText={(text) => { form.clear("email"); setEmail(text); }}
          error={form.fieldErrors.email}
          placeholder="name@st.ug.edu.gh" autoCapitalize="none" autoCorrect={false} autoComplete="email"
          keyboardType="email-address" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={onSubmit}
          hint={kind ? (
            <Text style={{ color: t.success, fontSize: 14, fontWeight: font.semibold }}>✓ {kind === "student" ? "Student" : "Staff"} email recognised</Text>
          ) : typedDomain ? (
            <Text style={{ color: t.muted, fontSize: 14 }}>Use an email ending in @st.ug.edu.gh or @ug.edu.gh</Text>
          ) : null}
        />
        <Note>We'll send a 6-digit code to this address. Other people never see your email, and you post under the handle you chose.</Note>
        <ErrorBox message={form.error} />

        <View style={{ marginTop: "auto", gap: 4, paddingTop: 16 }}>
          <Button title="Send code" onPress={onSubmit} loading={form.busy} />
          <Button title="Sign out" variant="text" onPress={signOut} />
          <Button title="Delete account" variant="text" onPress={() => router.push("/settings/delete-account")} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <SignedInOnly><VerifyEmail /></SignedInOnly>;
}
