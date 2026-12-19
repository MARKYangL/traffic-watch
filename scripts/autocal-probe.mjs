// One-off check: can Lens calibrate the live I-105 camera by itself, in the collector's environment?
// Records a window, plays it to the deployed Lens with ?autocal=1 (the registry calibration ignored)
// and the network detector, and prints each attempt's result. Nothing is committed or published.
// usage: node scripts/autocal-probe.mjs [camId] [seconds]
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { recordStream } from "../collector/dist/stream.js";
import { LAUNCH_ARGS, forwardIsolated } from "../collector/dist/run.js";

const camId = process.argv[2] || "d7-301", seconds = Number(process.argv[3] || 240);
const lens = "https://markyangl.github.io/lens";
const cam = (await (await fetch(`${lens}/cameras.json`)).json()).cameras.find((c) => c.id === camId);
const tmp = mkdtempSync(join(tmpdir(), "probe-")), file = join(tmp, "rec.mp4");
const rec = await recordStream(cam.stream, seconds, file);
console.log(`recording: ${JSON.stringify(rec)}`);
if (!rec.ok) process.exit(1);
const browser = await chromium.launch({ channel: process.env.LENS_CHROME_CHANNEL || undefined, args: LAUNCH_ARGS });
const page = await browser.newPage();
page.on("console", (m) => { if (/automatic calibration/.test(m.text())) console.log(`  lens: ${m.text().slice(0, 600)}`); });
await page.route(`${lens}/**`, forwardIsolated);
await page.route("**/__recording.mp4", (r) => r.fulfill({ status: 200, contentType: "video/mp4", body: readFileSync(file) }));
await page.goto(`${lens}/traffic.html?src=live&cam=${camId}&video=__recording.mp4&det=nn&autocal=1&debug=1&lang=en`);
const deadline = Date.now() + 30 * 60_000;
let seen = 0, lastT = -1, still = Date.now(), s = null;
while (Date.now() < deadline) {
  await page.waitForTimeout(3000);
  s = await page.evaluate(() => { const t = window.__traffic; return t && { time: t.time, cal: t.calibration, autocal: t.autocal, det: t.detector, note: t.detectorNote, measured: t.stats.measured, tracks: t.stats.tracks, median: t.stats.medianSpeed, calibratedAt: t.calibratedAt }; });
  if (!s) continue;
  if (s.autocal && s.autocal.attempts !== seen) { seen = s.autocal.attempts; console.log(`attempt ${seen} at ${s.time.toFixed(0)} s (${s.det}): ${s.autocal.ok ? "ok" : s.autocal.reason} ${JSON.stringify(s.autocal.checks)}`); }
  if (s.time !== lastT) { lastT = s.time; still = Date.now(); }
  if (Date.now() - still > 30_000) break; // the recording has ended
}
console.log(`result: calibration ${s?.cal}, detector ${s?.det}${s?.note ? ` (${s.note})` : ""}, ${s?.tracks} tracks, ${s?.measured} measured, median ${s?.median ? (s.median / 0.44704).toFixed(1) + " mph" : "–"}`);
await browser.close();
rmSync(tmp, { recursive: true, force: true });
