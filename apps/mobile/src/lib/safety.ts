import { Alert } from "react-native";
import { router } from "expo-router";
import { api, ApiError } from "./api";

export interface SafetyTarget { id: string; handle: string }

const failed = (e: unknown) => Alert.alert("That didn't work", e instanceof ApiError ? e.message : "Check your connection and try again.");

/** Ask, then block. Resolves true if blocked. */
export function confirmBlock(user: SafetyTarget): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      `Block @${user.handle}?`,
      "You won't see each other's voices, and they won't be able to follow you, reply to you or like your voices. They won't be told.",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        {
          text: "Block", style: "destructive",
          onPress: async () => {
            try { await api("POST", `/users/${user.id}/block`); resolve(true); } catch (e) { failed(e); resolve(false); }
          },
        },
      ],
    );
  });
}

export async function unblock(user: SafetyTarget): Promise<boolean> {
  try { await api("DELETE", `/users/${user.id}/block`); return true; } catch (e) { failed(e); return false; }
}

/** Mute for good, or for 1/7/30 days. Their voices leave your feeds; they can't tell. */
export async function mute(user: SafetyTarget, days?: 1 | 7 | 30): Promise<boolean> {
  try { await api("POST", `/users/${user.id}/mute`, days ? { days } : {}); return true; } catch (e) { failed(e); return false; }
}

export async function unmute(user: SafetyTarget): Promise<boolean> {
  try { await api("DELETE", `/users/${user.id}/mute`); return true; } catch (e) { failed(e); return false; }
}

export function openReport(target: { type: "post" | "user"; id: string; author: SafetyTarget }) {
  router.push({ pathname: "/report", params: { targetType: target.type, targetId: target.id, authorId: target.author.id, handle: target.author.handle } });
}
