import { describe, expect, test } from "vitest";
import { addPreset, parsePresets, MAX_PRESETS, type Presets } from "../src/presets.js";

const preset = (key: string) => ({ key, size: [1280, 720], refSize: [160, 90], ref: "AAAA", cal: { points: [[0, 0], [1, 0], [1, 1], [0, 1]], cycles: 2, dashCycleM: 14.6304, laneM: 3.6576 }, flow: "away" });

describe("presets", () => {
  test("a learned view is added first, per camera, and the oldest beyond the limit dropped", () => {
    let all: Presets = {};
    for (let i = 1; i <= MAX_PRESETS + 1; i++) all = addPreset(all, "d7-301", preset(`auto:${i}`));
    expect(all["d7-301"]!.map((p) => p.key)).toEqual(Array.from({ length: MAX_PRESETS }, (_, i) => `auto:${MAX_PRESETS + 1 - i}`));
  });
  test("the same view is not kept twice", () => {
    const all = addPreset(addPreset({}, "a", preset("auto:1")), "a", preset("auto:1"));
    expect(all["a"]).toHaveLength(1);
  });
  test("round trip through the stored text; anything malformed is dropped, not fatal", () => {
    const all = addPreset({}, "a", preset("auto:1"));
    expect(parsePresets(JSON.stringify(all))).toEqual(all);
    expect(parsePresets("not json")).toEqual({});
    expect(parsePresets(JSON.stringify({ a: [{ key: "x" }], b: "nope" }))).toEqual({});
  });
});
