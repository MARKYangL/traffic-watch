// Records a window of a live HLS stream to an mp4 on disk: segments are downloaded as they
// appear, concatenated and remuxed (no transcode, so the camera's own timestamps are kept).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number; frames: number; fps: number; frozen: number }; // frozen: seconds of unchanging picture
export type Recording = { ok: boolean; seconds: number; reason?: "stream"; detail?: string }; // detail: for the log only
export type RecordOptions = {
  fetchImpl?: typeof fetch;
  pollMs?: number;
  stallMs?: number; // give up when no new segment arrives for this long
  retryMs?: number; // wait before retrying a transient failure
  remux?: (tsFile: string, mp4File: string, seconds: number) => Promise<Probe>;
};

/** Above this share of frozen picture a recording is a stalled encoder, not a quiet road. */
export const MAX_FROZEN = 0.2;

/**
 * ffmpeg remux, then ffprobe: real duration, decoded frame count and nominal frame rate; then
 * freezedetect: a frozen encoder keeps writing fresh timestamps, so only the picture shows it.
 * Sensor noise keeps even an empty road above the -60 dB threshold.
 */
export async function ffmpegRemux(tsFile: string, mp4File: string): Promise<Probe> {
  await run("ffmpeg", ["-loglevel", "error", "-y", "-i", tsFile, "-c", "copy", "-movflags", "+faststart", mp4File]);
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames,r_frame_rate:format=duration", "-of", "json", mp4File]);
  const j = JSON.parse(stdout);
  const [num, den] = String(j.streams[0].r_frame_rate).split("/").map(Number);
  const fz = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", mp4File, "-vf", "freezedetect=n=-60dB:d=5", "-map", "0:v:0", "-f", "null", "-"]);
  const frozen = [...fz.stderr.matchAll(/freeze_duration: ([\d.]+)/g)].reduce((a, m) => a + Number(m[1]), 0);
  // a freeze still running at the end has a start but no duration line
  const open = /freeze_start: ([\d.]+)(?![\s\S]*freeze_end)/.exec(fz.stderr);
  const duration = Number(j.format.duration);
  return { duration, frames: Number(j.streams[0].nb_read_frames), fps: num! / (den || 1), frozen: frozen + (open ? duration - Number(open[1]) : 0) };
}

/** Transient answers (a segment not yet on this edge, a busy server) are retried; a refusal (403) never is. */
const TRANSIENT = new Set([404, 500, 502, 503, 504]);
const RETRIES = 2;

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function recordStream(playlistUrl: string, seconds: number, outFile: string, opts: RecordOptions = {}): Promise<Recording> {
  const { fetchImpl = fetch, pollMs = 2000, stallMs = 20000, retryMs = 1000, remux = ffmpegRemux } = opts;
  const get = async (u: string) => {
    for (let i = 0; ; i++) {
      const res = await fetchImpl(u);
      if (res.ok || i === RETRIES || !TRANSIENT.has(res.status)) return res;
      await sleep(retryMs);
    }
  };
  const fail = (detail: string): Recording => ({ ok: false, seconds: 0, reason: "stream", detail });
  const base = playlistUrl.slice(0, playlistUrl.lastIndexOf("/") + 1);
  const tsFile = outFile.replace(/\.mp4$/, "") + ".ts";
  try {
    const master = await fetchImpl(playlistUrl);
    if (!master.ok) return fail(`playlist HTTP ${master.status}`);
    const chunk = lines(await master.text()).find((l) => !l.startsWith("#"));
    if (!chunk) return fail("playlist names no chunk list");
    writeFileSync(tsFile, "");
    const seen = new Set<string>(), hashes = new Set<string>();
    let recorded = 0, lastNew = Date.now();
    while (recorded < seconds) {
      const res = await get(base + chunk);
      if (!res.ok) return fail(`chunk list HTTP ${res.status}`);
      let dur = 0;
      for (const l of lines(await res.text())) {
        if (l.startsWith("#EXTINF:")) dur = parseFloat(l.slice(8));
        else if (!l.startsWith("#") && !seen.has(l)) {
          seen.add(l);
          const seg = await get(base + l);
          if (!seg.ok) return fail(`segment HTTP ${seg.status}`);
          const bytes = new Uint8Array(await seg.arrayBuffer());
          hashes.add(createHash("sha1").update(bytes).digest("hex"));
          appendFileSync(tsFile, bytes);
          recorded += dur;
          lastNew = Date.now();
        }
      }
      if (recorded >= seconds) break;
      if (Date.now() - lastNew > stallMs) return fail(`stopped growing after ${recorded.toFixed(0)} s`);
      await sleep(pollMs);
    }
    if (seen.size > 1 && hashes.size === 1) return fail("every segment identical (frozen encoder)");
    const p = await remux(tsFile, outFile, recorded);
    // the timeline must be whole: enough media, and frames that fill it at the nominal rate
    if (!(p.duration >= 0.8 * seconds) || Math.abs(p.frames / p.fps - p.duration) > 0.1 * p.duration) return fail(`broken timeline: ${p.duration.toFixed(1)} s, ${p.frames} frames at ${p.fps.toFixed(1)} fps`);
    if (p.frozen > MAX_FROZEN * p.duration) return fail(`picture frozen for ${p.frozen.toFixed(0)} of ${p.duration.toFixed(0)} s`);
    return { ok: true, seconds: p.duration };
  } catch (e) {
    return fail(`error: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    rmSync(tsFile, { force: true });
  }
}
