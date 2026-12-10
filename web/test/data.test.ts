import { describe, expect, test } from "vitest";
import type { Rec } from "../../collector/src/records";
import { groupHourly, heatmap, localDayKeys } from "../src/data";

const TZ = "America/Los_Angeles";
const rec = (t: string, o: Partial<Rec> = {}): Rec => ({
  t, cam: "c", status: "ok", reason: null, seconds: 180, tracks: 30, vehicles: 20,
  speedMph: { p10: 55, p50: 65, p90: 75, mean: 65 }, speeding: 2, postedMph: 65, thresholdMph: 75,
  towards: 10, away: 10, flags: [], ...o,
});

describe("localDayKeys", () => {
  test("a Los Angeles day spans two UTC day files", () => {
    const d = new Date("2026-12-08T20:00:00Z");
    expect(localDayKeys({ from: d, to: d }, TZ)).toEqual(["2026-12-08", "2026-12-09"]);
  });
  test("DST start day 2026-03-08 maps to its two UTC files", () => {
    const d = new Date("2026-03-08T12:00:00Z");
    expect(localDayKeys({ from: d, to: d }, TZ)).toEqual(["2026-03-08", "2026-03-09"]);
  });
  test("a week of local days covers eight UTC files", () => {
    expect(localDayKeys({ from: new Date("2026-12-01T20:00:00Z"), to: new Date("2026-12-07T20:00:00Z") }, TZ)).toHaveLength(8);
  });
});

describe("groupHourly", () => {
  test("an hour names the detector of its measurements; records from before the field are classic", () => {
    const [old, nn, none] = groupHourly([rec("2026-12-09T05:17:00Z"), rec("2026-12-09T06:17:00Z", { detector: "nn" }), rec("2026-12-09T07:17:00Z", { status: "skipped", reason: "moved", detector: null })], TZ);
    expect(old!.detector).toBe("classic");
    expect(nn!.detector).toBe("nn");
    expect(none!.detector).toBeNull();
  });

  test("an hour says how its measurements were calibrated; records from before the field are by hand", () => {
    const [old, auto, cal] = groupHourly([rec("2026-12-09T05:17:00Z"), rec("2026-12-09T06:17:00Z", { calibration: "auto" }), rec("2026-12-09T07:17:00Z", { status: "skipped", reason: "calibrating", calibration: null })], TZ);
    expect(old!.calibration).toBe("registry");
    expect(auto!.calibration).toBe("auto");
    expect(cal!.calibration).toBeNull();
    expect(cal!.status).toBe("calibrating");
  });

  test("a record at 07:30Z on Dec 9 is 23:00 on Dec 8 in Los Angeles", () => {
    const [h] = groupHourly([rec("2026-12-09T07:30:00Z")], TZ);
    expect(h!.localHour).toBe("2026-12-08 23:00");
  });
  test("hourly records over the DST start day give 23 local hours, none at 02:00", () => {
    const recs = Array.from({ length: 23 }, (_, i) => rec(new Date(Date.parse("2026-03-08T08:17:00Z") + i * 3600e3).toISOString()));
    const hours = groupHourly(recs, TZ).map((h) => h.localHour);
    expect(hours).toHaveLength(23);
    expect(hours[0]).toBe("2026-03-08 00:00");
    expect(hours.at(-1)).toBe("2026-03-08 23:00");
    expect(hours).not.toContain("2026-03-08 02:00");
  });
  test("vehicles per hour scales tracks to an hour: 50 in 300 s is 600", () => {
    const [h] = groupHourly([rec("2026-12-09T20:17:00Z", { seconds: 300, tracks: 50 })], TZ);
    expect(h!.vehiclesPerHour).toBe(600);
  });
  test("speeding share is speeding over measured vehicles", () => {
    const [h] = groupHourly([rec("2026-12-09T20:17:00Z", { vehicles: 20, speeding: 5 })], TZ);
    expect(h!.speedingShare).toBe(0.25);
  });
  test("a skipped record gives a status entry with no speeds", () => {
    const [h] = groupHourly([rec("2026-12-09T20:17:00Z", { status: "skipped", reason: "moved", seconds: 0, tracks: 0, vehicles: 0, speedMph: null })], TZ);
    expect(h).toMatchObject({ status: "moved", p10: null, p50: null, p90: null, vehiclesPerHour: null, speedingShare: null });
  });
  test("an ok window with tracks but no measured speeds keeps its volume", () => {
    const [h] = groupHourly([rec("2026-12-09T20:17:00Z", { vehicles: 0, speeding: 0, speedMph: null, tracks: 3, seconds: 180, flags: ["no-vehicles"] })], TZ);
    expect(h).toMatchObject({ status: "ok", p50: null, vehiclesPerHour: 60, speedingShare: null });
  });
  test("flagged windows keep their counts and flags but give no speeds", () => {
    const [h] = groupHourly([rec("2026-12-09T05:17:00Z", { vehicles: 1, speeding: 0, tracks: 24, speedMph: { p10: 40, p50: 40, p90: 40, mean: 40 }, flags: ["few-vehicles"] })], TZ);
    expect(h).toMatchObject({ status: "ok", p50: null, vehicles: 1, tracks: 24, seconds: 180, flags: ["few-vehicles"] });
  });
});

describe("heatmap", () => {
  test("no records: 7 x 24 of NaN", () => {
    const m = heatmap([], TZ);
    expect(m).toHaveLength(7);
    expect(m.every((row) => row.length === 24 && row.every(Number.isNaN))).toBe(true);
  });
  test("median p50 by local weekday (Monday first) and hour", () => {
    // 2026-12-07 is a Monday; 17:17Z is 09:17 in Los Angeles
    const p = (p50: number) => ({ p10: 0, p50, p90: 0, mean: 0 });
    const m = heatmap([
      rec("2026-12-07T17:17:00Z", { speedMph: p(60) }),
      rec("2026-12-14T17:17:00Z", { speedMph: p(70) }),
      rec("2026-12-21T17:17:00Z", { status: "skipped", reason: "stream", speedMph: null }),
    ], TZ);
    expect(m[0]![9]).toBe(65);
    expect(m.flat().filter((v) => !Number.isNaN(v))).toHaveLength(1);
  });
  test("flagged windows stay out of the heatmap", () => {
    const m = heatmap([rec("2026-12-07T17:17:00Z", { flags: ["implausible"] })], TZ);
    expect(m.flat().every(Number.isNaN)).toBe(true);
  });
});
