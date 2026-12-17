import { SignJWT, jwtVerify } from "jose";

const ISSUER = "voiceap";
const ACCESS_TTL = "15m";

export async function signAccessToken(secret: string, userId: string, sessionId: string): Promise<string> {
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TTL)
    .sign(new TextEncoder().encode(secret));
}

export async function verifyAccessToken(secret: string, token: string): Promise<{ userId: string; sessionId: string }> {
  const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), { issuer: ISSUER, algorithms: ["HS256"] });
  if (typeof payload.sub !== "string" || typeof payload.sid !== "string") throw new Error("malformed token");
  return { userId: payload.sub, sessionId: payload.sid };
}
