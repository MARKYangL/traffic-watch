// Drives the deployed Lens traffic page over one recording and reads back its numbers.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import type { Page } from "playwright";
import type { LiveResult } from "./records.js";

/** Software WebGL (runners have no GPU) and autoplay without a user gesture. */
export const LAUNCH_ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"];

type Snapshot = { mediaSeconds: number; time: number; moved: { ever: boolean }; tracks: number; speeds: number[]; towards: number; away: number } | null;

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
  await page.route(`**/${name}`, (route) => route.fulfill({ status: 200, contentType: type, body }));
  await page.goto(`${lensBase}/traffic.html?src=live&cam=${encodeURIComponent(camId)}&video=${name}&lang=en`);
  const deadline = Date.now() + timeoutMs;
  let last: Snapshot = null, lastTime = -1, lastAdvance = Date.now();
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    const s: Snapshot = await page.evaluate(() => {
      const t = (window as any).__traffic;
      if (!t || t.mode !== "live") return null;
      return { mediaSeconds: t.mediaSeconds, time: t.time, moved: t.moved, tracks: t.stats.tracks, speeds: t.vehicles().map((v: any) => v.speed), towards: t.stats.towards, away: t.stats.away };
    });
    if (!s) continue;
    if (s.moved.ever) return { moved: true };
    last = s;
    if (s.time !== lastTime) { lastTime = s.time; lastAdvance = Date.now(); }
    if (s.mediaSeconds >= mediaSeconds) break;
    if (Date.now() - lastAdvance > 20_000) break; // the recording has ended (or playback stalled)
  }
  if (!last) throw new Error(`Lens never started on ${camId}`);
  if (Date.now() >= deadline && last.mediaSeconds < mediaSeconds) throw new Error(`timed out on ${camId} after ${last.mediaSeconds.toFixed(0)} s`);
  return { mediaSeconds: last.mediaSeconds, tracks: last.tracks, speeds: last.speeds, towards: last.towards, away: last.away };
}
