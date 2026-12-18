import { Platform } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { api } from "./api";

/**
 * Push notifications. Expo Go on Android can't receive them, and even importing the library there warns,
 * so it is only loaded where it works. A real push token also needs an Expo project id
 * (`eas init` adds it to app.json); without one, everything except delivery still works.
 */
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const N = Platform.OS === "web" || (inExpoGo && Platform.OS === "android")
  ? null
  : (require("expo-notifications") as typeof import("expo-notifications"));

const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Whether to offer notifications at all: no point asking for permission in a build that can't get any. */
export const pushAvailable = N !== null && (projectId !== undefined || __DEV__);

// While the app is open the tab badge is enough: no banner over what they're reading.
N?.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
});

/** "ask" = we may still show the system prompt; "off" = only the phone's Settings can turn it on. */
export type PushPermission = "on" | "ask" | "off";

export async function pushPermission(): Promise<PushPermission> {
  if (!N) return "off";
  const p = await N.getPermissionsAsync();
  return p.granted ? "on" : p.canAskAgain ? "ask" : "off";
}

export async function askForPush(): Promise<PushPermission> {
  if (!N) return "off";
  if (Platform.OS === "android") await makeChannel(); // Android 13+ only shows the prompt once a channel exists
  await N.requestPermissionsAsync();
  const result = await pushPermission();
  if (result === "on") await registerDevice();
  return result;
}

const makeChannel = () => N!.setNotificationChannelAsync("default", { name: "Activity", importance: N!.AndroidImportance.DEFAULT });

/** Tell the API where to send this person's notifications. Safe to call often; never throws. */
export async function registerDevice(): Promise<void> {
  if (!N || !projectId) return;
  try {
    if ((await pushPermission()) !== "on") return;
    if (Platform.OS === "android") await makeChannel();
    const { data: pushToken } = await N.getExpoPushTokenAsync({ projectId });
    await api("POST", "/me/devices", { pushToken, platform: Platform.OS });
  } catch {
    // Offline or the push service is down: we try again next time the app opens.
  }
}

/** Signing out: clear the badge and anything on the lock screen. The API forgets this phone with the session. */
export async function clearPush(): Promise<void> {
  await Promise.all([N?.setBadgeCountAsync(0), N?.dismissAllNotificationsAsync()]).catch(() => {});
}

export const setAppBadge = (count: number) => { N?.setBadgeCountAsync(count).catch(() => {}); };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const HANDLE = /^\w{1,30}$/;
export type PushTarget = `/post/${string}` | `/profile/${string}` | `/mod/${string}` | "/notifications";

/** Where a tapped notification leads. Anything unexpected opens the list. */
export function pushTarget(data: Record<string, unknown> | null | undefined): PushTarget {
  if (typeof data?.caseId === "string" && UUID.test(data.caseId)) return `/mod/${data.caseId}`;
  if (typeof data?.postId === "string" && UUID.test(data.postId)) return `/post/${data.postId}`;
  if (typeof data?.handle === "string" && HANDLE.test(data.handle)) return `/profile/${data.handle}`;
  return "/notifications";
}

/** Calls `open` when a notification is tapped, including the tap that started the app, once each. */
export function onPushOpened(open: (target: PushTarget) => void): () => void {
  if (!N) return () => {};
  const handle = (r: import("expo-notifications").NotificationResponse) => {
    N!.clearLastNotificationResponse();
    open(pushTarget(r.notification.request.content.data));
  };
  const last = N.getLastNotificationResponse();
  if (last) handle(last);
  const sub = N.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}

export function onPushReceived(fn: () => void): () => void {
  if (!N) return () => {};
  const sub = N.addNotificationReceivedListener(fn);
  return () => sub.remove();
}

const DISMISSED = "voiceap.push.dismissed";
export const promptDismissed = async () => (await SecureStore.getItemAsync(DISMISSED)) !== null;
export const dismissPrompt = () => SecureStore.setItemAsync(DISMISSED, "1");
