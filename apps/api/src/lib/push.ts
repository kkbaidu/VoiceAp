/** Sends pushes. Expo's service passes them on to Apple and Google. */
export interface PushMessage {
  to: string;
  title: string;
  body?: string;
  /** Read by the app to open the right screen. Ids only: no content. */
  data: Record<string, string>;
  badge: number;
  sound: "default";
  channelId: "default";
  /** "high" wakes a sleeping Android phone. Only for things that can't wait. */
  priority?: "high";
}

/** `gone` means the app was removed or pushes were revoked, so the token must be forgotten. */
export type PushResult = { status: "ok"; receiptId: string } | { status: "gone" } | { status: "error"; reason: string };

export interface PushSender {
  /** One result per message, in order. */
  send(messages: PushMessage[]): Promise<PushResult[]>;
  /** Final delivery results that are ready; ids not ready yet are left out. */
  receipts(ids: string[]): Promise<Map<string, "ok" | "gone" | "error">>;
}

const HOST = "https://exp.host/--/api/v2/push";
const MAX_MESSAGES = 100;
const MAX_RECEIPTS = 1000;

const chunks = <T>(all: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));

type Ticket = { status: "ok"; id: string } | { status: "error"; message?: string; details?: { error?: string } };

export function expoPush(accessToken?: string, opts: { fetch?: typeof fetch; retryMs?: number } = {}): PushSender {
  const doFetch = opts.fetch ?? fetch;

  /** Up to 3 tries. Only retries when Expo certainly didn't accept the request, so nobody gets a push twice. */
  async function call<T>(path: string, body: unknown): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const res = await doFetch(`${HOST}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return ((await res.json()) as { data: T }).data;
      if (attempt === 3 || (res.status !== 429 && res.status !== 503)) throw new Error(`Expo push service answered ${res.status}`);
      await new Promise((r) => setTimeout(r, (opts.retryMs ?? 1000) * attempt));
    }
  }

  return {
    async send(messages) {
      const results: PushResult[] = [];
      for (const batch of chunks(messages, MAX_MESSAGES)) {
        try {
          const tickets = await call<Ticket[]>("send", batch);
          results.push(...batch.map((_, i): PushResult => {
            const t = tickets[i];
            if (t?.status === "ok") return { status: "ok", receiptId: t.id };
            if (t?.details?.error === "DeviceNotRegistered") return { status: "gone" };
            return { status: "error", reason: t?.details?.error ?? "unknown" };
          }));
        } catch (e) {
          results.push(...batch.map((): PushResult => ({ status: "error", reason: (e as Error).message })));
        }
      }
      return results;
    },
    async receipts(ids) {
      const out = new Map<string, "ok" | "gone" | "error">();
      for (const batch of chunks(ids, MAX_RECEIPTS)) {
        const data = await call<Record<string, Ticket>>("getReceipts", { ids: batch });
        for (const [id, r] of Object.entries(data)) {
          out.set(id, r.status === "ok" ? "ok" : r.details?.error === "DeviceNotRegistered" ? "gone" : "error");
        }
      }
      return out;
    },
  };
}

/** Keeps pushes in memory (tests). */
export function memoryPush() {
  const sent: PushMessage[] = [];
  const gone = new Set<string>();
  const receipts = new Map<string, "ok" | "gone" | "error">();
  const sender: PushSender = {
    async send(messages) {
      return messages.map((m): PushResult => {
        if (gone.has(m.to)) return { status: "gone" };
        sent.push(m);
        return { status: "ok", receiptId: `receipt-${sent.length}` };
      });
    },
    async receipts(ids) {
      return new Map(ids.flatMap((id) => (receipts.has(id) ? [[id, receipts.get(id)!] as const] : [])));
    },
  };
  return { ...sender, sent, gone, results: receipts };
}
