/** Coarse, privacy-friendly facts about a click: no IPs, no full user agents. */

export type Device = "mobile" | "tablet" | "desktop" | "bot";

export function deviceOf(userAgent: string | undefined): Device {
  const ua = (userAgent ?? "").toLowerCase();
  if (!ua || /bot|crawler|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|curl|wget|python-requests|headless/.test(ua)) return "bot";
  if (/ipad|tablet|kindle|silk|(android(?!.*mobile))/.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|android|windows phone/.test(ua)) return "mobile";
  return "desktop";
}

/** Referring site as a bare host name ("news.ycombinator.com"), or "direct". */
export function referrerOf(referer: string | undefined): string {
  if (!referer) return "direct";
  try {
    const host = new URL(referer).hostname.toLowerCase().replace(/^www\./, "");
    return host.slice(0, 100) || "direct";
  } catch {
    return "direct";
  }
}

/** Day bucket in UTC, e.g. "2026-12-08". */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
