import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View, type TextInputInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { OTP_LENGTH, forgotPasswordSchema, resetPasswordSchema } from "@voiceap/shared";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useForm } from "../lib/forms";
import { signInOrRestore } from "../lib/restore";
import { BackButton, Button, ErrorBox, Field, Screen, Title } from "../components/ui";

/** Two steps on one screen: ask for a code, then enter it with the new password. */
export default function ForgotPassword() {
  const auth = useAuth();
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [resendIn, setResendIn] = useState(0);
  const ask = useForm(forgotPasswordSchema);
  const reset = useForm(resetPasswordSchema);
  const pwRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const send = () =>
    ask.submit({ email }, async (data) => {
      await api("POST", "/auth/password/forgot", data);
      setSentTo(data.email);
      setCode("");
      setResendIn(30);
    });

  const save = () =>
    reset.submit({ email: sentTo, code, password }, async (data) => {
      await api("POST", "/auth/password/reset", data);
      // The password is changed now, so whatever happens next, they can sign in with it.
      const signedIn = await signInOrRestore(auth, { email: data.email, password: data.password }).catch(() => false);
      router.replace(signedIn ? "/" : "/login");
    });

  return (
    <Screen>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
          <BackButton />
          {sentTo === null ? (
            <>
              <Title sub="Enter the email you sign in with. We'll send you a code to choose a new password.">Forgot your password?</Title>
              <Field label="Email" value={email} onChangeText={(v) => { ask.clear("email"); setEmail(v); }} error={ask.fieldErrors.email}
                autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" textContentType="username"
                returnKeyType="send" onSubmitEditing={send} />
              <ErrorBox message={ask.error} />
              <View style={{ height: 20 }} />
              <Button title="Send code" onPress={send} loading={ask.busy} />
            </>
          ) : (
            <>
              <Title sub={`If ${sentTo} has an account, we sent it a ${OTP_LENGTH}-digit code. It expires in 10 minutes.`}>Choose a new password</Title>
              <Field label="Code" value={code} onChangeText={(v) => { reset.clear("code"); setCode(v.replace(/\D/g, "").slice(0, OTP_LENGTH)); }}
                error={reset.fieldErrors.code} autoFocus keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" />
              <Field ref={pwRef} label="New password" value={password} onChangeText={(v) => { reset.clear("password"); setPassword(v); }}
                error={reset.fieldErrors.password} secureTextEntry autoComplete="new-password" textContentType="newPassword"
                placeholder="At least 10 characters" returnKeyType="go" onSubmitEditing={save} />
              <ErrorBox message={reset.error ?? ask.error} />
              <View style={{ height: 20 }} />
              <Button title="Save and sign in" onPress={save} loading={reset.busy} />
              <Button title={resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"} variant="text" onPress={send} disabled={resendIn > 0 || ask.busy} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
