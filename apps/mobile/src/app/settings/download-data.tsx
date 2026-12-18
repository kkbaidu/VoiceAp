import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import type { File } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { exportDataSchema } from "@voiceap/shared";
import { api, ApiError, downloadFile } from "../../lib/api";
import { useForm } from "../../lib/forms";
import { useTheme } from "../../lib/theme";
import { SignedInOnly } from "../../components/Guard";
import { PageHeader } from "../../components/ListRow";
import { BackButton, Button, ErrorBox, Field, Note, Screen } from "../../components/ui";

const remove = (f: File | null) => { if (f?.exists) f.delete(); };

function DownloadData() {
  const t = useTheme();
  const [password, setPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const form = useForm(exportDataSchema);

  // The file holds private things, so it doesn't stay behind in the app.
  const latest = useRef<File | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; remove(latest.current); };
  }, []);

  const save = async (f: File) => {
    try {
      // iOS goes by the file's name; given a type as well, it may add a second ".zip".
      await Sharing.shareAsync(f.uri, Platform.OS === "android" ? { mimeType: "application/zip", dialogTitle: "Save your VoiceAp data" } : {});
    } catch {
      throw new ApiError(0, "internal_error", "Couldn't open the share sheet. Try again.");
    }
  };

  const onSubmit = () =>
    form.submit({ password }, async (data) => {
      const { data: e } = await api<{ data: { id: string } }>("POST", "/me/export", data);
      const f = await downloadFile(`/me/export/${e.id}`, "voiceap-data.zip");
      if (gone.current) return remove(f); // they left while it was downloading
      latest.current = f;
      setFile(f);
      setPassword("");
      await save(f);
    });

  const text = { color: t.ink, fontSize: 16, lineHeight: 23 } as const;
  return (
    <Screen>
      <PageHeader title="Download your data" back={<BackButton />} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
          <Text style={text}>Get a copy of what VoiceAp has about you: your profile, voices, photos, likes, bookmarks, follows and settings.</Text>
          <Text style={text}>It's one zip file. The page inside shows your profile and voices; data.json has the full lists.</Text>
          {file ? (
            <>
              <Note>Your file is ready. Save it before you leave this screen: the app doesn't keep it.</Note>
              <ErrorBox message={form.error} />
              <Button title="Save or share the file" onPress={() => void save(file).catch(() => {})} />
            </>
          ) : (
            <View>
              <Field label="Your password" value={password} onChangeText={(v) => { form.clear("password"); setPassword(v); }} error={form.fieldErrors.password}
                secureTextEntry autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={onSubmit}
                hint={<Text style={{ color: t.muted, fontSize: 14 }}>The file has private things in it, so we check it's you.</Text>} />
              <ErrorBox message={form.error} />
              <View style={{ height: 20 }} />
              <Button title="Download" onPress={onSubmit} loading={form.busy} disabled={!password} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

export default function Page() {
  return <SignedInOnly><DownloadData /></SignedInOnly>;
}
