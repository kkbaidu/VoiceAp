import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { BIO_MAX_LENGTH, updateProfileSchema } from "@voiceap/shared";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { font, useTheme } from "../lib/theme";
import { MembersOnly } from "../components/Guard";
import { Icon } from "../components/Icon";
import { Avatar, Button, ErrorBox, Field, Screen } from "../components/ui";

const YEARS = [1, 2, 3, 4, 5, 6] as const;

/** Edit name, bio and optional campus details (PRD §3.1). The handle stays fixed: it's in links and mentions. */
function EditProfile() {
  const t = useTheme();
  const { me, reload } = useAuth();
  const [displayName, setDisplayName] = useState(me?.displayName ?? "");
  const [bio, setBio] = useState(me?.bio ?? "");
  const [programme, setProgramme] = useState(me?.programme ?? "");
  const [hall, setHall] = useState(me?.hall ?? "");
  const [year, setYear] = useState<number | null>(me?.year ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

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
      // Send the raw strings: the API turns "" into "not set".
      await api("PATCH", "/me/profile", { displayName, bio, programme, hall, year });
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
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Avatar name={displayName || me.displayName} seed={me.id} size={56} />
              <View>
                <Text style={{ color: t.ink, fontSize: 16, fontWeight: font.heavy }}>@{me.handle}</Text>
                <Text style={{ color: t.muted, fontSize: 13 }}>Your handle can't be changed.</Text>
              </View>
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
