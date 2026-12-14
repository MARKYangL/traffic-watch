import { describe, expect, test } from "vitest";
import { collectedRecently } from "../src/recent.js";

const now = new Date("2026-12-14T15:20:00Z");
const summary = (updated: string) => JSON.stringify({ updated, days: [], cams: {} });

describe("collectedRecently", () => {
  test("a run within the gap is a duplicate trigger (GitHub's schedule plus the external one)", () => {
    expect(collectedRecently(summary("2026-12-14T14:45:00.000Z"), now, 40)).toBe(true);
  });
  test("an older run, no summary yet, or an unreadable one: collect", () => {
    expect(collectedRecently(summary("2026-12-14T14:35:00.000Z"), now, 40)).toBe(false);
    expect(collectedRecently(null, now, 40)).toBe(false);
    expect(collectedRecently("not json", now, 40)).toBe(false);
  });
});
