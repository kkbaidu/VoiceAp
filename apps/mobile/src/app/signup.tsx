import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { signupSchema } from "@voiceap/shared";
import { useAuth } from "../lib/auth";
import { useForm } from "../lib/forms";
import { useTheme } from "../lib/theme";
import { ApiError } from "../lib/api";
import { BackButton, Button, ErrorBox, Field, Screen, Title } from "../components/ui";

export default function SignUp() {
  const t = useTheme();
  const { signUp } = useAuth();
  const [v, setV] = useState({ displayName: "", handle: "", email: "", password: "" });
  const form = useForm(signupSchema);
  const handleRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const pwRef = useRef<TextInputInstance>(null);
  const set = (k: keyof typeof v) => (text: string) => { form.clear(k); setV((p) => ({ ...p, [k]: text })); };

  const onSubmit = () =>
    form.submit(v, async (data) => {
      try {
        await signUp(data);
        router.replace("/join/email");
      } catch (e) {
        // Put "taken" errors next to the right field.
        if (e instanceof ApiError && e.code === "handle_taken") throw new ApiError(409, e.code, e.message, { handle: e.message });
        if (e instanceof ApiError && e.code === "email_taken") throw new ApiError(409, e.code, e.message, { email: e.message });
        throw e;
      }
    });

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <BackButton />
          <Title sub="You'll post under a name and handle you choose.">Create your account</Title>
          <Field label="Name" value={v.displayName} onChangeText={set("displayName")} error={form.fieldErrors.displayName}
            autoComplete="name" textContentType="name" returnKeyType="next" onSubmitEditing={() => handleRef.current?.focus()} />
          <Field ref={handleRef} label="Handle" value={v.handle} onChangeText={set("handle")} error={form.fieldErrors.handle}
            autoCapitalize="none" autoCorrect={false} placeholder="e.g. ama_k" returnKeyType="next"
            hint={<Text style={{ color: t.muted, fontSize: 13 }}>Letters, numbers and _ only. People will see @{v.handle || "handle"}.</Text>}
            onSubmitEditing={() => emailRef.current?.focus()} />
          <Field ref={emailRef} label="Email for signing in" value={v.email} onChangeText={set("email")} error={form.fieldErrors.email}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" returnKeyType="next"
            hint={<Text style={{ color: t.muted, fontSize: 13 }}>Any email you use. You'll add your UG email next.</Text>}
            onSubmitEditing={() => pwRef.current?.focus()} />
          <Field ref={pwRef} label="Password" value={v.password} onChangeText={set("password")} error={form.fieldErrors.password}
            secureTextEntry autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={onSubmit}
            hint={<Text style={{ color: t.muted, fontSize: 13 }}>At least 10 characters.</Text>} />
          <ErrorBox message={form.error} />
          <Text style={[{ color: t.muted, fontSize: 13, lineHeight: 19, marginTop: 20 }]}>
            By creating an account you agree to follow the VoiceAp UG community rules.
          </Text>
          <View style={{ height: 16 }} />
          <Button title="Continue" onPress={onSubmit} loading={form.busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
