// Views Lens has calibrated by itself, kept on the data branch (data/presets.json) and handed back to
// Lens at every run, so each pan-tilt-zoom preset is calibrated once rather than every hour. A preset
// is a 160 px gray thumbnail (base64) and four calibration points: the same kind of data as the
// camera registry, never a picture of the road at full size.

export const MAX_PRESETS = 3; // per camera, newest first (as Lens keeps them in a browser)

export type Preset = { key: string; size: number[]; refSize: number[]; ref: string; cal: { points: number[][]; cycles: number; dashCycleM: number; laneM: number; roi?: unknown }; flow?: string | null };
export type Presets = Record<string, Preset[]>;

const isPreset = (p: any): p is Preset =>
  p && typeof p.key === "string" && typeof p.ref === "string" && Array.isArray(p.size) && Array.isArray(p.refSize) && p.cal && Array.isArray(p.cal.points);

/** The stored text, with anything malformed dropped (a bad file must not stop collection). */
export function parsePresets(text: string): Presets {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return {}; }
  const out: Presets = {};
  if (!j || typeof j !== "object") return out;
  for (const [cam, list] of Object.entries(j as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter(isPreset);
    if (ok.length) out[cam] = ok.slice(0, MAX_PRESETS);
  }
  return out;
}

export function addPreset(all: Presets, cam: string, p: Preset): Presets {
  const rest = (all[cam] ?? []).filter((q) => q.key !== p.key);
  return { ...all, [cam]: [p, ...rest].slice(0, MAX_PRESETS) };
}
