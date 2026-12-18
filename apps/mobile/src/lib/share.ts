import { Alert, Platform, Share } from "react-native";
import { api, ApiError } from "./api";
import type { Post } from "./types";

/** Open the phone's share sheet with a public link to this voice. */
export async function shareVoice(post: Post) {
  try {
    const { data } = await api<{ data: { url: string } }>("POST", `/posts/${post.id}/share`);
    // Only the link: WhatsApp and others add the preview card themselves.
    await Share.share(Platform.OS === "ios" ? { url: data.url } : { message: data.url });
  } catch (e) {
    Alert.alert("Couldn't share this voice", e instanceof ApiError ? e.message : "Try again.");
  }
}

/** Make one of your voices members-only. Resolves true once it is. */
export function confirmStopSharing(post: Post): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert("Make this members-only?", "Links to this voice stop working, and it can't be shared again. Previews already sent in chats may stay there.", [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      {
        text: "Make members-only",
        onPress: async () => {
          try {
            await api("DELETE", `/posts/${post.id}/share`);
            resolve(true);
          } catch (e) {
            Alert.alert("Couldn't change this", e instanceof ApiError ? e.message : "Try again.");
            resolve(false);
          }
        },
      },
    ], { cancelable: true, onDismiss: () => resolve(false) }));
}
