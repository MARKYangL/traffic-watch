// One collection run: record every camera at once (the streams are live, so this costs only the
// window), then analyse the recordings one after another. Each camera ends up with exactly one
// record, whatever happens to the others.
import { makeRecord, type Camera, type LiveResult, type Rec } from "./records.js";

export const WARMUP_S = 15; // recorded on top of the window: Lens's background model settles first

export type Recorded = { ok: boolean; seconds: number; file?: string; reason?: "stream" };
export type CollectDeps = {
  record: (cam: Camera) => Promise<Recorded>;
  analyse: (cam: Camera, file: string, seconds: number) => Promise<LiveResult | { moved: true; detail?: string } | { calibrating: true }>;
  remove: (file: string) => void;
};

export async function collectAll(cams: Camera[], t: Date, seconds: number, deps: CollectDeps): Promise<Rec[]> {
  const recordings = await Promise.all(cams.map((c) => deps.record(c).catch((): Recorded => ({ ok: false, seconds: 0, reason: "stream" }))));
  const out: Rec[] = [];
  for (const [i, cam] of cams.entries()) {
    const rec = recordings[i]!;
    if (!rec.ok || !rec.file) { out.push(makeRecord(cam, t, null, { reason: "stream" })); continue; }
    try {
      const r = await deps.analyse(cam, rec.file, Math.min(seconds, rec.seconds - WARMUP_S / 2));
      if ("moved" in r && r.detail) console.log(`${cam.id}: ${r.detail}`);
      out.push("moved" in r ? makeRecord(cam, t, null, { reason: "moved" }) : "calibrating" in r ? makeRecord(cam, t, null, { reason: "calibrating" }) : makeRecord(cam, t, r));
    } catch (e) {
      console.log(`${cam.id}: analysis failed: ${e instanceof Error ? e.message : String(e)}`);
      out.push(makeRecord(cam, t, null, { reason: "error" }));
    } finally {
      deps.remove(rec.file); // nothing of the video is kept
    }
  }
  return out;
}
