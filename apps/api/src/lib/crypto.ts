import { createHmac, randomBytes, randomInt, timingSafeEqual, createHash } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { OTP_LENGTH } from "@voiceap/shared";

export const hashPassword = (password: string) => hash(password); // Argon2id defaults
export const verifyPassword = (passwordHash: string, password: string) => verify(passwordHash, password);

/** Cryptographically random numeric one-time code, e.g. "048213". */
export function generateOtp(): string {
  return randomInt(0, 10 ** OTP_LENGTH).toString().padStart(OTP_LENGTH, "0");
}

/** Codes are never stored in plain text: HMAC binds the code to its request id. */
export function hashOtp(secret: string, requestId: string, code: string): string {
  return createHmac("sha256", secret).update(`${requestId}:${code}`).digest("hex");
}

/** A stand-in for an email address that can be compared but not read back. */
export const hashEmail = (secret: string, email: string) => createHmac("sha256", secret).update(`email:${email.toLowerCase()}`).digest("hex");

/** The same for a network address. */
export const hashIp = (secret: string, ip: string) => createHmac("sha256", secret).update(`ip:${ip}`).digest("hex");

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export const newRefreshToken = () => randomBytes(32).toString("base64url");
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
