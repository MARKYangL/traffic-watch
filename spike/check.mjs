// Throwaway feasibility check: can a GitHub runner record a Caltrans HLS stream,
// decode it in Chrome and run it through the deployed Lens video pipeline, and how fast?
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { writeFileSync, appendFileSync, readFileSync, statSync } from "node:fs";

const [url, secs = "60"] = process.argv.slice(2);
const base = url.slice(0, url.lastIndexOf("/") + 1);
const master = await (await fetch(url)).text();
const chunk = master.split("\n").find((l) => l && !l.startsWith("#"));
console.log("playlist", master.length, "bytes; chunklist", chunk);
const seen = new Set();
writeFileSync("seg.list", "");
const end = Date.now() + Number(secs) * 1000;
let n = 0;
while (Date.now() < end) {
  const cl = await (await fetch(base + chunk)).text();
  for (const s of cl.split("\n").filter((l) => l && !l.startsWith("#"))) {
    if (seen.has(s)) continue;
    seen.add(s);
    const buf = Buffer.from(await (await fetch(base + s)).arrayBuffer());
    writeFileSync(`seg${++n}.ts`, buf);
    appendFileSync("seg.list", `file 'seg${n}.ts'\n`);
  }
  await new Promise((r) => setTimeout(r, 2000));
}
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", "seg.list", "-c", "copy", "-movflags", "+faststart", "out.mp4"]);
console.log(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate:format=duration", "-of", "compact", "out.mp4"]).toString());
const mp4 = readFileSync("out.mp4");
console.log("mp4 bytes", statSync("out.mp4").size);

const browser = await chromium.launch({ channel: "chrome", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
// serve the recording in place of the bundled clip
await page.route(/media\/i495\.(webm|mp4)$/, (r) => r.fulfill({ status: 200, contentType: "video/mp4", body: mp4, headers: { "Access-Control-Allow-Origin": "*" } }));
await page.addInitScript(() => {
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__v = this; return play.call(this); };
  const rvfc = HTMLVideoElement.prototype.requestVideoFrameCallback;
  window.__cb = 0;
  HTMLVideoElement.prototype.requestVideoFrameCallback = function (f) { return rvfc.call(this, (n, m) => { window.__cb++; window.__pf = m.presentedFrames; f(n, m); }); };
});
await page.goto("https://markyangl.github.io/lens/traffic.html?src=video&lang=en");
console.log("canPlay h264", await page.evaluate(() => document.createElement("video").canPlayType('video/mp4; codecs="avc1.42E01E"')));
console.log("canPlay hls", JSON.stringify(await page.evaluate(() => document.createElement("video").canPlayType("application/vnd.apple.mpegurl"))));
await page.waitForFunction(() => window.__traffic && window.__traffic.mode === "video", null, { timeout: 120000 }).catch(() => console.log("no __traffic yet"));
const t0 = Date.now(), m0 = await page.evaluate(() => window.__traffic?.time ?? 0);
for (let i = 0; i < 24; i++) {
  await page.waitForTimeout(5000);
  console.log(JSON.stringify(await page.evaluate(() => ({ t: window.__traffic?.time?.toFixed(1), rate: window.__v?.playbackRate?.toFixed(3), cb: window.__cb, pf: window.__pf, ct: window.__v?.currentTime?.toFixed(1), dur: window.__v?.duration, paused: window.__v?.paused, ended: window.__v?.ended }))));
}
const r = await page.evaluate(() => ({ time: window.__traffic?.time, stats: window.__traffic?.stats, size: [document.querySelector("#view").width, document.querySelector("#view").height] }));
const R = (r.time - m0) / ((Date.now() - t0) / 1000);
console.log("view", r.size, "stats", JSON.stringify(r.stats));
console.log(`RATE R = ${R.toFixed(3)} media s / wall s`);
await browser.close();
