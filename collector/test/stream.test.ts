import { describe, expect, test } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { ffmpegRemux, recordStream, type Probe } from "../src/stream.js";

const MASTER = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nchunklist_w1.m3u8\n";
const out = () => join(mkdtempSync(join(tmpdir(), "tw-")), "out.mp4");

/** A fake HLS server: each chunklist request reveals one more 10 s segment, up to `max`. */
function fakeStream({ max = 10, same = false, status = 200, flaky = {} as Record<string, number[]> } = {}) {
  let shown = 3;
  const fetchImpl = async (url: string | URL) => {
    const u = String(url);
    if (status !== 200) return new Response("", { status });
    if (u.endsWith("playlist.m3u8")) return new Response(MASTER);
    if (u.includes("chunklist")) {
      const first = Math.max(0, shown - 3);
      const segs = Array.from({ length: shown - first }, (_, i) => `#EXTINF:10.0,\nmedia_${first + i}.ts`).join("\n");
      shown = Math.min(max, shown + 1);
      return new Response(`#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:${first}\n${segs}\n`);
    }
    const name = u.split("/").pop()!;
    const fails = flaky[name];
    if (fails?.length) return new Response("", { status: fails.shift()! });
    const n = Number(u.match(/media_(\d+)\.ts/)![1]);
    return new Response(new Uint8Array(1000).fill(same ? 7 : n));
  };
  return fetchImpl as typeof fetch;
}
// remux stand-in: reports what a well-formed recording of the downloaded segments would contain
const goodProbe = async (_ts: string, _mp4: string, seconds: number): Promise<Probe> => ({ duration: seconds, frames: seconds * 15, fps: 15, frozen: 0 });

describe("recordStream", () => {
  const url = "https://example.test/D7/CCTV-1.stream/playlist.m3u8";

  test("records a growing stream until the window is covered", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream(), pollMs: 1, stallMs: 200, remux: goodProbe });
    expect(r.ok).toBe(true);
    expect(r.seconds).toBeGreaterThanOrEqual(40);
  });

  test("a stream that stops growing is a stream failure", async () => {
    const r = await recordStream(url, 60, out(), { fetchImpl: fakeStream({ max: 3 }), pollMs: 1, stallMs: 50, remux: goodProbe });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/stopped growing/);
  });

  test("identical segments (a frozen encoder) are a stream failure", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream({ same: true }), pollMs: 1, stallMs: 200, remux: goodProbe });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/identical/);
  });

  test("an offline camera is a stream failure", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream({ status: 404 }), pollMs: 1, stallMs: 50, remux: goodProbe });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/404/);
  });

  test("a segment that fails once and then loads is retried", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream({ flaky: { "media_1.ts": [404], "media_2.ts": [503] } }), pollMs: 1, stallMs: 200, retryMs: 1, remux: goodProbe });
    expect(r.ok).toBe(true);
  });

  test("a segment that keeps failing is a stream failure", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream({ flaky: { "media_2.ts": [404, 404, 404, 404] } }), pollMs: 1, stallMs: 200, retryMs: 1, remux: goodProbe });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/segment HTTP 404/);
  });

  test("a refused request (403) is not retried", async () => {
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream({ flaky: { "media_1.ts": [403] } }), pollMs: 1, stallMs: 200, retryMs: 1, remux: goodProbe });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/segment HTTP 403/);
  });

  test("a broken timeline (frames do not fill the duration) is a stream failure", async () => {
    const broken = async (): Promise<Probe> => ({ duration: 10, frames: 600, fps: 15, frozen: 0 });
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream(), pollMs: 1, stallMs: 200, remux: broken });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/timeline/);
  });

  test("a picture that stops changing (frozen encoder, fresh timestamps) is a stream failure", async () => {
    const frozen = async (_ts: string, _mp4: string, seconds: number): Promise<Probe> => ({ duration: seconds, frames: seconds * 15, fps: 15, frozen: 0.5 * seconds });
    const r = await recordStream(url, 40, out(), { fetchImpl: fakeStream(), pollMs: 1, stallMs: 200, remux: frozen });
    expect(r).toMatchObject({ ok: false, reason: "stream" });
    expect(r.detail).toMatch(/frozen/);
  });
});

const hasFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();
describe.skipIf(!hasFfmpeg)("ffmpegRemux", () => {
  const clip = (filter: string) => {
    const ts = join(mkdtempSync(join(tmpdir(), "tw-")), "in.ts");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", filter, "-t", "20", "-r", "15", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "mpegts", ts]);
    return ts;
  };
  test("measures how long the picture was frozen", async () => {
    const p = await ffmpegRemux(clip("color=c=gray:s=320x180"), out());
    expect(p.duration).toBeGreaterThan(19);
    expect(p.frozen).toBeGreaterThan(15);
  });
  test("a moving picture is not frozen", async () => {
    const p = await ffmpegRemux(clip("testsrc2=s=320x180"), out());
    expect(p.frozen).toBeLessThan(1);
  });
});
