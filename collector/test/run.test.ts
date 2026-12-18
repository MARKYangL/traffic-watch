import { describe, expect, test } from "vitest";
import { finishWindow, lensUrl, DETECTOR, isolated, forwardIsolated, viewDetail } from "../src/run.js";

const snap = (mediaSeconds: number) => ({ mediaSeconds, time: 195, moved: { ever: false, value: false }, tracks: 5, speeds: [30], towards: 3, away: 2, detector: "nn", calibration: "registry", calibratedAt: 0, preset: null });

describe("finishWindow", () => {
  test("a full window gives its numbers", () => {
    expect(finishWindow("c", snap(180), 180, { ever: false, value: false })).toEqual({ mediaSeconds: 180, tracks: 5, speeds: [30], towards: 3, away: 2, detector: "nn", calibration: "registry", preset: null });
  });
  test("playback that stalled short of 80% of the window is an error, not a quiet road", () => {
    expect(() => finishWindow("c", snap(40), 180, { ever: false, value: false })).toThrow(/stalled/);
  });
  test("a turn caught by the last check makes the window moved", () => {
    expect(finishWindow("c", snap(180), 180, { ever: true, value: true })).toEqual({ moved: true });
  });
  test("an earlier turn that Lens has since calibrated is not a moved window", () => {
    const r = finishWindow("c", { ...snap(180), calibration: "auto", preset: { key: "auto:1" } }, 180, { ever: true, value: false });
    expect(r).toMatchObject({ calibration: "auto", preset: { key: "auto:1" } });
  });
  test("a window that ends while Lens is still calibrating is skipped as calibrating", () => {
    expect(finishWindow("c", { ...snap(0), calibration: "calibrating" }, 180, { ever: true, value: true })).toEqual({ calibrating: true });
  });
  test("an automatic window is judged on the time left after calibrating", () => {
    // calibrated 60 s into a 195 s recording: 120 s measured is the whole of what was left
    expect(finishWindow("c", { ...snap(120), calibration: "auto", calibratedAt: 60 }, 180, { ever: true, value: false })).toMatchObject({ mediaSeconds: 120, calibration: "auto" });
    expect(() => finishWindow("c", { ...snap(60), calibration: "auto", calibratedAt: 60 }, 180, { ever: true, value: false })).toThrow(/stalled/);
  });
  test("Lens never starting is an error", () => {
    expect(() => finishWindow("c", null, 180, null)).toThrow(/never started/);
  });
});

describe("lensUrl", () => {
  test("names the detector, so a faster runner cannot change the method mid-series", () => {
    const u = new URL(lensUrl("https://x.test/lens", "d7-301", "__recording.mp4"));
    expect(u.pathname).toBe("/lens/traffic.html");
    expect(Object.fromEntries(u.searchParams)).toEqual({ src: "live", cam: "d7-301", video: "__recording.mp4", det: DETECTOR, lang: "en" });
    expect(DETECTOR).toBe("nn");
  });
  test("hands Lens the learned views when there are any", () => {
    const u = new URL(lensUrl("https://x.test/lens", "d7-301", "__recording.mp4", "__presets.json"));
    expect(u.searchParams.get("presets")).toBe("__presets.json");
  });
});

describe("finishWindow detector", () => {
  test("a window whose page used another detector than asked is an error", () => {
    expect(() => finishWindow("c", { ...snap(180), detector: "classic" }, 180, { ever: false, value: false })).toThrow(/detector/);
  });
});

describe("isolated", () => {
  test("adds the headers that let Lens's CPU network use every core, keeping the others", () => {
    const h = isolated({ "content-type": "text/html", "cross-origin-opener-policy": "unsafe-none" });
    expect(h).toEqual({ "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" });
  });
});

describe("forwardIsolated", () => {
  test("serves the Lens response with the isolation headers", async () => {
    const calls: unknown[] = [];
    const route = { fetch: async () => ({ headers: () => ({ "content-type": "text/html" }) }), fulfill: async (o: unknown) => { calls.push(o); } };
    await forwardIsolated(route as never);
    expect(calls).toHaveLength(1);
    expect((calls[0] as { headers: Record<string, string> }).headers["cross-origin-opener-policy"]).toBe("same-origin");
  });
  test("a page closed while a file is still downloading does not crash the run", async () => {
    // the collector closes a page as soon as a window is decided (a moved camera takes seconds),
    // while Lens may still be fetching its 4 MB network: that fetch then fails with the page gone
    const route = { fetch: async () => { throw new Error("route.fetch: Request context disposed."); }, fulfill: async () => {}, abort: async () => { throw new Error("Target closed"); } };
    await expect(forwardIsolated(route as never)).resolves.toBeUndefined();
  });
  test("a download that fails while the page is open is aborted, not left hanging", async () => {
    let aborted = false;
    const route = { fetch: async () => { throw new Error("net::ERR_CONNECTION_RESET"); }, fulfill: async () => {}, abort: async () => { aborted = true; } };
    await forwardIsolated(route as never);
    expect(aborted).toBe(true);
  });
});

describe("what the log says about a window that was not measured", () => {
  test("a moved window carries the view check's numbers", () => {
    const final = { ever: true, value: true, reason: "scene", at: { score: 0.312, scale: 1, dx: 4, dy: 0 } };
    expect(finishWindow("c", snap(180), 180, final)).toEqual({ moved: true, detail: "view check: best alignment 0.31 at scale 1, shift (4, 0) px of 160" });
    expect(viewDetail({ ever: true, value: true, reason: "size" })).toBe("view check: size");
    expect(viewDetail({ ever: true, value: true })).toBeUndefined();
  });
  test("a window measured by the wrong detector says why the network was not used", () => {
    const s = { ...snap(180), detector: "classic", detectorNote: "Failed to fetch" };
    expect(() => finishWindow("c", s, 180, { ever: false, value: false })).toThrow("Lens used the classic detector on c, not nn (Failed to fetch)");
    expect(() => finishWindow("c", { ...snap(180), detector: "classic" }, 180, { ever: false, value: false })).toThrow(/not nn$/);
  });
});
