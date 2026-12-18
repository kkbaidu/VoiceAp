import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { api, ApiError } from "../../lib/api";
import { unblock, unmute } from "../../lib/safety";
import type { PersonLite } from "../../lib/types";
import { font, useTheme } from "../../lib/theme";
import { MembersOnly } from "../../components/Guard";
import { PageHeader } from "../../components/ListRow";
import { Avatar, BackButton, Button, Screen } from "../../components/ui";

interface Row { user: PersonLite; since: string; expiresAt?: string | null }

/** Blocked or muted accounts, with a way to undo each. */
function Accounts() {
  const t = useTheme();
  const { kind } = useLocalSearchParams<{ kind: "blocked" | "muted" }>();
  const blocked = kind === "blocked";
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    api<{ data: Row[] }>("GET", blocked ? "/me/blocks" : "/me/mutes")
      .then((r) => setRows(r.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load this list."));
  }, [blocked]));

  async function undo(u: PersonLite) {
    if (await (blocked ? unblock(u) : unmute(u))) setRows((rs) => (rs ?? []).filter((r) => r.user.id !== u.id));
  }

  return (
    <Screen edges={["top"]}>
      <PageHeader title={blocked ? "Blocked accounts" : "Muted accounts"} back={<BackButton />} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => r.user.id}
        ListHeaderComponent={
          <Text style={{ color: t.muted, fontSize: 14, lineHeight: 20, padding: 16 }}>
            {blocked
              ? "People you block can't see your voices, follow you or reply to you, and you won't see theirs."
              : "You won't see voices or notifications from people you mute. They aren't told."}
          </Text>
        }
        ListEmptyComponent={
          rows === null && !error ? <ActivityIndicator style={{ marginTop: 24 }} color={t.primary} />
          : <Text style={{ color: t.muted, fontSize: 15, textAlign: "center", padding: 24 }}>{error ?? (blocked ? "You haven't blocked anyone." : "You haven't muted anyone.")}</Text>
        }
        renderItem={({ item }) => (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
            <Avatar name={item.user.displayName} seed={item.user.id} url={item.user.avatarUrl} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy }}>{item.user.displayName}</Text>
              <Text numberOfLines={1} style={{ color: t.muted, fontSize: 14 }}>
                @{item.user.handle}{item.expiresAt ? ` · until ${new Date(item.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : ""}
              </Text>
            </View>
            <Button compact variant="outline" title={blocked ? "Unblock" : "Unmute"} onPress={() => undo(item.user)} />
          </View>
        )}
      />
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Accounts /></MembersOnly>;
}
