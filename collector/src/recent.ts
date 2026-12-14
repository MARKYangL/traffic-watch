// Collection is triggered hourly by an external scheduler and, now and then, by GitHub's own
// schedule as well. A run that finds a collection within the last few minutes skips itself, so an
// hour is not recorded twice.

/** True when the summary (data/summary.json text, or null if none) was updated less than `minutes` ago. */
export function collectedRecently(summaryText: string | null, now: Date, minutes: number): boolean {
  if (!summaryText) return false;
  let updated: number;
  try { updated = Date.parse((JSON.parse(summaryText) as { updated?: string }).updated ?? ""); } catch { return false; }
  return Number.isFinite(updated) && now.getTime() - updated < minutes * 60_000;
}
