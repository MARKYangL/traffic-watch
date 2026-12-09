import { describe, expect, test } from "vitest";
import { finishWindow } from "../src/run.js";

const snap = (mediaSeconds: number) => ({ mediaSeconds, time: 0, moved: { ever: false }, tracks: 5, speeds: [30], towards: 3, away: 2 });

describe("finishWindow", () => {
  test("a full window gives its numbers", () => {
    expect(finishWindow("c", snap(180), 180, { ever: false })).toEqual({ mediaSeconds: 180, tracks: 5, speeds: [30], towards: 3, away: 2 });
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
