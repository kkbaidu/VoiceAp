import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import { BIO_MAX_LENGTH, updateProfileSchema } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { assetUrl, pickPhotos, uploadPhoto, type LocalPhoto } from "../lib/media";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { Icon } from "../components/Icon";
import { Avatar, Button, ErrorBox, Field, Screen } from "../components/ui";

const YEARS = [1, 2, 3, 4, 5, 6] as const;

function CameraMark({ size = 36 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center" }}>
      <Icon name="camera" size={Math.round(size * 0.45)} color="#FFFFFF" />
    </View>
  );
}

function RemoveLink({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12}>
      <Text style={{ color: t.danger, fontSize: 14, fontWeight: font.semibold }}>{label}</Text>
    </Pressable>
  );
}

/** Edit photos, name, bio and optional campus details (PRD §3.1). The handle stays fixed: it's in links and mentions. */
function EditProfile() {
  const t = useTheme();
  const { me, reload } = useAuth();
  const [displayName, setDisplayName] = useState(me?.displayName ?? "");
  const [bio, setBio] = useState(me?.bio ?? "");
  const [programme, setProgramme] = useState(me?.programme ?? "");
  const [hall, setHall] = useState(me?.hall ?? "");
  const [year, setYear] = useState<number | null>(me?.year ?? null);
  // undefined = unchanged, null = remove, otherwise a newly chosen photo
  const [avatar, setAvatar] = useState<LocalPhoto | null | undefined>(undefined);
  const [banner, setBanner] = useState<LocalPhoto | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const avatarUrl = avatar === undefined ? me?.avatarUrl : avatar?.uri;
  const bannerUrl = banner === undefined ? me?.bannerUrl : banner?.uri;

  async function choose(kind: "avatar" | "banner") {
    try {
      const [photo] = await pickPhotos({ square: kind === "avatar" });
      if (photo) (kind === "avatar" ? setAvatar : setBanner)(photo);
    } catch {
      setError("Couldn't open your photos. Try again.");
    }
  }

  async function save() {
    const parsed = updateProfileSchema.safeParse({ displayName, bio, programme, hall, year });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[String(i.path[0])] ??= i.message;
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    setError(null);
    try {
      const avatarMediaId = avatar ? await uploadPhoto(avatar, "avatar") : avatar;
      const bannerMediaId = banner ? await uploadPhoto(banner, "banner") : banner;
      // Send the raw strings: the API turns "" into "not set".
      await api("PATCH", "/me/profile", { displayName, bio, programme, hall, year, avatarMediaId, bannerMediaId });
      await reload();
      router.back();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't save your profile. Try again.");
      setBusy(false);
    }
  }

  const bioLeft = BIO_MAX_LENGTH - bio.length;
  return (
    <Screen edges={Platform.OS === "ios" ? ["bottom"] : ["top", "bottom"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 56, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: font.heavy }}>Edit profile</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close without saving" hitSlop={10} onPress={() => router.back()}>
            <Icon name="close" size={20} color={t.ink} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {me ? (
            <View>
              <Pressable accessibilityRole="button" accessibilityLabel={bannerUrl ? "Change banner photo" : "Add banner photo"} disabled={busy} onPress={() => choose("banner")}
                style={({ pressed }) => ({ aspectRatio: 3, borderRadius: 14, overflow: "hidden", backgroundColor: "#2F4A75", alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
                {bannerUrl ? <Image source={{ uri: assetUrl(bannerUrl) }} contentFit="cover" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }} /> : null}
                <CameraMark />
              </Pressable>
              <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12, marginTop: -28, paddingLeft: 12 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={avatarUrl ? "Change profile photo" : "Add profile photo"} disabled={busy} onPress={() => choose("avatar")}
                  style={({ pressed }) => ({ borderWidth: 4, borderColor: t.bg, borderRadius: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}>
                  <Avatar name={displayName || me.displayName} seed={me.id} url={avatarUrl} size={76} />
                  <View style={{ position: "absolute", right: -4, bottom: -2, borderWidth: 2, borderColor: t.bg, borderRadius: 16 }}><CameraMark size={26} /></View>
                </Pressable>
                <View style={{ flex: 1, paddingBottom: 4 }}>
                  <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>@{me.handle}</Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>Your handle can't be changed.</Text>
                </View>
              </View>
              {avatarUrl || bannerUrl ? (
                <View style={{ flexDirection: "row", gap: 20, marginTop: 10 }}>
                  {avatarUrl ? <RemoveLink label="Remove profile photo" onPress={() => setAvatar(null)} /> : null}
                  {bannerUrl ? <RemoveLink label="Remove banner" onPress={() => setBanner(null)} /> : null}
                </View>
              ) : null}
            </View>
          ) : null}

          <Field label="Name" value={displayName} onChangeText={setDisplayName} maxLength={50} autoCapitalize="words" error={fieldErrors.displayName} />
          <Field
            label="Bio"
            value={bio}
            onChangeText={setBio}
            multiline
            maxLength={BIO_MAX_LENGTH}
            placeholder="What should UG know about you?"
            style={{ height: 88, paddingTop: 12, textAlignVertical: "top" }}
            error={fieldErrors.bio}
            hint={<Text style={{ color: bioLeft <= 10 ? t.gold : t.muted, fontSize: 13 }}>{bioLeft} characters left</Text>}
          />

          <Text style={{ color: t.ink, fontSize: 17, fontWeight: font.heavy, marginTop: 28 }}>On campus (optional)</Text>
          <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, marginTop: 4 }}>Shown on your profile to verified UG members. Leave blank to hide.</Text>
          <Field label="Programme" value={programme} onChangeText={setProgramme} maxLength={60} placeholder="e.g. BSc Computer Science" autoCapitalize="words" error={fieldErrors.programme} />
          <Field label="Hall or hostel" value={hall} onChangeText={setHall} maxLength={40} placeholder="e.g. Commonwealth Hall" autoCapitalize="words" error={fieldErrors.hall} />

          <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.semibold, marginTop: 18 }}>Level</Text>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            {[null, ...YEARS].map((y) => {
              const on = y === year;
              return (
                <Pressable key={y ?? "none"} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setYear(y)}
                  style={{ paddingHorizontal: 14, minHeight: 38, justifyContent: "center", borderRadius: 19, borderWidth: 1, borderColor: on ? t.primary : t.inputBorder, backgroundColor: on ? t.tint : t.bg }}>
                  <Text style={{ color: on ? t.primary : t.ink, fontSize: 14, fontWeight: font.semibold }}>{y ? `${y * 100}` : "Don't show"}</Text>
                </Pressable>
              );
            })}
          </View>

          <ErrorBox message={error} />
          <View style={{ marginTop: 24 }}>
            <Button title="Save" onPress={save} loading={busy} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><EditProfile /></MembersOnly>;
}
