import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Text, TextInput, View, type TextInputInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { OTP_LENGTH } from "@voiceap/shared";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { font, useTheme } from "../../lib/theme";
import { SignedInOnly } from "../../components/Guard";
import { Button, ErrorBox, Screen, StepHeader, Title, s } from "../../components/ui";

function VerifyCode() {
  const t = useTheme();
  const { reload } = useAuth();
  const params = useLocalSearchParams<{ id: string; email: string }>();
  const [verificationId, setVerificationId] = useState(params.id);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(30);
  const input = useRef<TextInputInstance>(null);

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

  // The input stays editable while checking (making it read-only drops focus on iOS); typing is ignored instead.
  const onChange = (text: string) => {
    if (busy) return;
    const digits = text.replace(/\D/g, "").slice(0, OTP_LENGTH);
    setCode(digits);
    if (digits.length === OTP_LENGTH) confirm(digits);
  };

  return (
    <Screen>
      <KeyboardAvoidingView style={s.pad} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <StepHeader step={2} />
        <Title sub={`We sent a ${OTP_LENGTH}-digit code to ${params.email}. It expires in 10 minutes.`}>Check your UG email</Title>

        {/* One transparent input lies over the six boxes: taps land on it directly,
            and paste and email/SMS code autofill keep working. */}
        <View style={{ marginTop: 24 }}>
          <View style={{ flexDirection: "row", gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: OTP_LENGTH }, (_, i) => {
              const active = i === code.length;
              return (
                <View key={i} style={{ flex: 1, height: 58, borderRadius: 12, borderWidth: 2, borderColor: active ? t.primary : t.inputBorder, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
                  <Text style={{ color: t.ink, fontSize: 24, fontWeight: font.heavy }}>{code[i] ?? ""}</Text>
                </View>
              );
            })}
          </View>
          <TextInput
            ref={input}
            value={code}
            onChangeText={onChange}
            autoFocus
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            maxLength={OTP_LENGTH}
            caretHidden
            accessibilityLabel="Verification code"
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, color: "transparent", fontSize: 1 }}
          />
        </View>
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
