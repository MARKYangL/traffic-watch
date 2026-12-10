// Records: one per camera per collection window, appended to a day file, never rewritten.

export const MPH = 0.44704; // m/s
export const OVER_LIMIT_MPH = 10; // speeding: more than this over the posted limit
export const IMPLAUSIBLE_MPH = 25;
export const MIN_MEASURED = 3; // fewer measured vehicles than this: the window's median is one or two cars
/** Flags that keep a window's speeds out of medians (they still count as vehicles). */
export const UNTRUSTED = ["few-vehicles", "implausible"]; // a median this far from the limit points at the calibration, or at congestion

/** The part of a Lens cameras.json entry the collector needs. */
export type Camera = { id: string; name: string; route: string; postedMph: number; stream?: string | null };

/** What the collector reads from the Lens page after a window (speeds in m/s). */
export type LiveResult = { mediaSeconds: number; tracks: number; speeds: number[]; towards: number; away: number; detector: Detector; calibration?: Calibration; preset?: unknown };

/** Where the window's calibration came from: the camera registry (by hand), or Lens's automatic
 * calibration of a view the registry does not know. Records written before it existed are all registry. */
export type Calibration = "registry" | "auto";

/** How Lens found the vehicles: its background-subtraction detector, or its neural network. Records
 * written before this field existed were all made with the background detector. */
export type Detector = "classic" | "nn";

/** moved: off the calibrated view and not calibrated automatically; calibrating: the window ended
 * while Lens was still calibrating a new view. */
export type SkipReason = "stream" | "moved" | "error" | "calibrating";
export type Speeds = { p10: number; p50: number; p90: number; mean: number };
export type Rec = {
  t: string;
  cam: string;
  status: "ok" | "skipped";
  reason: SkipReason | null;
  seconds: number;
  tracks: number;
  vehicles: number;
  speedMph: Speeds | null;
  speeding: number;
  postedMph: number;
  thresholdMph: number;
  towards: number;
  away: number;
  flags: string[];
  detector?: Detector | null; // absent from records written before it existed: those all used the background detector
  calibration?: Calibration | null; // absent from records written before it existed: those all used the registry
};

/** Linear interpolation between closest ranks (as numpy's default). */
export function percentile(sorted: number[], q: number): number {
  const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export function makeRecord(cam: Camera, t: Date, live: LiveResult | null, skip?: { reason: SkipReason }): Rec {
  const base = { t: t.toISOString(), cam: cam.id, postedMph: cam.postedMph, thresholdMph: cam.postedMph + OVER_LIMIT_MPH };
  if (!live || skip) {
    return { ...base, status: "skipped", reason: skip?.reason ?? "error", seconds: 0, tracks: 0, vehicles: 0, speedMph: null, speeding: 0, towards: 0, away: 0, flags: [], detector: null, calibration: null };
  }
  const mph = live.speeds.map((v) => v / MPH).sort((a, b) => a - b);
  const flags: string[] = [];
  let speedMph: Speeds | null = null;
  if (!mph.length) flags.push("no-vehicles");
  else {
    speedMph = {
      p10: round1(percentile(mph, 0.1)),
      p50: round1(percentile(mph, 0.5)),
      p90: round1(percentile(mph, 0.9)),
      mean: round1(mph.reduce((a, b) => a + b, 0) / mph.length),
    };
    if (mph.length < MIN_MEASURED) flags.push("few-vehicles");
    if (Math.abs(speedMph.p50 - cam.postedMph) > IMPLAUSIBLE_MPH) flags.push("implausible");
  }
  return {
    ...base, status: "ok", reason: null, seconds: Math.round(live.mediaSeconds), tracks: live.tracks, vehicles: mph.length,
    speedMph, speeding: mph.filter((v) => v > base.thresholdMph).length, towards: live.towards, away: live.away, flags, detector: live.detector,
    calibration: live.calibration ?? "registry",
  };
}

export function appendRecord(day: Rec[], rec: Rec): Rec[] {
  if (day.some((r) => r.t === rec.t && r.cam === rec.cam)) throw new Error(`duplicate record ${rec.cam} ${rec.t}`);
  return [...day, rec];
}

export const dayKey = (t: Date) => t.toISOString().slice(0, 10);

export type Agg = { samples: number; ok: number; skipped: Record<SkipReason, number>; auto: number; vehicles: number; p50Median: number | null; speedingShare: number | null };
export type Summary = { engineVersion: string; updated: string; days: string[]; cams: Record<string, { latest: Rec | null; last7: Agg; last30: Agg }> };

function aggregate(recs: Rec[]): Agg {
  const okRecs = recs.filter((r) => r.status === "ok");
  const skipped = { stream: 0, moved: 0, error: 0, calibrating: 0 };
  for (const r of recs) if (r.status === "skipped" && r.reason) skipped[r.reason]++;
  const vehicles = okRecs.reduce((a, r) => a + r.vehicles, 0);
  const p50s = okRecs.flatMap((r) => (r.speedMph && !r.flags.some((f) => UNTRUSTED.includes(f)) ? [r.speedMph.p50] : [])).sort((a, b) => a - b);
  return {
    samples: recs.length, ok: okRecs.length, skipped, auto: okRecs.filter((r) => r.calibration === "auto").length, vehicles,
    p50Median: p50s.length ? round1(percentile(p50s, 0.5)) : null,
    speedingShare: vehicles ? okRecs.reduce((a, r) => a + r.speeding, 0) / vehicles : null,
  };
}

export function buildSummary(days: Record<string, Rec[]>, cams: Camera[], engineVersion: string, now: Date): Summary {
  const all = Object.values(days).flat();
  const since = (d: number) => now.getTime() - d * 86400e3;
  const out: Summary = { engineVersion, updated: now.toISOString(), days: Object.keys(days).sort(), cams: {} };
  for (const c of cams) {
    const mine = all.filter((r) => r.cam === c.id).sort((a, b) => a.t.localeCompare(b.t));
    const within = (d: number) => mine.filter((r) => Date.parse(r.t) >= since(d));
    out.cams[c.id] = { latest: mine.at(-1) ?? null, last7: aggregate(within(7)), last30: aggregate(within(30)) };
  }
  return out;
}
