import { Alert } from "react-native";
import { ApiError } from "./api";
import type { useAuth } from "./auth";

/** Sign in. If the account was deleted a short while ago, ask whether to bring it back. False if they'd rather not. */
export async function signInOrRestore(auth: ReturnType<typeof useAuth>, input: { email: string; password: string }): Promise<boolean> {
  try {
    await auth.signIn(input);
    return true;
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "account_deleted") throw e;
    const restore = await new Promise<boolean>((resolve) =>
      Alert.alert("Restore your account?", `${e.message} Restoring brings back your profile and voices.`, [
        { text: "Not now", style: "cancel", onPress: () => resolve(false) },
        { text: "Restore", onPress: () => resolve(true) },
      ], { cancelable: true, onDismiss: () => resolve(false) }));
    if (restore) await auth.signIn({ ...input, restore: true });
    return restore;
  }
}
