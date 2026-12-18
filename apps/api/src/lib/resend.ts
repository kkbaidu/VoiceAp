import { randomUUID } from "node:crypto";
import type { Mailer } from "./mailer.js";

const URL = "https://api.resend.com/emails";
const TRIES = 3;

/** Why Resend refused an email, in its own words. `code` is its error name, such as `daily_quota_exceeded`. */
export class ResendError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(`Resend answered ${status} ${code}: ${message}`); }
}

/**
 * Sends email through Resend (resend.com). Over https rather than SMTP, because many hosts block mail ports.
 * Retries when Resend is busy or can't be reached. Each email carries its own key, so a retry never sends it twice.
 */
export function resendMailer(apiKey: string, from: string, opts: { fetch?: typeof fetch; retryMs?: number } = {}): Mailer {
  const doFetch = opts.fetch ?? fetch;
  return {
    async send({ to, subject, text }) {
      const key = randomUUID();
      for (let attempt = 1; ; attempt++) {
        let failure: Error;
        try {
          const res = await doFetch(URL, {
            method: "POST",
            headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", "user-agent": "api/1.0", "idempotency-key": key },
            body: JSON.stringify({ from, to: [to], subject, text }),
            signal: AbortSignal.timeout(8_000),
          });
          if (res.ok) return;
          const body = (await res.json().catch(() => null)) as { name?: string; message?: string } | null;
          const refused = new ResendError(res.status, body?.name ?? "unknown", body?.message ?? "no explanation");
          // A used-up quota or a wrong key won't fix itself in a second.
          const busy = res.status >= 500 || refused.code === "rate_limit_exceeded" || refused.code === "concurrent_idempotent_requests";
          if (!busy) throw refused;
          failure = refused;
        } catch (e) {
          if (e instanceof ResendError) throw e;
          failure = e as Error; // couldn't reach them, or no answer in time
        }
        if (attempt === TRIES) throw failure;
        await new Promise((r) => setTimeout(r, (opts.retryMs ?? 500) * attempt));
      }
    },
  };
}
