// End to end against a locally served Lens: LENS_BASE=http://127.0.0.1:8766 LENS_DIR=../lens npm test -w collector
import { describe, expect, test } from "vitest";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { analyse, LAUNCH_ARGS } from "../src/run.js";

const base = process.env.LENS_BASE, dir = process.env.LENS_DIR;

describe.skipIf(!base || !dir)("collector against Lens", () => {
  test("analyses a local recording with the test camera's calibration", { timeout: 300_000 }, async () => {
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    try {
      const page = await browser.newPage();
      const r = await analyse(page, base!, "test-i495", join(resolve(dir!), "media/i495.webm"), 20, 240_000);
      expect("moved" in r || "calibrating" in r).toBe(false);
      if ("speeds" in r) {
        expect(r.calibration).toBe("registry");
        expect(r.speeds.length).toBeGreaterThanOrEqual(3);
        expect(r.tracks).toBeGreaterThanOrEqual(r.speeds.length);
        expect(r.mediaSeconds).toBeGreaterThanOrEqual(15);
      }
    } finally {
      await browser.close();
    }
  });
});
