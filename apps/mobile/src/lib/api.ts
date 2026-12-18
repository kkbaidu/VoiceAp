import Constants from "expo-constants";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import type { ApiErrorCode } from "@voiceap/shared";

/**
 * Where the API lives. In the simulator "localhost" works. On a real phone running
 * Expo Go we use the computer's LAN address that Expo already knows (hostUri).
 * Set EXPO_PUBLIC_API_URL to override, e.g. for staging.
 */
function apiBase(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";
  return `http://${host}:3100/v1`;
}
export const API_BASE = apiBase();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | "network_error",
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

const unreachable = () => new ApiError(0, "network_error", "Can't reach VoiceAp. Check your connection and try again.");

const ACCESS = "voiceap.access";
const REFRESH = "voiceap.refresh";

let accessToken: string | null = null;
let onSignedOut: () => void = () => {};

export const tokens = {
  async load() {
    accessToken = await SecureStore.getItemAsync(ACCESS);
    return accessToken !== null;
  },
  async save(access: string, refresh: string) {
    accessToken = access;
    await SecureStore.setItemAsync(ACCESS, access);
    await SecureStore.setItemAsync(REFRESH, refresh);
  },
  async clear() {
    accessToken = null;
    await SecureStore.deleteItemAsync(ACCESS);
    await SecureStore.deleteItemAsync(REFRESH);
  },
  /** Called when the session can't be renewed, so the app can go back to the welcome screen. */
  onSignedOut(fn: () => void) {
    onSignedOut = fn;
  },
};

// One refresh at a time, even if several requests hit a 401 together.
let refreshing: Promise<boolean> | null = null;
/** True when renewed, false when the API says the session is over. Throws if we couldn't find out: that must not sign anyone out. */
async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = await SecureStore.getItemAsync(REFRESH);
    if (!refreshToken) return false;
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => null);
    if (res?.status === 401 || res?.status === 422) return false;
    if (!res?.ok) throw unreachable();
    const { data } = await res.json();
    await tokens.save(data.accessToken, data.refreshToken);
    return true;
  })().finally(() => (refreshing = null));
  return refreshing;
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export async function api<T = unknown>(method: Method, path: string, body?: unknown): Promise<T> {
  return send<T>(method, path, body === undefined ? null : { type: "application/json", data: JSON.stringify(body) });
}

/** Send a file from the phone as the request body. */
export async function uploadFile<T>(path: string, uri: string, type: string): Promise<T> {
  const data = await (await fetch(uri)).blob();
  return send<T>("POST", path, { type, data });
}

/** Save a file from the API in the app's temporary folder. Call it right after another request, so the session is fresh. */
export async function downloadFile(path: string, name: string): Promise<File> {
  try {
    return await File.downloadFileAsync(`${API_BASE}${path}`, new File(Paths.cache, name), {
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {}, idempotent: true,
    });
  } catch {
    throw new ApiError(0, "network_error", "The download didn't finish. Check your connection and try again.");
  }
}

async function send<T>(method: Method, path: string, body: { type: string; data: string | Blob } | null, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        ...(body ? { "content-type": body.type } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body?.data,
    });
  } catch {
    throw unreachable();
  }

  if (res.status === 401 && retry && accessToken && !path.startsWith("/auth/")) {
    if (await refresh()) return send<T>(method, path, body, false);
    await tokens.clear();
    onSignedOut();
  }
  if (res.status === 204) return undefined as T;

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = json.error ?? {};
    throw new ApiError(res.status, e.code ?? "internal_error", e.message ?? "Something went wrong.", e.details?.fields ?? {});
  }
  return json as T;
}
