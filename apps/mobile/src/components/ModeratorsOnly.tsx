import { useCallback, useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { OTP_LENGTH } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTheme } from "../lib/theme";
import { CodeInput } from "./CodeInput";
import { MembersOnly } from "./Guard";
import { PageHeader } from "./ListRow";
import { BackButton, Button, ErrorBox, Loading, Screen, Title, s } from "./ui";

/** Moderator screens. The first time on a phone, they ask for a code from the moderator's UG email (ADR-0022). */
export function ModeratorsOnly({ children }: { children: ReactNode }) {
  return <MembersOnly><Confirmed>{children}</Confirmed></MembersOnly>;
}

function Confirmed({ children }: { children: ReactNode }) {
  const t = useTheme();
  const { moderatorConfirmed, setModeratorConfirmed } = useAuth();
  const [sendTo, setSendTo] = useState<string | null | undefined>();
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(() => {
    setError(null);
    api<{ data: { needed: boolean; sendTo: string | null } }>("GET", "/me/moderator-code")
      .then(({ data }) => (data.needed ? setSendTo(data.sendTo) : setModeratorConfirmed()))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Something went wrong. Try again."));
  }, [setModeratorConfirmed]);
  useEffect(() => { if (!moderatorConfirmed) check(); }, [moderatorConfirmed, check]);

  if (moderatorConfirmed) return children;
  if (error) {
    return (
      <Screen>
        <PageHeader title="Moderation" back={<BackButton />} />
        <View style={{ padding: 24, gap: 16 }}>
          <Text style={{ color: t.muted, fontSize: 15, textAlign: "center" }}>{error}</Text>
          <Button variant="outline" title="Try again" onPress={check} />
        </View>
      </Screen>
    );
  }
  if (sendTo === undefined) return <Loading />;
  return <ConfirmPhone sendTo={sendTo} onDone={setModeratorConfirmed} />;
}

function ConfirmPhone({ sendTo, onDone }: { sendTo: string | null; onDone: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/me/moderator-code");
      setSent(true);
      setCode("");
      setResendIn(30);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send the code. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm(value: string) {
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/me/moderator-code/confirm", { code: value });
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
      setCode("");
      setBusy(false);
    }
  }

  return (
    <Screen>
      <PageHeader title="Moderation" back={<BackButton />} />
      <KeyboardAvoidingView style={s.pad} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Title sub={!sendTo ? "Moderator tools need a verified UG email, because we send a code there. Ask the VoiceAp team for help."
          : sent ? `We sent a ${OTP_LENGTH}-digit code to ${sendTo}. It expires in 10 minutes.`
          : `Moderator tools show private reports, so we check it's really you. We'll send a code to ${sendTo}. You'll only need it once on this phone, until you sign out.`}>
          {sent ? "Check your UG email" : "Confirm this phone"}
        </Title>
        {sent ? <View style={{ marginTop: 24 }}><CodeInput code={code} onChange={setCode} onDone={confirm} busy={busy} label="Moderator code" /></View> : null}
        <ErrorBox message={error} />
        {sendTo ? (
          <View style={{ marginTop: "auto", gap: 4, paddingTop: 16 }}>
            {sent ? (
              <>
                <Button title="Continue" onPress={() => confirm(code)} loading={busy} disabled={code.length !== OTP_LENGTH} />
                <Button title={resendIn > 0 ? `Send a new code in ${resendIn}s` : "Send a new code"} variant="text" onPress={send} disabled={busy || resendIn > 0} />
              </>
            ) : <Button title="Send code" onPress={send} loading={busy} />}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Screen>
  );
}
