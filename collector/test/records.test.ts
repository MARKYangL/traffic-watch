import { describe, expect, test } from "vitest";
import { makeRecord, appendRecord, dayKey, buildSummary, type Camera, type LiveResult, type Rec } from "../src/records.js";

const cam: Camera = { id: "d7-301", name: "I-105 at Sepulveda Blvd", route: "I-105", postedMph: 65 };
const t = new Date("2026-12-09T22:17:00Z");
const live = (speeds: number[], extra: Partial<LiveResult> = {}): LiveResult => ({ mediaSeconds: 180.4, tracks: speeds.length + 2, speeds, towards: speeds.length, away: 0, detector: "classic", ...extra });

describe("makeRecord", () => {
  test("percentiles, threshold and speeding from measured speeds", () => {
    const r = makeRecord(cam, t, live([20, 25, 30, 35]));
    expect(r).toMatchObject({ t: "2026-12-09T22:17:00.000Z", cam: "d7-301", status: "ok", reason: null, seconds: 180, tracks: 6, vehicles: 4, postedMph: 65, thresholdMph: 75, speeding: 1, towards: 4, away: 0, flags: [] });
    expect(r.speedMph!.p50).toBeCloseTo(61.5, 1);
    expect(r.speedMph!.p10).toBeCloseTo(48.1, 1);
    expect(r.speedMph!.p90).toBeCloseTo(74.9, 1);
    expect(r.speedMph!.mean).toBeCloseTo(61.5, 1);
  });

  test("a window with no measured vehicles is ok, flagged, with no speeds", () => {
    const r = makeRecord(cam, t, live([], { tracks: 0 }));
    expect(r).toMatchObject({ status: "ok", vehicles: 0, speedMph: null, speeding: 0, flags: ["no-vehicles"] });
  });

  test("a median far from the posted limit is flagged but kept", () => {
    const r = makeRecord(cam, t, live([13.4, 13.4, 13.4])); // 30 mph
    expect(r.status).toBe("ok");
    expect(r.flags).toContain("implausible");
  });

  test("fewer than three measured vehicles is flagged few-vehicles", () => {
    expect(makeRecord(cam, t, live([29, 30])).flags).toEqual(["few-vehicles"]);
    expect(makeRecord(cam, t, live([29, 30, 31])).flags).toEqual([]);
  });

  test("a record says which detector measured it; a skipped window has none", () => {
    expect(makeRecord(cam, t, live([29, 30, 31])).detector).toBe("classic");
    expect(makeRecord(cam, t, live([29, 30, 31], { detector: "nn" })).detector).toBe("nn");
    expect(makeRecord(cam, t, null, { reason: "moved" }).detector).toBeNull();
  });

  test("a record says how the camera was calibrated; a skipped window has none", () => {
    expect(makeRecord(cam, t, live([29, 30, 31])).calibration).toBe("registry");
    expect(makeRecord(cam, t, live([29, 30, 31], { calibration: "auto" })).calibration).toBe("auto");
    expect(makeRecord(cam, t, null, { reason: "calibrating" })).toMatchObject({ status: "skipped", reason: "calibrating", calibration: null });
  });

  test("a skipped window keeps its reason and no numbers", () => {
    const r = makeRecord(cam, t, null, { reason: "moved" });
    expect(r).toMatchObject({ status: "skipped", reason: "moved", seconds: 0, tracks: 0, vehicles: 0, speedMph: null, speeding: 0, thresholdMph: 75, flags: [] });
  });
});

describe("days", () => {
  test("appendRecord refuses a second record for the same camera and time", () => {
    const r = makeRecord(cam, t, live([30]));
    const day = appendRecord([], r);
    expect(day).toHaveLength(1);
    expect(() => appendRecord(day, r)).toThrow(/duplicate/);
  });

  test("dayKey is the UTC date", () => {
    expect(dayKey(new Date("2026-12-09T07:30:00Z"))).toBe("2026-12-09");
  });
});

describe("buildSummary", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  const ok = (iso: string, speeds: number[]) => makeRecord(cam, new Date(iso), live(speeds));
  const skip = (iso: string, reason: "stream" | "moved" | "error" | "calibrating") => makeRecord(cam, new Date(iso), null, { reason });

  test("a camera with only skipped windows has availability but no speeds", () => {
    const days: Record<string, Rec[]> = { "2026-12-09": [skip("2026-12-09T20:17:00Z", "stream"), skip("2026-12-09T21:17:00Z", "moved")] };
    const s = buildSummary(days, [cam], "abc123", now);
    expect(s.engineVersion).toBe("abc123");
    expect(s.days).toEqual(["2026-12-09"]);
    expect(s.cams["d7-301"]!.latest!.reason).toBe("moved");
    expect(s.cams["d7-301"]!.last7).toEqual({ samples: 2, ok: 0, skipped: { stream: 1, moved: 1, error: 0, calibrating: 0 }, auto: 0, vehicles: 0, p50Median: null, speedingShare: null });
  });

  test("7- and 30-day windows aggregate ok samples", () => {
    const days: Record<string, Rec[]> = {
      "2026-11-20": [ok("2026-11-20T18:17:00Z", [30, 30])],
      "2026-12-09": [ok("2026-12-09T18:17:00Z", [25, 25, 35]), skip("2026-12-09T19:17:00Z", "error")],
    };
    const s = buildSummary(days, [cam], "abc123", now);
    const c = s.cams["d7-301"]!;
    expect(c.last7.samples).toBe(2);
    expect(c.last7.vehicles).toBe(3);
    expect(c.last7.speedingShare).toBeCloseTo(1 / 3, 5);
    expect(c.last30.samples).toBe(3);
    expect(c.last30.vehicles).toBe(5);
    expect(s.days).toEqual(["2026-11-20", "2026-12-09"]);
  });

  test("windows measured with an automatic calibration are counted, and their speeds included", () => {
    const days: Record<string, Rec[]> = { "2026-12-09": [ok("2026-12-09T20:17:00Z", [28, 29, 30]), makeRecord(cam, new Date("2026-12-09T21:17:00Z"), live([31, 32, 33], { calibration: "auto" })), skip("2026-12-09T22:17:00Z", "calibrating")] };
    const a7 = buildSummary(days, [cam], "x", now).cams["d7-301"]!.last7;
    expect(a7).toMatchObject({ ok: 2, auto: 1, p50Median: 68.3, skipped: { stream: 0, moved: 0, error: 0, calibrating: 1 } }); // (64.9 + 71.6) / 2: both windows count
  });

  test("flagged windows count their vehicles but stay out of the median speed", () => {
    const days: Record<string, Rec[]> = {
      "2026-12-09": [ok("2026-12-09T05:17:00Z", [10]), ok("2026-12-09T18:17:00Z", [29, 29, 29])],
    };
    const c = buildSummary(days, [cam], "abc123", now).cams["d7-301"]!;
    expect(c.last7.vehicles).toBe(4);
    expect(c.last7.p50Median).toBeCloseTo(29 / 0.44704, 0);
  });
});
