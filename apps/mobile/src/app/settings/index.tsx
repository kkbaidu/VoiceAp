import { Alert, ScrollView } from "react-native";
import { router } from "expo-router";
import { useAuth } from "../../lib/auth";
import { MembersOnly } from "../../components/Guard";
import { ListRow, PageHeader, SectionTitle } from "../../components/ListRow";
import { BackButton, Screen } from "../../components/ui";

function Settings() {
  const { ug, signOut } = useAuth();
  const isModerator = ug?.role === "moderator" || ug?.role === "admin";
  return (
    <Screen edges={["top"]}>
      <PageHeader title="Settings" back={<BackButton />} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {isModerator ? (
          <>
            <SectionTitle>Moderation</SectionTitle>
            <ListRow icon="shield" label="Moderation queue" detail="Reports from UG members" onPress={() => router.push("/mod")} />
          </>
        ) : null}
        <SectionTitle>Your voices</SectionTitle>
        <ListRow icon="bookmark" label="Bookmarks" detail="Voices you saved. Only you can see them" onPress={() => router.push("/bookmarks")} />
        <ListRow icon="bell" label="Notifications" detail="Choose what VoiceAp tells you about" onPress={() => router.push("/settings/notifications")} />
        <SectionTitle>Privacy and safety</SectionTitle>
        <ListRow icon="share" label="Sharing" detail="Who can share your voices outside UG" onPress={() => router.push("/settings/sharing")} />
        <ListRow icon="text" label="Muted words" detail="Hide voices with these words from your feeds" onPress={() => router.push("/settings/muted-words")} />
        <ListRow icon="mute" label="Muted accounts" onPress={() => router.push({ pathname: "/settings/accounts", params: { kind: "muted" } })} />
        <ListRow icon="block" label="Blocked accounts" onPress={() => router.push({ pathname: "/settings/accounts", params: { kind: "blocked" } })} />
        <SectionTitle>Account</SectionTitle>
        <ListRow icon="download" label="Download your data" detail="A copy of your profile, voices and photos" onPress={() => router.push("/settings/download-data")} />
        <ListRow
          icon="signout" label="Sign out" destructive
          onPress={() => Alert.alert("Sign out of VoiceAp?", undefined, [
            { text: "Cancel", style: "cancel" },
            { text: "Sign out", style: "destructive", onPress: signOut },
          ])}
        />
        <ListRow icon="trash" label="Delete account" destructive onPress={() => router.push("/settings/delete-account")} />
      </ScrollView>
    </Screen>
  );
}

export default function Page() {
  return <MembersOnly><Settings /></MembersOnly>;
}
