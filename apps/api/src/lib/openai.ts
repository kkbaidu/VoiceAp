import type { ScreenReason } from "@voiceap/shared";
import type { PhotoScanner } from "./photo-scan.js";

/** Their categories that work on photos, as the reasons moderators know. "sexual/minors" reads text only. */
const REASONS: Record<string, ScreenReason> = {
  sexual: "sexual", violence: "graphic", "violence/graphic": "graphic",
  "self-harm": "self_harm", "self-harm/intent": "self_harm", "self-harm/instructions": "self_harm",
};

/** OpenAI's free moderation service. It gets the photo and nothing else: no names, links or words. */
export function openaiScanner(apiKey: string, opts: { fetch?: typeof fetch } = {}): PhotoScanner {
  const doFetch = opts.fetch ?? fetch;
  return {
    async scan(jpeg) {
      const res = await doFetch("https://api.openai.com/v1/moderations", {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model: "omni-moderation-latest", input: [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } }] }),
        signal: AbortSignal.timeout(20_000),
      });
      const body = (await res.json().catch(() => null)) as { error?: { code?: string; type?: string }; results?: { categories?: Record<string, boolean> }[] } | null;
      if (!res.ok) throw new Error(`Photo scan answered ${res.status} ${body?.error?.code ?? body?.error?.type ?? "unknown"}`);
      const found = body?.results?.[0]?.categories;
      if (!found) throw new Error("Photo scan gave an answer we don't understand"); // never take that for "nothing found"
      return [...new Set(Object.entries(REASONS).filter(([category]) => found[category]).map(([, reason]) => reason))];
    },
  };
}
