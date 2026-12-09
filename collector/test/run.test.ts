import { describe, expect, test } from "vitest";
import { finishWindow, lensUrl, DETECTOR, isolated } from "../src/run.js";

const snap = (mediaSeconds: number) => ({ mediaSeconds, time: 0, moved: { ever: false }, tracks: 5, speeds: [30], towards: 3, away: 2, detector: "nn" });

describe("finishWindow", () => {
  test("a full window gives its numbers", () => {
    expect(finishWindow("c", snap(180), 180, { ever: false })).toEqual({ mediaSeconds: 180, tracks: 5, speeds: [30], towards: 3, away: 2, detector: "nn" });
  });
  test("playback that stalled short of 80% of the window is an error, not a quiet road", () => {
    expect(() => finishWindow("c", snap(40), 180, { ever: false })).toThrow(/stalled/);
  });
  test("a turn caught by the last check makes the window moved", () => {
    expect(finishWindow("c", snap(180), 180, { ever: true })).toEqual({ moved: true });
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
});

describe("finishWindow detector", () => {
  test("a window whose page used another detector than asked is an error", () => {
    expect(() => finishWindow("c", { ...snap(180), detector: "classic" }, 180, { ever: false })).toThrow(/detector/);
  });
});

describe("isolated", () => {
  test("adds the headers that let Lens's CPU network use every core, keeping the others", () => {
    const h = isolated({ "content-type": "text/html", "cross-origin-opener-policy": "unsafe-none" });
    expect(h).toEqual({ "content-type": "text/html", "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp" });
  });
});
