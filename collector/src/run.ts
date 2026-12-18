// Drives the deployed Lens traffic page over one recording and reads back its numbers.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import type { Page, Route } from "playwright";
import type { Calibration, Detector, LiveResult } from "./records.js";

/** Software WebGL (runners have no GPU) and autoplay without a user gesture. */
export const LAUNCH_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"];

/** Lens's view check as published: whether the camera is off its known views, and what the check saw. */
export type Moved = { ever: boolean; value: boolean; reason?: string | null; at?: { score: number; scale: number; dx: number; dy: number } | null };
export type Snapshot = {
  mediaSeconds: number; time: number; moved: Moved; tracks: number; speeds: number[]; towards: number; away: number; detector: string | null;
  detectorNote?: string | null; calibration: string | null; calibratedAt: number; preset: unknown;
} | null;
type Outcome = LiveResult | { moved: true; detail?: string } | { calibrating: true };

/** For the run log: what the view check saw when it called the camera moved (nothing of the picture). */
export function viewDetail(m: Moved): string | undefined {
  if (m.at) return `view check: best alignment ${m.at.score.toFixed(2)} at scale ${m.at.scale}, shift (${m.at.dx}, ${m.at.dy}) px of 160`;
  return m.reason ? `view check: ${m.reason}` : undefined;
}
const movedOutcome = (m: Moved): Outcome => { const detail = viewDetail(m); return detail ? { moved: true, detail } : { moved: true }; };

/**
 * The detector Lens is asked to use: its neural network. Named rather than left to Lens, which falls
 * back to background subtraction on a device too slow for the network: a busy runner must not change
 * the method in the middle of a series. Runners have no GPU, so Lens runs the network on the CPU
 * (WebAssembly SIMD), on every core when the page is cross-origin isolated (see isolated()).
 */
export const DETECTOR: Detector = "nn";

/**
 * Serves a Lens file with isolated() headers. The page is closed as soon as a window is decided (a
 * moved camera takes seconds), possibly while Lens still downloads a file such as its 4 MB network:
 * that request then fails with the page gone, which must not end the whole run.
 */
export async function forwardIsolated(route: Route): Promise<void> {
  try {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: isolated(res.headers()) });
  } catch {
    // the page or its request is gone (nothing left to serve); if the page is still there, the
    // request fails as a network error instead of hanging unanswered
    await route.abort().catch(() => {});
  }
}

/** A Lens response's headers, plus the two that make the page cross-origin isolated: shared memory
 * for its CPU network's worker threads. GitHub Pages cannot send them, so the collector adds them. */
export function isolated(headers: Record<string, string>): Record<string, string> {
  return { ...headers, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" };
}

/** The Lens page for one camera, fed from a recording served at `name`. */
export function lensUrl(lensBase: string, camId: string, name: string, presets?: string): string {
  return `${lensBase}/traffic.html?src=live&cam=${encodeURIComponent(camId)}&video=${name}&det=${DETECTOR}${presets ? `&presets=${presets}` : ""}&lang=en`;
}

/**
 * Opens Lens's live source for `camId` with the recording at `filePath`. The recording is served
 * from a same-origin path by intercepting the request, so a public page never reaches into the
 * runner's local network. Resolves when `mediaSeconds` of video have been analysed (or the file
 * has ended). A view the camera is not calibrated for is calibrated by Lens itself, which takes a
 * minute or so of the window; { moved: true } if that is not possible (the view could not be
 * checked or the calibration failed), { calibrating: true } if the window ended first. `presets`
 * are the views Lens has learned before ({ camId: [preset] }), served to it like the recording.
 */
export async function analyse(page: Page, lensBase: string, camId: string, filePath: string, mediaSeconds: number, timeoutMs: number, presets?: unknown): Promise<Outcome> {
  const body = readFileSync(filePath);
  const name = `__recording${extname(filePath)}`;
  const type = extname(filePath) === ".webm" ? "video/webm" : "video/mp4";
  await page.route(`${lensBase}/**`, forwardIsolated);
  // registered last, so it wins over the route above for the recording's path
  await page.route(`**/${name}`, (route) => route.fulfill({ status: 200, contentType: type, body }));
  const presetsName = presets ? "__presets.json" : undefined;
  if (presets) await page.route(`**/${presetsName}`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(presets) }));
  await page.goto(lensUrl(lensBase, camId, name, presetsName));
  const deadline = Date.now() + timeoutMs;
  let last: Snapshot = null, lastTime = -1, lastAdvance = Date.now();
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    const s: Snapshot = await page.evaluate(() => {
      const t = (window as any).__traffic;
      if (!t || t.mode !== "live") return null;
      return { mediaSeconds: t.mediaSeconds, time: t.time, moved: t.moved, tracks: t.stats.tracks, speeds: t.vehicles().map((v: any) => v.speed), towards: t.stats.towards, away: t.stats.away, detector: t.detector ?? null,
        detectorNote: t.detectorNote ?? null, calibration: t.calibration ?? null, calibratedAt: t.calibratedAt ?? 0, preset: t.preset ?? null };
    });
    if (!s) continue;
    // off a known view and not calibrating it: nothing this window can measure
    if (s.moved.value && s.calibration !== "calibrating") return movedOutcome(s.moved);
    last = s;
    if (s.time !== lastTime) { lastTime = s.time; lastAdvance = Date.now(); }
    if (s.mediaSeconds >= mediaSeconds) break;
    if (Date.now() - lastAdvance > 20_000) break; // the recording has ended (or playback stalled)
  }
  if (last && Date.now() >= deadline && last.mediaSeconds < mediaSeconds) throw new Error(`timed out on ${camId} after ${last.mediaSeconds.toFixed(0)} s`);
  // one more view check on the current frame: a turn in the last half minute is otherwise unseen
  const final = last ? await page.evaluate(() => (window as any).__traffic?.checkNow?.() ?? null) : null;
  return finishWindow(camId, last, mediaSeconds, final);
}

/** Below this share of the window analysed, playback stalled: an error, never a quiet road. */
export const MIN_ANALYSED = 0.8;

/** The record's numbers from the last snapshot, the window asked for and the final view check. */
export function finishWindow(camId: string, last: Snapshot, mediaSeconds: number, final: Moved | null): Outcome {
  if (!last) throw new Error(`Lens never started on ${camId}`);
  if (last.calibration === "calibrating") return { calibrating: true };
  if (final?.value) return movedOutcome(final);
  // measuring started when the view's calibration did: an automatic one leaves less of the recording
  const expected = Math.min(mediaSeconds, Math.max(0, last.time - last.calibratedAt));
  if (last.mediaSeconds < MIN_ANALYSED * expected || last.mediaSeconds === 0) throw new Error(`playback stalled on ${camId} after ${last.mediaSeconds.toFixed(0)} of ${expected.toFixed(0)} s`);
  if (last.detector !== DETECTOR) throw new Error(`Lens used the ${last.detector ?? "unknown"} detector on ${camId}, not ${DETECTOR}${last.detectorNote ? ` (${last.detectorNote})` : ""}`);
  const calibration: Calibration = last.calibration === "auto" ? "auto" : "registry";
  return { mediaSeconds: last.mediaSeconds, tracks: last.tracks, speeds: last.speeds, towards: last.towards, away: last.away, detector: DETECTOR, calibration, preset: last.preset ?? null };
}
