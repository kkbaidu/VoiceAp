import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { ALT_MAX_LENGTH, MAX_POST_PHOTOS, POST_MAX_LENGTH, extractLinks } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { pickPhotos, uploadPhoto, type LocalPhoto } from "../lib/media";
import { markPosted } from "../lib/useFeed";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { Avatar, ErrorBox, Screen } from "../components/ui";
import { Icon } from "../components/Icon";
import { QuotedCard } from "../components/PostRow";
import { LinkCard } from "../components/LinkCard";
import type { Post, PostLink } from "../lib/types";

/** A chosen photo. `id` is set once uploaded, so trying again after an error doesn't upload it twice. */
interface Draft extends LocalPhoto { alt: string; id?: string }

function Compose() {
  const t = useTheme();
  const { me } = useAuth();
  const { replyTo, replyHandle, quoteOf } = useLocalSearchParams<{ replyTo?: string; replyHandle?: string; quoteOf?: string }>();
  const [quoted, setQuoted] = useState<Post | null | undefined>(undefined);
  useEffect(() => {
    if (quoteOf) api<{ data: Post }>("GET", `/posts/${quoteOf}`).then((r) => setQuoted(r.data)).catch(() => setQuoted(null));
  }, [quoteOf]);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<Draft[]>([]);
  const [shareable, setShareable] = useState(true);
  const canShare = shareable && !!me?.allowSharing;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The card others will see. Photos and quotes take its place, as on the voice itself.
  const url = photos.length || quoteOf ? undefined : extractLinks(body)[0];
  const [preview, setPreview] = useState<{ url: string; link: PostLink | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let current = true;
    const wait = setTimeout(() => { // until typing stops
      api<{ data: PostLink | null }>("POST", "/links/preview", { url }).then((r) => { if (current) setPreview({ url, link: r.data }); }).catch(() => {});
    }, 700);
    return () => { current = false; clearTimeout(wait); };
  }, [url]);
  const left = POST_MAX_LENGTH - body.length;
  const canPost = (body.trim().length > 0 || photos.length > 0) && left >= 0 && !busy;

  async function addPhotos() {
    try {
      const picked = await pickPhotos({ limit: MAX_POST_PHOTOS - photos.length });
      setPhotos((ps) => [...ps, ...picked.map((p) => ({ ...p, alt: "" }))].slice(0, MAX_POST_PHOTOS));
    } catch {
      setError("Couldn't open your photos. Try again.");
    }
  }
  const patch = (uri: string, change: Partial<Draft>) => setPhotos((ps) => ps.map((p) => (p.uri === uri ? { ...p, ...change } : p)));

  async function post() {
    setBusy(true);
    setError(null);
    try {
      const media: { id: string; alt?: string }[] = [];
      for (const p of photos) {
        const id = p.id ?? (await uploadPhoto(p, "post"));
        patch(p.uri, { id });
        media.push({ id, ...(p.alt.trim() ? { alt: p.alt.trim() } : {}) });
      }
      const r = await api<{ support?: boolean }>("POST", "/communities/ug/posts", { body: body.trim(), media, shareable: canShare, ...(replyTo ? { replyToId: replyTo } : {}), ...(quoteOf ? { quoteOfId: quoteOf } : {}) });
      if (!replyTo) markPosted();
      if (r.support) router.replace("/support");
      else router.back();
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

        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
          {me ? <Avatar name={me.displayName} seed={me.id} url={me.avatarUrl} /> : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <TextInput
              autoFocus
              multiline
              value={body}
              onChangeText={setBody}
              placeholder={replyTo ? "Post your reply" : quoteOf ? "Add your take" : "What's happening on campus?"}
              placeholderTextColor={t.muted}
              accessibilityLabel={replyTo ? "Your reply" : quoteOf ? "Your quote" : "Your voice"}
              style={{ minHeight: 96, color: t.ink, fontSize: 19, lineHeight: 26, textAlignVertical: "top", paddingTop: 8 }}
            />
            {photos.map((p, i) => (
              <View key={p.uri} style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                <Image source={{ uri: p.uri }} contentFit="cover" accessibilityLabel={p.alt || `Photo ${i + 1}`} style={{ width: 84, height: 84, borderRadius: 12, backgroundColor: t.surface }} />
                <TextInput
                  multiline
                  value={p.alt}
                  onChangeText={(alt) => patch(p.uri, { alt })}
                  maxLength={ALT_MAX_LENGTH}
                  editable={!busy}
                  placeholder="Describe this photo for people who can't see it (optional)"
                  placeholderTextColor={t.muted}
                  accessibilityLabel={`Description of photo ${i + 1}`}
                  style={{ flex: 1, height: 84, color: t.ink, fontSize: 14, lineHeight: 19, textAlignVertical: "top", borderWidth: 1, borderColor: t.line, borderRadius: 12, paddingHorizontal: 10, paddingTop: 8 }}
                />
                <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} disabled={busy} hitSlop={8}
                  onPress={() => setPhotos((ps) => ps.filter((x) => x.uri !== p.uri))} style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="close" size={16} color={t.muted} />
                </Pressable>
              </View>
            ))}
            {preview && preview.url === url ? <LinkCard link={preview.link} tappable={false} /> : null}
            {quoteOf && quoted !== undefined ? <QuotedCard quoted={quoted} /> : null}
          </View>
        </ScrollView>
        <View style={{ paddingHorizontal: 16 }}><ErrorBox message={error} /></View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 4, borderTopWidth: 1, borderTopColor: t.line }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Add photos" accessibilityState={{ disabled: busy || photos.length >= MAX_POST_PHOTOS }}
              disabled={busy || photos.length >= MAX_POST_PHOTOS} onPress={addPhotos}
              style={({ pressed }) => ({ width: 44, height: 44, marginLeft: -10, alignItems: "center", justifyContent: "center", opacity: busy || photos.length >= MAX_POST_PHOTOS ? 0.4 : pressed ? 0.6 : 1 })}>
              <Icon name="photo" size={22} color={t.primary} />
            </Pressable>
            <Pressable accessibilityRole="switch" accessibilityLabel="Can be shared outside UG by link" accessibilityState={{ checked: canShare, disabled: busy || !me?.allowSharing }}
              disabled={busy || !me?.allowSharing} hitSlop={10} onPress={() => setShareable((s) => !s)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}>
              <Icon name={canShare ? "link" : "lock"} size={13} color={me?.allowSharing ? t.primary : t.muted} />
              <Text style={{ color: me?.allowSharing ? t.primary : t.muted, fontSize: 13, fontWeight: font.semibold }}>{canShare ? "UG members and people with the link" : "UG members only"}</Text>
            </Pressable>
          </View>
          <Text accessibilityLabel={`${left} characters left`} style={{ color: left < 0 ? t.danger : left <= 20 ? t.gold : t.muted, fontSize: 14, fontWeight: font.bold }}>{left}</Text>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Compose /></MembersOnly>;
}
