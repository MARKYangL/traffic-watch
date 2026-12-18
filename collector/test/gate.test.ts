import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { collectedRecently } from "../src/recent.js";

// scripts/collected-recently.sh is the workflow's gate: it answers before Node, the browser and
// ffmpeg are set up, so a duplicate trigger costs seconds. It must decide as the collector does.
const script = new URL("../../scripts/collected-recently.sh", import.meta.url).pathname;
const NOW = "2026-12-14T15:20:00Z";
const gate = (text: string | null, minutes = 40): string => {
  const file = join(mkdtempSync(join(tmpdir(), "gate-")), "summary.json");
  if (text !== null) writeFileSync(file, text);
  return execFileSync("bash", [script, file, String(minutes)], { encoding: "utf8", env: { ...process.env, NOW } }).trim();
};
const summary = (updated: string) => JSON.stringify({ updated, days: [], cams: {} });

describe("the workflow's duplicate-trigger gate", () => {
  test("a collection within the gap: recent", () => {
    expect(gate(summary("2026-12-14T14:45:00.000Z"))).toBe("true");
  });
  test("an older collection, no summary yet, or an unreadable one: not recent", () => {
    expect(gate(summary("2026-12-14T14:35:00.000Z"))).toBe("false");
    expect(gate(null)).toBe("false");
    expect(gate("not json")).toBe("false");
    expect(gate(JSON.stringify({ days: [] }))).toBe("false");
  });
  test("it agrees with the collector's own rule, minute by minute around the gap", () => {
    for (let m = 35; m <= 45; m++) {
      const text = summary(new Date(Date.parse(NOW) - m * 60_000).toISOString());
      expect(gate(text), `${m} minutes ago`).toBe(String(collectedRecently(text, new Date(NOW), 40)));
    }
  });
});
