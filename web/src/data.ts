// Data for the dashboard: what the hourly collector publishes under ./data/, regrouped by the
// cameras' local time. Day files are keyed by UTC date; a local day spans two of them.
import type { Rec, SkipReason, Summary } from "../../collector/src/records";
import { UNTRUSTED } from "../../collector/src/records";

export type { Rec, Summary, SkipReason };
/** A window whose speeds are kept out of medians and charts (counts still stand). */
export const trusted = (r: Rec) => !r.flags.some((f) => UNTRUSTED.includes(f));
export const TZ = "America/Los_Angeles";

const fmt = new Map<string, Intl.DateTimeFormat>();
/** Local calendar parts of an instant in a time zone (hour 0-23, weekday 0 = Monday). */
export function localParts(t: Date | number, tz: string) {
  let f = fmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" });
    fmt.set(tz, f);
  }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
  const hour = Number(p.hour) % 24;
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    hour,
    weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday!),
  };
}

/**
 * The UTC day files needed to cover every local day from `from` to `to` (both instants, read in
 * `tz`). Walks the range hour by hour, which handles 23- and 25-hour days without special cases.
 */
export function localDayKeys(range: { from: Date; to: Date }, tz = TZ): string[] {
  const first = localParts(range.from, tz).day, last = localParts(range.to, tz).day;
  const keys = new Set<string>();
  // start a day and a half early and stop a day and a half late: enough to reach both local edges
  for (let t = range.from.getTime() - 36 * 3600e3; t <= range.to.getTime() + 36 * 3600e3; t += 3600e3) {
    const d = localParts(t, tz).day;
    if (d >= first && d <= last) keys.add(new Date(t).toISOString().slice(0, 10));
  }
  return [...keys].sort();
}

const median = (v: number[]) => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export type Hour = {
  detector: "nn" | "classic" | null; // which Lens detector measured it (null: nothing measured)
  calibration: "registry" | "auto" | null; // auto when any window in the hour used Lens's automatic calibration
  localHour: string; // "YYYY-MM-DD HH:00" in the cameras' time zone
  t: number; // first record's instant, for plotting
  p10: number | null;
  p50: number | null;
  p90: number | null;
  vehiclesPerHour: number | null; // an estimate: vehicles seen in the window, scaled to an hour
  speedingShare: number | null;
  vehicles: number;
  tracks: number; // raw count behind vehiclesPerHour
  seconds: number; // analysed seconds behind it
  flags: string[];
  status: "ok" | SkipReason;
};

/** One entry per local hour that has records, oldest first. */
export function groupHourly(recs: Rec[], tz = TZ): Hour[] {
  const by = new Map<string, Rec[]>();
  for (const r of [...recs].sort((a, b) => a.t.localeCompare(b.t))) {
    const p = localParts(new Date(r.t), tz);
    const k = `${p.day} ${String(p.hour).padStart(2, "0")}:00`;
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  return [...by].map(([localHour, rs]) => {
    const ok = rs.filter((r) => r.status === "ok");
    const sp = ok.flatMap((r) => (r.speedMph && trusted(r) ? [r.speedMph] : []));
    const seconds = ok.reduce((a, r) => a + r.seconds, 0), vehicles = ok.reduce((a, r) => a + r.vehicles, 0);
    return {
      localHour,
      t: Date.parse(rs[0]!.t),
      p10: median(sp.map((s) => s.p10)),
      p50: median(sp.map((s) => s.p50)),
      p90: median(sp.map((s) => s.p90)),
      vehiclesPerHour: seconds ? Math.round((ok.reduce((a, r) => a + r.tracks, 0) * 3600) / seconds) : null,
      speedingShare: vehicles ? ok.reduce((a, r) => a + r.speeding, 0) / vehicles : null,
      vehicles,
      tracks: ok.reduce((a, r) => a + r.tracks, 0),
      seconds,
      flags: [...new Set(ok.flatMap((r) => r.flags))],
      status: ok.length ? "ok" : (rs[0]!.reason ?? "error"),
      detector: ok.length ? (ok.at(-1)!.detector ?? "classic") : null, // records before the field: all classic
      calibration: ok.length ? (ok.some((r) => r.calibration === "auto") ? "auto" : "registry") : null, // before the field: all registry
    };
  });
}

/** Median p50 speed by local weekday (rows, Monday first) and hour (columns); NaN where empty. */
export function heatmap(recs: Rec[], tz = TZ): number[][] {
  const cells = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => [] as number[]));
  for (const r of recs) {
    if (r.status !== "ok" || !r.speedMph || !trusted(r)) continue;
    const p = localParts(new Date(r.t), tz);
    cells[p.weekday]![p.hour]!.push(r.speedMph.p50);
  }
  return cells.map((row) => row.map((v) => median(v) ?? NaN));
}

/* ---------------- fetching ---------------- */

export type CameraInfo = { id: string; name: string; route: string; direction: string; postedMph: number; place?: string; stream: string | null };
export const LENS = "https://markyangl.github.io/lens";

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return (await r.json()) as T;
}

/** The summary, or null when nothing has been collected yet (no file). */
export async function loadSummary(base: string): Promise<Summary | null> {
  const r = await fetch(`${base}data/summary.json`, { cache: "no-cache" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`summary: ${r.status}`);
  return (await r.json()) as Summary;
}

/** Records of one camera over the local days covering [from, to]; day files not on record are skipped. */
export async function loadRecords(base: string, available: string[], cam: string, range: { from: Date; to: Date }, tz = TZ): Promise<Rec[]> {
  const keys = localDayKeys(range, tz).filter((k) => available.includes(k));
  const days = await Promise.all(keys.map((k) => json<Rec[]>(`${base}data/days/${k}.json`)));
  const from = range.from.getTime() - 86400e3, to = range.to.getTime() + 86400e3;
  return days.flat().filter((r) => r.cam === cam && Date.parse(r.t) >= from && Date.parse(r.t) <= to);
}

/** Camera names and limits from the Lens registry; failure leaves the dashboard on bare ids. */
export async function loadCameras(): Promise<CameraInfo[]> {
  return (await json<{ cameras: CameraInfo[] }>(`${LENS}/cameras.json`)).cameras;
}
