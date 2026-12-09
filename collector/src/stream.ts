// Records a window of a live HLS stream to an mp4 on disk: segments are downloaded as they
// appear, concatenated and remuxed (no transcode, so the camera's own timestamps are kept).
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Probe = { duration: number; frames: number; fps: number };
export type Recording = { ok: boolean; seconds: number; reason?: "stream" };
export type RecordOptions = {
  fetchImpl?: typeof fetch;
  pollMs?: number;
  stallMs?: number; // give up when no new segment arrives for this long
  remux?: (tsFile: string, mp4File: string, seconds: number) => Promise<Probe>;
};

/** ffmpeg remux, then ffprobe: real duration, decoded frame count and nominal frame rate. */
export async function ffmpegRemux(tsFile: string, mp4File: string): Promise<Probe> {
  await run("ffmpeg", ["-loglevel", "error", "-y", "-i", tsFile, "-c", "copy", "-movflags", "+faststart", mp4File]);
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames,r_frame_rate:format=duration", "-of", "json", mp4File]);
  const j = JSON.parse(stdout);
  const [num, den] = String(j.streams[0].r_frame_rate).split("/").map(Number);
  return { duration: Number(j.format.duration), frames: Number(j.streams[0].nb_read_frames), fps: num! / (den || 1) };
}

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function recordStream(playlistUrl: string, seconds: number, outFile: string, opts: RecordOptions = {}): Promise<Recording> {
  const { fetchImpl = fetch, pollMs = 2000, stallMs = 20000, remux = ffmpegRemux } = opts;
  const fail: Recording = { ok: false, seconds: 0, reason: "stream" };
  const base = playlistUrl.slice(0, playlistUrl.lastIndexOf("/") + 1);
  const tsFile = outFile.replace(/\.mp4$/, "") + ".ts";
  try {
    const master = await fetchImpl(playlistUrl);
    if (!master.ok) return fail;
    const chunk = lines(await master.text()).find((l) => !l.startsWith("#"));
    if (!chunk) return fail;
    writeFileSync(tsFile, "");
    const seen = new Set<string>(), hashes = new Set<string>();
    let recorded = 0, lastNew = Date.now();
    while (recorded < seconds) {
      const res = await fetchImpl(base + chunk);
      if (!res.ok) return fail;
      let dur = 0;
      for (const l of lines(await res.text())) {
        if (l.startsWith("#EXTINF:")) dur = parseFloat(l.slice(8));
        else if (!l.startsWith("#") && !seen.has(l)) {
          seen.add(l);
          const seg = await fetchImpl(base + l);
          if (!seg.ok) return fail;
          const bytes = new Uint8Array(await seg.arrayBuffer());
          hashes.add(createHash("sha1").update(bytes).digest("hex"));
          appendFileSync(tsFile, bytes);
          recorded += dur;
          lastNew = Date.now();
        }
      }
      if (recorded >= seconds) break;
      if (Date.now() - lastNew > stallMs) return fail; // the stream stopped growing
      await sleep(pollMs);
    }
    if (seen.size > 1 && hashes.size === 1) return fail; // every segment identical: a frozen encoder
    const p = await remux(tsFile, outFile, recorded);
    // the timeline must be whole: enough media, and frames that fill it at the nominal rate
    if (!(p.duration >= 0.8 * seconds) || Math.abs(p.frames / p.fps - p.duration) > 0.1 * p.duration) return fail;
    return { ok: true, seconds: p.duration };
  } catch {
    return fail;
  } finally {
    rmSync(tsFile, { force: true });
  }
}
