import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import type { Readable } from "node:stream";

/**
 * Fetches pages that members link to. Anyone can type any address, so this must never reach our own
 * database, the hosting provider's internal services or a private network (SSRF, docs/10):
 * the address is checked at the moment of connecting, and again after every redirect.
 */
export interface WebPage { url: string; type: string; body: Buffer }
export interface WebFetcher {
  /** Null when the page can't or shouldn't be fetched. `temporary` failures throw, to be tried again later. */
  get(url: string, opts: { accept: "html" | "image" }): Promise<WebPage | null>;
}

const LIMITS = {
  html: { bytes: 512 * 1024, cut: true, types: /^(text\/html|application\/xhtml\+xml)\b/i, accept: "text/html,application/xhtml+xml" },
  image: { bytes: 5 * 1024 * 1024, cut: false, types: /^image\/(jpeg|jpg|png|webp|gif)\b/i, accept: "image/webp,image/jpeg,image/png,image/gif" },
} as const;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 4;

const notPublic = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) notPublic.addSubnet(net, bits, "ipv4");
// Inside the public IPv6 range: protocol/benchmark blocks, documentation, and 6to4 (which can wrap a private IPv4).
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) notPublic.addSubnet(net, bits, "ipv6");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !notPublic.check(ip, "ipv4");
  if (v === 6) return publicV6.check(ip, "ipv6") && !notPublic.check(ip, "ipv6");
  return false;
}

/** The address to fetch and store, or null if it isn't a normal public web address. */
export function cleanUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password || u.port || u.href.length > 2000) return null;
  const host = u.hostname;
  // Names only: real pages aren't shared as bare IP addresses, and "localhost" or "db" aren't on the web.
  if (host.startsWith("[") || isIP(host) || !host.includes(".") || /\.(local|localhost|internal|lan|home|arpa|test|invalid|onion)\.?$/i.test(host)) return null;
  u.hash = "";
  return u.href;
}

class Refused extends Error {}

/** `allow` and `clean` are only replaced in tests, to reach a local test server. */
export function webFetcher(opts: { allow?: (ip: string) => boolean; clean?: (url: string) => string | null; timeoutMs?: number } = {}): WebFetcher {
  const allow = opts.allow ?? isPublicAddress;
  const clean = opts.clean ?? cleanUrl;

  // Node connects to exactly what this returns, so a name can't point somewhere else after the check.
  const lookup: LookupFunction = (host, options, done) => {
    dnsLookup(host, { ...options, all: true }, (err, found) => {
      if (err) return done(err, "", 0);
      if (!found.length || !found.every((a) => allow(a.address))) return done(new Refused("not a public address"), "", 0);
      if (options.all) done(null, found);
      else done(null, found[0]!.address, found[0]!.family);
    });
  };

  const open = (url: string, accept: string, signal: AbortSignal) => new Promise<IncomingMessage>((resolve, reject) => {
    const req = (url.startsWith("https:") ? httpsRequest : httpRequest)(url, {
      lookup, signal, agent: false, maxHeaderSize: 32 * 1024,
      headers: { accept, "accept-encoding": "gzip, deflate, br", "accept-language": "en", "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" },
    });
    req.on("response", resolve).on("error", reject).end();
  });

  return {
    async get(start, { accept }) {
      const limit = LIMITS[accept];
      const signal = AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS); // for everything, redirects included
      let url = clean(start);
      try {
        for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
          const res = await open(url, limit.accept, signal);
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.destroy();
            url = URL.canParse(res.headers.location, url) ? clean(new URL(res.headers.location, url).href) : null;
            continue;
          }
          const type = res.headers["content-type"] ?? "";
          if (status !== 200 || !limit.types.test(type)) {
            res.destroy();
            if (status === 429 || status >= 500) throw new Error(`answered ${status}`);
            return null;
          }
          const body = await read(res, limit.bytes, limit.cut);
          return body && { url, type, body };
        }
        return null;
      } catch (e) {
        if (e instanceof Refused) return null;
        throw e;
      }
    },
  };
}

/** Read up to `max` bytes, counted after unpacking so a tiny file can't grow into gigabytes. */
async function read(res: IncomingMessage, max: number, cut: boolean): Promise<Buffer | null> {
  const unpack = { gzip: createGunzip, "x-gzip": createGunzip, deflate: createInflate, br: createBrotliDecompress }[res.headers["content-encoding"]?.toLowerCase() ?? ""];
  let stream: Readable = res;
  if (unpack) {
    const z = unpack();
    res.on("error", (e) => z.destroy(e));
    stream = res.pipe(z);
  }
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      parts.push(chunk);
      size += chunk.length;
      if (size > max) return cut ? Buffer.concat(parts).subarray(0, max) : null;
    }
    return Buffer.concat(parts);
  } finally {
    res.destroy();
  }
}
