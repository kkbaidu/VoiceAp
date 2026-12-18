import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { OTP_LENGTH } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { CodeInput } from "../../components/CodeInput";
import { SignedInOnly } from "../../components/Guard";
import { Button, ErrorBox, Screen, StepHeader, Title, s } from "../../components/ui";

function VerifyCode() {
  const { reload } = useAuth();
  const params = useLocalSearchParams<{ id: string; email: string }>();
  const [verificationId, setVerificationId] = useState(params.id);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(30);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  async function confirm(value: string) {
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/verifications/${verificationId}/confirm`, { code: value });
      await reload();
      router.replace("/join/rules");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      const res = await api<{ data: { verificationId: string } }>("POST", "/communities/ug/verifications", { method: "email_domain", email: params.email });
      setVerificationId(res.data.verificationId);
      setResendIn(30);
      setCode("");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send a new code.");
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView style={s.pad} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <StepHeader step={2} />
        <Title sub={`We sent a ${OTP_LENGTH}-digit code to ${params.email}. It expires in 10 minutes.`}>Check your UG email</Title>

        <View style={{ marginTop: 24 }}><CodeInput code={code} onChange={setCode} onDone={confirm} busy={busy} label="Verification code" /></View>
        <ErrorBox message={error} />

        <View style={{ marginTop: "auto", gap: 4, paddingTop: 16 }}>
          <Button title="Verify" onPress={() => confirm(code)} loading={busy} disabled={code.length !== OTP_LENGTH} />
          <Button title={resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"} variant="text" onPress={resend} disabled={resendIn > 0} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <SignedInOnly><VerifyCode /></SignedInOnly>;
}
