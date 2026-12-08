import { randomInt } from "node:crypto";

/**
 * Short codes are random, not sequential: sequential IDs leak how many links exist
 * and let anyone enumerate them.
 *
 * 7 base-62 characters = 62^7 ≈ 3.5 × 10^12 codes. Even with 10 million links stored,
 * a new random code collides with probability ≈ 10^7 / 3.5 × 10^12 ≈ 3 in a million.
 * Writes are conditional (attribute_not_exists), so a collision is detected and retried,
 * never overwritten.
 */
export const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const CODE_LENGTH = 7;

/** Cryptographically random code (crypto.randomInt is uniform, no modulo bias). */
export function newCode(length = CODE_LENGTH): string {
  let s = "";
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Custom aliases: 3–32 characters of letters, digits, "-" and "_". */
export const ALIAS_PATTERN = /^[A-Za-z0-9_-]{3,32}$/;

/** Paths that must never be taken by a link. */
export const RESERVED = new Set(["api", "admin", "health", "static", "assets", "favicon.ico", "robots.txt", "sitemap.xml", "index.html"]);

export function isValidAlias(alias: string): boolean {
  return ALIAS_PATTERN.test(alias) && !RESERVED.has(alias.toLowerCase());
}

/** Any code that could have been issued (random or alias). Used to reject junk before touching the database. */
export function isPlausibleCode(code: string): boolean {
  return ALIAS_PATTERN.test(code);
}
