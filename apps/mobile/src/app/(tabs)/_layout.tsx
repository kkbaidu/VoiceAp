import { useEffect } from "react";
import { router } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { MembersOnly } from "../../components/Guard";
import { onPushOpened, registerDevice } from "../../lib/push";
import { UnreadProvider, useUnread } from "../../lib/unread";
import { useTheme } from "../../lib/theme";

function Tabs() {
  const t = useTheme();
  const { count } = useUnread();
  useEffect(() => {
    registerDevice();
    return onPushOpened((target) => router.push(target));
  }, []);
  return (
    // Our lists sit under a header, so iOS thinks nothing scrolls behind the bar and would leave it see-through.
    <NativeTabs tintColor={t.primary} badgeBackgroundColor={t.gold} disableTransparentOnScrollEdge>
      <NativeTabs.Trigger name="home">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="explore">
        <NativeTabs.Trigger.Label>Explore</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="notifications">
        <NativeTabs.Trigger.Label>Notifications</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "bell", selected: "bell.fill" }} md="notifications" />
        {count > 0 ? <NativeTabs.Trigger.Badge>{count > 99 ? "99+" : String(count)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="me">
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: "person", selected: "person.fill" }} md="person" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

/** The signed-in app: only verified UG members who accepted the rules get here. */
export default function TabsLayout() {
  return (
    <MembersOnly>
      <UnreadProvider>
        <Tabs />
      </UnreadProvider>
    </MembersOnly>
  );
}
