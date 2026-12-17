import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useFeed } from "../lib/useFeed";
import type { Profile } from "../lib/types";
import { font, useTheme } from "../lib/theme";
import { FeedList } from "./FeedList";
import { Icon } from "./Icon";
import { Avatar, Badge, Button, Loading, Screen } from "./ui";

/** A profile header with the person's voices below it. Used by the Profile tab and by /profile/[handle]. */
export function ProfileView({ handle, showBack }: { handle: string; showBack: boolean }) {
  const t = useTheme();
  const { me, signOut } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const voices = useFeed(`/communities/ug/users/${encodeURIComponent(handle)}/posts`);

  const { refresh } = voices;
  useFocusEffect(useCallback(() => {
    api<{ data: Profile }>("GET", `/users/${encodeURIComponent(handle)}`)
      .then((r) => setP(r.data))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Couldn't load this profile."));
    refresh();
  }, [handle])); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <Screen><Text style={{ color: t.muted, textAlign: "center", padding: 32 }}>{error}</Text></Screen>;
  if (!p) return <Loading />;
  const isMe = me?.id === p.id;
  const ugBadge = p.badges.find((b) => b.community === "ug");

  async function toggleFollow() {
    if (!p) return;
    const was = p.followedByViewer;
    setP({ ...p, followedByViewer: !was, followerCount: p.followerCount + (was ? -1 : 1) });
    try {
      await api(was ? "DELETE" : "POST", `/users/${p.id}/follow`);
    } catch {
      setP(p);
    }
  }

  const header = (
    <View style={{ borderBottomWidth: 1, borderBottomColor: t.line, paddingBottom: 14 }}>
      <View style={{ height: 110, backgroundColor: "#2F4A75" }}>
        {showBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={6}
            style={{ position: "absolute", left: 12, top: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.3)", alignItems: "center", justifyContent: "center" }}>
            <Icon name="back" size={18} color="#FFFFFF" />
          </Pressable>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: -34, paddingBottom: 2 }}>
          <View style={{ borderWidth: 4, borderColor: t.bg, borderRadius: 40 }}>
            <Avatar name={p.displayName} seed={p.id} size={72} />
          </View>
          {isMe ? (
            <Button compact title="Sign out" variant="outline" onPress={signOut} />
          ) : (
            <Button compact title={p.followedByViewer ? "Following" : "Follow"} variant={p.followedByViewer ? "outline" : "primary"} onPress={toggleFollow} />
          )}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 }}>
          <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 22, fontWeight: font.heavy }}>{p.displayName}</Text>
          <Badge affiliation={ugBadge?.affiliation ?? null} />
        </View>
        <Text style={{ color: t.muted, fontSize: 15, marginTop: 2 }}>@{p.handle}</Text>
        {p.bio ? <Text style={{ color: t.ink, fontSize: 15, lineHeight: 21, marginTop: 12 }}>{p.bio}</Text> : null}
        {ugBadge ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 }}>
            <Icon name="check" size={15} color={t.gold} />
            <Text style={{ color: t.muted, fontSize: 14 }}>Verified University of Ghana {ugBadge.affiliation}</Text>
          </View>
        ) : null}
        <View style={{ flexDirection: "row", gap: 18, marginTop: 12 }}>
          <Text style={{ color: t.muted, fontSize: 15 }}><Text style={{ color: t.ink, fontWeight: font.heavy }}>{p.followingCount}</Text> Following</Text>
          <Text style={{ color: t.muted, fontSize: 15 }}><Text style={{ color: t.ink, fontWeight: font.heavy }}>{p.followerCount}</Text> {p.followerCount === 1 ? "Follower" : "Followers"}</Text>
        </View>
      </View>
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: font.heavy, paddingHorizontal: 16, marginTop: 18 }}>Voices</Text>
    </View>
  );

  return (
    <Screen edges={["top"]}>
      <FeedList feed={voices} header={header} empty={isMe ? "You haven't posted yet. Tap Home, then + to share your first voice." : `@${p.handle} hasn't posted in UG yet.`} />
    </Screen>
  );
}
