import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { loginSchema } from "@voiceap/shared";
import { nextStep, useAuth } from "../lib/auth";
import { useForm } from "../lib/forms";
import { signInOrRestore } from "../lib/restore";
import { BackButton, Button, ErrorBox, Field, Screen, Title } from "../components/ui";

export default function Login() {
  const auth = useAuth();
  const [v, setV] = useState({ email: "", password: "" });
  const form = useForm(loginSchema);
  const pwRef = useRef<TextInputInstance>(null);

  const onSubmit = () =>
    form.submit(v, async (data) => {
      if (await signInOrRestore(auth, data)) router.replace("/"); // the welcome screen forwards to the right step
    });

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <BackButton />
          <Title>Welcome back</Title>
          <Field label="Email" value={v.email} onChangeText={(email) => { form.clear("email"); setV((p) => ({ ...p, email })); }} error={form.fieldErrors.email}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="username" returnKeyType="next"
            onSubmitEditing={() => pwRef.current?.focus()} />
          <Field ref={pwRef} label="Password" value={v.password} onChangeText={(password) => { form.clear("password"); setV((p) => ({ ...p, password })); }}
            error={form.fieldErrors.password} secureTextEntry autoComplete="current-password" textContentType="password"
            returnKeyType="go" onSubmitEditing={onSubmit} />
          <ErrorBox message={form.error} />
          <View style={{ height: 20 }} />
          <Button title="Sign in" onPress={onSubmit} loading={form.busy} />
          <Button title="Forgot password?" variant="text" onPress={() => router.push({ pathname: "/forgot-password", params: { email: v.email.trim() } })} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
