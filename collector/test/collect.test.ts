import { expect, test } from "vitest";
import { collectAll } from "../src/collect.js";
import type { Camera } from "../src/records.js";

const cams: Camera[] = [
  { id: "a", name: "A", route: "I-1", postedMph: 65, stream: "https://x.test/a/playlist.m3u8" },
  { id: "b", name: "B", route: "I-2", postedMph: 65, stream: "https://x.test/b/playlist.m3u8" },
  { id: "c", name: "C", route: "I-3", postedMph: 65, stream: "https://x.test/c/playlist.m3u8" },
  { id: "d", name: "D", route: "I-4", postedMph: 55, stream: "https://x.test/d/playlist.m3u8" },
  { id: "e", name: "E", route: "I-5", postedMph: 65, stream: "https://x.test/e/playlist.m3u8" },
];
const t = new Date("2026-12-09T22:17:00Z");

test("each camera gets a record; one failure never stops the others", async () => {
  const removed: string[] = [];
  const recs = await collectAll(cams, t, 180, {
    record: async (cam) => (cam.id === "b" ? { ok: false, seconds: 0, reason: "stream" } : { ok: true, seconds: 195, file: `/tmp/${cam.id}.mp4` }),
    analyse: async (cam) => {
      if (cam.id === "c") throw new Error("page crashed");
      if (cam.id === "d") return { moved: true };
      if (cam.id === "e") return { calibrating: true };
      return { mediaSeconds: 181, tracks: 12, speeds: [29, 30, 31], towards: 12, away: 0, detector: "classic" as const };
    },
    remove: (file) => removed.push(file),
  });
  expect(recs.map((r) => [r.cam, r.status, r.reason])).toEqual([
    ["a", "ok", null], ["b", "skipped", "stream"], ["c", "skipped", "error"], ["d", "skipped", "moved"], ["e", "skipped", "calibrating"],
  ]);
  expect(recs.every((r) => r.t === t.toISOString())).toBe(true);
  expect(removed.sort()).toEqual(["/tmp/a.mp4", "/tmp/c.mp4", "/tmp/d.mp4", "/tmp/e.mp4"]);
});

test("a recording shorter than the window is analysed only up to its length", async () => {
  let asked = 0;
  await collectAll([cams[0]!], t, 180, {
    record: async () => ({ ok: true, seconds: 160, file: "/tmp/a.mp4" }),
    analyse: async (_c, _f, seconds) => { asked = seconds; return { mediaSeconds: 150, tracks: 1, speeds: [30], towards: 1, away: 0, detector: "classic" as const }; },
    remove: () => {},
  });
  expect(asked).toBeLessThanOrEqual(160);
});

test("a failed analysis says why in the run's log", async () => {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => { lines.push(a.join(" ")); };
  try {
    await collectAll([cams[0]!], t, 180, {
      record: async () => ({ ok: true, seconds: 195, file: "/tmp/a.mp4" }),
      analyse: async () => { throw new Error("playback stalled on a after 20 of 180 s"); },
      remove: () => {},
    });
  } finally { console.log = log; }
  expect(lines.join("\n")).toContain("a: analysis failed: playback stalled on a after 20 of 180 s");
});

test("a moved window says what the view check saw in the run's log", async () => {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => { lines.push(a.join(" ")); };
  let recs;
  try {
    recs = await collectAll([cams[0]!], t, 180, {
      record: async () => ({ ok: true, seconds: 195, file: "/tmp/a.mp4" }),
      analyse: async () => ({ moved: true as const, detail: "view check: best alignment 0.31 at scale 1, shift (4, 0) px of 160" }),
      remove: () => {},
    });
  } finally { console.log = log; }
  expect(lines.join("\n")).toContain("a: view check: best alignment 0.31 at scale 1, shift (4, 0) px of 160");
  expect(recs[0]).toMatchObject({ status: "skipped", reason: "moved" });
});
