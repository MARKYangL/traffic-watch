// Drives the deployed Lens traffic page over one recording and reads back its numbers.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import type { Page } from "playwright";
import type { Detector, LiveResult } from "./records.js";

/** Software WebGL (runners have no GPU) and autoplay without a user gesture. */
export const LAUNCH_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"];

export type Snapshot = { mediaSeconds: number; time: number; moved: { ever: boolean }; tracks: number; speeds: number[]; towards: number; away: number; detector: string | null } | null;

/**
 * The detector Lens is asked to use: its neural network. Named rather than left to Lens, which falls
 * back to background subtraction on a device too slow for the network: a busy runner must not change
 * the method in the middle of a series. Runners have no GPU, so Lens runs the network on the CPU
 * (WebAssembly SIMD), on every core when the page is cross-origin isolated (see isolated()).
 */
export const DETECTOR: Detector = "nn";

/** A Lens response's headers, plus the two that make the page cross-origin isolated: shared memory
 * for its CPU network's worker threads. GitHub Pages cannot send them, so the collector adds them. */
export function isolated(headers: Record<string, string>): Record<string, string> {
  return { ...headers, "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" };
}

/** The Lens page for one camera, fed from a recording served at `name`. */
export function lensUrl(lensBase: string, camId: string, name: string): string {
  return `${lensBase}/traffic.html?src=live&cam=${encodeURIComponent(camId)}&video=${name}&det=${DETECTOR}&lang=en`;
}

/**
 * Opens Lens's live source for `camId` with the recording at `filePath`. The recording is served
 * from a same-origin path by intercepting the request, so a public page never reaches into the
 * runner's local network. Resolves when `mediaSeconds` of video have been analysed (or the file
 * has ended), or with { moved: true } if the camera was ever off its calibrated view.
 */
export async function analyse(page: Page, lensBase: string, camId: string, filePath: string, mediaSeconds: number, timeoutMs: number): Promise<LiveResult | { moved: true }> {
  const body = readFileSync(filePath);
  const name = `__recording${extname(filePath)}`;
  const type = extname(filePath) === ".webm" ? "video/webm" : "video/mp4";
  await page.route(`${lensBase}/**`, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: isolated(res.headers()) });
  });
  // registered last, so it wins over the route above for the recording's path
  await page.route(`**/${name}`, (route) => route.fulfill({ status: 200, contentType: type, body }));
  await page.goto(lensUrl(lensBase, camId, name));
  const deadline = Date.now() + timeoutMs;
  let last: Snapshot = null, lastTime = -1, lastAdvance = Date.now();
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    const s: Snapshot = await page.evaluate(() => {
      const t = (window as any).__traffic;
      if (!t || t.mode !== "live") return null;
      return { mediaSeconds: t.mediaSeconds, time: t.time, moved: t.moved, tracks: t.stats.tracks, speeds: t.vehicles().map((v: any) => v.speed), towards: t.stats.towards, away: t.stats.away, detector: t.detector ?? null };
    });
    if (!s) continue;
    if (s.moved.ever) return { moved: true };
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
export function finishWindow(camId: string, last: Snapshot, mediaSeconds: number, final: { ever: boolean } | null): LiveResult | { moved: true } {
  if (!last) throw new Error(`Lens never started on ${camId}`);
  if (final?.ever) return { moved: true };
  if (last.mediaSeconds < MIN_ANALYSED * mediaSeconds) throw new Error(`playback stalled on ${camId} after ${last.mediaSeconds.toFixed(0)} of ${mediaSeconds} s`);
  if (last.detector !== DETECTOR) throw new Error(`Lens used the ${last.detector ?? "unknown"} detector on ${camId}, not ${DETECTOR}`);
  return { mediaSeconds: last.mediaSeconds, tracks: last.tracks, speeds: last.speeds, towards: last.towards, away: last.away, detector: DETECTOR };
}
