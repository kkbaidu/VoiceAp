import { useCallback, useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api, ApiError } from "../../../lib/api";
import { timeAgo } from "../../../lib/auth";
import { actionLabel, photoNames, type AppealSummary } from "../../../lib/moderation";
import { font, useTheme } from "../../../lib/theme";
import { MembersOnly } from "../../../components/Guard";
import { PageHeader, SectionTitle } from "../../../components/ListRow";
import { LinkCard } from "../../../components/LinkCard";
import { Photos } from "../../../components/Photos";
import { ProfilePhotos } from "../../../components/ProfilePhotos";
import { Avatar, BackButton, Button, ErrorBox, Field, Loading, Note, Screen } from "../../../components/ui";

const UNDO: Record<string, string> = {
  warn: "The strike is cancelled.",
  suspend: "The suspension ends now.",
  ban: "Their membership is restored.",
};
/** What overturning does, in the order it matters. */
function undoText(a: AppealSummary): string {
  const { action, removedPhotos } = a.decision;
  const shown = a.target.type === "post" ? "The voice is shown again."
    : removedPhotos.length ? `Their ${photoNames(removedPhotos)} will be put back, unless they've added a new one.` : "";
  return [UNDO[action], shown].filter(Boolean).join(" ");
}

/** Review an appeal: keep or overturn the decision. Only a moderator who didn't make it can decide (docs/08 §1.2). */
function AppealScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [a, setA] = useState<AppealSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userMessage, setUserMessage] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upheld" | "overturned" | null>(null);

  useFocusEffect(useCallback(() => {
    api<{ data: AppealSummary }>("GET", `/mod/appeals/${id}`)
      .then((r) => setA(r.data))
      .catch((e) => setLoadError(e instanceof ApiError ? e.message : "Couldn't load this appeal."));
  }, [id]));

  if (loadError) return <Screen><PageHeader title="Appeal" back={<BackButton />} /><Text style={{ color: t.muted, padding: 24, textAlign: "center" }}>{loadError}</Text></Screen>;
  if (!a) return <Loading />;

  const d = a.decision;
  function decide(decision: "upheld" | "overturned") {
    const what = decision === "overturned"
      ? `overturn this decision. ${undoText(a!)}`
      : "keep this decision.";
    Alert.alert(decision === "overturned" ? "Overturn decision?" : "Keep decision?", `You're about to ${what} @${a!.appellant.handle} will be told the result.`, [
      { text: "Cancel", style: "cancel" },
      { text: decision === "overturned" ? "Overturn" : "Keep", onPress: async () => {
        setBusy(decision);
        setError(null);
        try {
          await api("POST", `/mod/appeals/${id}/decision`, { decision, userMessage: userMessage.trim() || undefined, note: note.trim() || undefined });
          router.back();
        } catch (e) {
          setError(e instanceof ApiError ? e.message : "Couldn't save the decision. Try again.");
        } finally {
          setBusy(null);
        }
      } },
    ]);
  }

  return (
    <Screen edges={["top"]}>
      <PageHeader title="Appeal" back={<BackButton />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <View style={{ padding: 16, gap: 10, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Text style={{ color: t.muted, fontSize: 13, fontWeight: font.heavy }}>APPEALED {timeAgo(a.createdAt).toUpperCase()} AGO</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Avatar name={a.appellant.displayName} seed={a.appellant.id} size={40} />
            <View>
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>{a.appellant.displayName}</Text>
              <Text style={{ color: t.muted, fontSize: 14 }}>@{a.appellant.handle}</Text>
            </View>
          </View>
          <Text style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>"{a.statement}"</Text>
        </View>

        <SectionTitle>The decision</SectionTitle>
        <View style={{ paddingHorizontal: 16, gap: 8 }}>
          <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>
            {actionLabel(d)}{d.rule ? ` · rule ${d.rule.position}, "${d.rule.title}"` : ""}
          </Text>
          <Text style={{ color: t.muted, fontSize: 14 }}>{d.byYou ? "By you" : "By another moderator"} · {timeAgo(d.createdAt)} ago</Text>
          {d.userMessage ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>Told them: <Text style={{ fontStyle: "italic" }}>"{d.userMessage}"</Text></Text> : null}
          {d.note ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21 }}>Moderator note: {d.note}</Text> : null}
          {a.target.post ? (
            <View style={{ borderWidth: 1, borderColor: t.line, borderRadius: 12, padding: 12, gap: 6, marginTop: 4 }}>
              {a.target.post.body ? <Text style={{ color: t.ink, fontSize: 16, lineHeight: 23 }}>{a.target.post.body}</Text> : null}
              <Photos media={a.target.post.media} />
              <LinkCard link={a.target.post.link} />
              <Text style={{ color: t.muted, fontSize: 13 }}>Voice {a.target.post.state}</Text>
            </View>
          ) : (
            <>
              <Text style={{ color: t.muted, fontSize: 14 }}>The decision was about the account, not one voice.</Text>
              {d.removedMedia.length ? <ProfilePhotos photos={d.removedMedia} /> : null}
            </>
          )}
          <Button compact variant="text" title="Open the original case" onPress={() => router.push(`/mod/${a.target.caseId}`)} />
        </View>

        {a.status !== "open" ? (
          <View style={{ padding: 16 }}>
            <Note>{a.status === "overturned" ? "This decision was overturned" : "This decision was kept"}{a.decidedAt ? ` ${timeAgo(a.decidedAt)} ago` : ""}.</Note>
          </View>
        ) : !a.canDecide ? (
          <View style={{ padding: 16 }}>
            <Note>You made this decision, so a different moderator has to review the appeal.</Note>
          </View>
        ) : (
          <>
            <SectionTitle>Your review</SectionTitle>
            <View style={{ paddingHorizontal: 16 }}>
              <Field label={`Message to @${a.appellant.handle} (optional)`} value={userMessage} onChangeText={setUserMessage} multiline maxLength={500}
                style={{ height: 80, paddingTop: 12, textAlignVertical: "top" }} />
              <Field label="Note for moderators (optional, private)" value={note} onChangeText={setNote} multiline maxLength={1000}
                style={{ height: 80, paddingTop: 12, textAlignVertical: "top" }} />
              <ErrorBox message={error} />
              <View style={{ marginTop: 18, gap: 10 }}>
                <Button title="Overturn the decision" onPress={() => decide("overturned")} loading={busy === "overturned"} disabled={!!busy} />
                <Button variant="outline" title="Keep the decision" onPress={() => decide("upheld")} loading={busy === "upheld"} disabled={!!busy} />
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><AppealScreen /></MembersOnly>;
}
