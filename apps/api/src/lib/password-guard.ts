import { isIPv6 } from "node:net";
import type { Queryable, Sql } from "../db/client.js";
import { hashEmail, hashIp, hashPassword, verifyPassword } from "./crypto.js";
import { ApiError } from "./errors.js";
import { newId } from "./ids.js";

const MINUTE = 60_000;
/** One account from one network. Low, because it only ever stops the person (or thief) who is typing. */
const PAIR = { max: 10, ms: 15 * MINUTE };
/** One account from anywhere, for guessing spread over many networks. Higher, so locking someone else out takes real effort. */
const ACCOUNT = { max: 50, ms: 60 * MINUTE };
/** One network, any account, for trying a common password on everyone. High: all of campus Wi-Fi can look like one address. */
const NETWORK = { max: 300, ms: 15 * MINUTE };
const LONGEST_MS = 60 * MINUTE;

/** IPv6 customers get a whole /64 to pick from, so count that as one network. */
export function networkOf(ip: string): string {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1]!;
  if (!isIPv6(ip)) return ip;
  const [head = "", tail] = ip.split("%")[0]!.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

// Checked when there is no account, so the answer takes as long as it does for a real one.
let decoy: Promise<string> | undefined;

interface Guess { email: string; ip: string; password: string; passwordHash: string | null }

/**
 * Check a password, counting wrong ones. Throws 429 when there have been too many, even if this one is right:
 * otherwise the answer would tell a guesser they had found it.
 */
export async function checkPassword(d: { sql: Sql; secret: string; now: Date }, g: Guess): Promise<boolean> {
  const { sql, now } = d;
  const emailHash = hashEmail(d.secret, g.email);
  const ipHash = hashIp(d.secret, networkOf(g.ip));
  const id = newId();
  // Counted before checking, so sending many guesses at the same moment doesn't slip past the limit.
  await sql`INSERT INTO password_attempts (id, email_hash, ip_hash, created_at) VALUES (${id}, ${emailHash}, ${ipHash}, ${now})`;

  const since = (ms: number) => new Date(now.getTime() - ms);
  // For each limit: the attempt that has to get old enough before there is room for another.
  const [full] = await sql<{ pair: Date | null; account: Date | null; network: Date | null }[]>`
    SELECT
      (SELECT created_at FROM password_attempts WHERE email_hash = ${emailHash} AND ip_hash = ${ipHash} AND id <> ${id} AND created_at > ${since(PAIR.ms)}
       ORDER BY created_at DESC OFFSET ${PAIR.max - 1} LIMIT 1) AS pair,
      (SELECT created_at FROM password_attempts WHERE email_hash = ${emailHash} AND id <> ${id} AND created_at > ${since(ACCOUNT.ms)}
       ORDER BY created_at DESC OFFSET ${ACCOUNT.max - 1} LIMIT 1) AS account,
      (SELECT created_at FROM password_attempts WHERE ip_hash = ${ipHash} AND id <> ${id} AND created_at > ${since(NETWORK.ms)}
       ORDER BY created_at DESC OFFSET ${NETWORK.max - 1} LIMIT 1) AS network`;
  const ends = (at: Date | null, ms: number) => (at ? at.getTime() + ms : 0);
  const account = Math.max(ends(full!.pair, PAIR.ms), ends(full!.account, ACCOUNT.ms));
  const until = Math.max(account, ends(full!.network, NETWORK.ms));
  if (until) {
    // Not counted: trying again while locked doesn't make the wait longer.
    await sql`DELETE FROM password_attempts WHERE id = ${id}`;
    const minutes = Math.max(1, Math.ceil((until - now.getTime()) / MINUTE));
    const wait = `Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    throw new ApiError(429, "rate_limited",
      until === account ? `Too many wrong passwords. ${wait}, or reset your password.` : `Too many wrong passwords from this network. ${wait}.`,
      { retryAt: new Date(until) });
  }

  const ok = await verifyPassword(g.passwordHash ?? (await (decoy ??= hashPassword("nobody has this password"))), g.password);
  if (!ok || !g.passwordHash) return false;
  // Only this network's count: someone else guessing elsewhere is still counted.
  await sql`DELETE FROM password_attempts WHERE email_hash = ${emailHash} AND ip_hash = ${ipHash}`;
  return true;
}

/** A new password makes the old guesses meaningless, and lets a locked-out owner straight in. */
export const forgetAttempts = (tx: Queryable, secret: string, email: string) =>
  tx`DELETE FROM password_attempts WHERE email_hash = ${hashEmail(secret, email)}`;

export const sweepAttempts = (sql: Sql, now: Date) =>
  sql`DELETE FROM password_attempts WHERE created_at <= ${new Date(now.getTime() - LONGEST_MS)}`;
