import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { POST_MAX_LENGTH } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { Avatar, ErrorBox, Screen } from "../components/ui";

function Compose() {
  const t = useTheme();
  const { me } = useAuth();
  const { replyTo, replyHandle } = useLocalSearchParams<{ replyTo?: string; replyHandle?: string }>();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = POST_MAX_LENGTH - body.length;
  const canPost = body.trim().length > 0 && left >= 0 && !busy;

  async function post() {
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/communities/ug/posts", { body: body.trim(), ...(replyTo ? { replyToId: replyTo } : {}) });
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't post. Try again.");
      setBusy(false);
    }
  }

  return (
    <Screen edges={Platform.OS === "ios" ? ["bottom"] : ["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 56 }}>
          <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={8}>
            <Text style={{ color: t.ink, fontSize: 16 }}>Cancel</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canPost }}
            disabled={!canPost}
            onPress={post}
            style={{ backgroundColor: t.primary, opacity: canPost ? 1 : 0.5, borderRadius: 999, paddingHorizontal: 18, height: 36, justifyContent: "center" }}
          >
            <Text style={{ color: t.onPrimary, fontWeight: font.heavy, fontSize: 15 }}>{busy ? "Posting…" : replyTo ? "Reply" : "Post"}</Text>
          </Pressable>
        </View>

        {replyHandle ? <Text style={{ color: t.muted, fontSize: 14, paddingHorizontal: 16, marginBottom: 6 }}>Replying to <Text style={{ color: t.link }}>@{replyHandle}</Text></Text> : null}

        <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, flex: 1 }}>
          {me ? <Avatar name={me.displayName} seed={me.id} /> : null}
          <TextInput
            autoFocus
            multiline
            value={body}
            onChangeText={setBody}
            placeholder={replyTo ? "Post your reply" : "What's happening on campus?"}
            placeholderTextColor={t.muted}
            accessibilityLabel={replyTo ? "Your reply" : "Your voice"}
            style={{ flex: 1, color: t.ink, fontSize: 19, lineHeight: 26, textAlignVertical: "top", paddingTop: 8 }}
          />
        </View>
        <View style={{ paddingHorizontal: 16 }}><ErrorBox message={error} /></View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: t.line }}>
          <Text style={{ color: t.muted, fontSize: 13 }}>Visible to verified UG members only</Text>
          <Text accessibilityLabel={`${left} characters left`} style={{ color: left < 0 ? t.danger : left <= 20 ? t.gold : t.muted, fontSize: 14, fontWeight: font.bold }}>{left}</Text>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Compose /></MembersOnly>;
}
