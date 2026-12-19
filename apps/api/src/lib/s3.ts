import { AwsClient } from "aws4fetch";
import { checkPath, type Storage } from "./storage.js";

const TRIES = 3;
const TIMEOUT_MS = 10_000;

export interface S3Options { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string }

/** Why the storage service refused, in its own words. `code` is its error name, such as `AccessDenied`. */
export class StorageError extends Error {
  constructor(readonly status: number, readonly code: string, action: string) { super(`Photo storage answered ${status} ${code} (${action})`); }
}

/**
 * Photos in a private bucket on Cloudflare R2, Amazon S3 or anything that speaks the same language. Readers never
 * touch the bucket: they ask the API, which stops serving a photo the moment its voice is removed.
 */
export function s3Storage(o: S3Options, opts: { fetch?: typeof fetch; retryMs?: number } = {}): Storage {
  const doFetch = opts.fetch ?? fetch;
  const client = new AwsClient({ accessKeyId: o.accessKeyId, secretAccessKey: o.secretAccessKey, service: "s3", region: o.region, retries: 0 });

  /** The answer, or null if there's no such file. Every request here is safe to repeat, so problems on their side are tried again. */
  async function ask(method: "GET" | "PUT" | "DELETE", path: string, data?: Buffer): Promise<Buffer | null> {
    const url = `${o.endpoint}/${o.bucket}/${checkPath(path)}`;
    for (let attempt = 1; ; attempt++) {
      let failure: unknown;
      try {
        const signed = await client.sign(url, { method, ...(data ? { body: new Uint8Array(data), headers: { "content-type": "image/webp" } } : {}) });
        const res = await doFetch(signed, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        const body = Buffer.from(await res.arrayBuffer());
        if (res.ok) return body;
        const code = /<Code>(\w+)<\/Code>/.exec(body.toString("utf8", 0, 2000))?.[1] ?? "unknown";
        if (res.status === 404 && code === "NoSuchKey") return null; // a missing bucket is also a 404, and is our mistake
        failure = new StorageError(res.status, code, method);
        if (res.status < 500 && res.status !== 429 && res.status !== 408) throw failure;
      } catch (e) {
        if (e === failure) throw e;
        failure = e; // couldn't reach them, or no answer in time
      }
      if (attempt === TRIES) throw failure;
      await new Promise((r) => setTimeout(r, (opts.retryMs ?? 200) * attempt));
    }
  }
  return {
    async put(path, data) { await ask("PUT", path, data); },
    get: (path) => ask("GET", path),
    async remove(path) { await ask("DELETE", path); },
  };
}
