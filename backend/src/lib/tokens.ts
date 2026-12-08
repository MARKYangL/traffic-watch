import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * There are no user accounts. Creating a link returns a random manage token, shown once.
 * Only its SHA-256 hash is stored, so a leaked table does not leak the ability to
 * read stats or delete links. Tokens have 192 bits of entropy, so a fast unsalted hash is fine.
 */
export function newToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Constant-time comparison, so response timing reveals nothing about the stored hash. */
export function verifyToken(token: string | undefined, storedHash: string | undefined): boolean {
  if (!token || !storedHash) return false;
  const a = Buffer.from(hashToken(token), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Reads "Authorization: Bearer <token>". */
export function bearer(headers: Record<string, string | undefined> | undefined): string | undefined {
  const h = headers?.authorization ?? headers?.Authorization;
  const m = h?.match(/^Bearer\s+(\S+)$/i);
  return m?.[1];
}

/** Hash of a visitor's IP for rate limiting, so raw IPs are never stored. */
export function hashIp(ip: string): string {
  return createHash("sha256").update("hop-ip:" + ip).digest("hex").slice(0, 32);
}
