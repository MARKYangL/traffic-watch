/**
 * Validates and normalizes a destination URL.
 *
 * Only http(s) is allowed (no javascript:, data:, file:). Hosts that point into private
 * networks are rejected so the service cannot be used to bounce visitors to internal
 * addresses, and links back to the shortener itself are rejected to avoid redirect loops.
 */
export const MAX_URL_LENGTH = 2048;

export type UrlCheck = { ok: true; url: string } | { ok: false; reason: string };

export function checkDestination(input: unknown, ownHosts: string[] = []): UrlCheck {
  if (typeof input !== "string" || !input.trim()) return { ok: false, reason: "url is required" };
  const raw = input.trim();
  if (raw.length > MAX_URL_LENGTH) return { ok: false, reason: `url is longer than ${MAX_URL_LENGTH} characters` };

  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: "url is not valid" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: "only http and https links are allowed" };
  if (u.username || u.password) return { ok: false, reason: "links with credentials are not allowed" };

  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !host.includes(":")) return { ok: false, reason: "url must have a public host name" };
  if (isPrivateHost(host)) return { ok: false, reason: "links to private or local addresses are not allowed" };
  if (ownHosts.some((h) => h && host === h.toLowerCase())) return { ok: false, reason: "links to this shortener are not allowed" };

  return { ok: true, url: u.href };
}

function isPrivateHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;

  // IPv4 literal
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) ||           // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224                              // multicast and reserved
    );
  }

  // IPv6 literal
  if (host.includes(":")) {
    return host === "::" || host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80") || host.startsWith("::ffff:");
  }
  return false;
}
