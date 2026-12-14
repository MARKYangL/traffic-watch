// Hourly collection: node collector/dist/main.js --data <dir> [--lens <url>] [--cams a,b] [--seconds 180]
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import { collectAll, WARMUP_S } from "./collect.js";
import { appendRecord, buildSummary, dayKey, type Camera, type Rec } from "./records.js";
import { addPreset, parsePresets, type Preset } from "./presets.js";
import { analyse, LAUNCH_ARGS } from "./run.js";
import { collectedRecently } from "./recent.js";
import { recordStream } from "./stream.js";

const { values: a } = parseArgs({
  options: {
    data: { type: "string" },
    lens: { type: "string", default: "https://markyangl.github.io/lens" },
    registry: { type: "string" }, // cameras.json path or URL (default: the deployed Lens's)
    cams: { type: "string" },
    seconds: { type: "string", default: "180" },
    "skip-if-recent": { type: "string" }, // minutes: skip when the last collection is newer than this
  },
});
if (!a.data) throw new Error("--data <dir> is required");
if (a["skip-if-recent"]) {
  const file = join(a.data, "summary.json");
  if (collectedRecently(existsSync(file) ? readFileSync(file, "utf8") : null, new Date(), Number(a["skip-if-recent"]))) {
    console.log(`collected less than ${a["skip-if-recent"]} minutes ago: skipping this run`);
    process.exit(0);
  }
}
const seconds = Number(a.seconds);
const lens = a.lens!.replace(/\/$/, "");

async function load(src: string) {
  return JSON.parse(/^https?:/.test(src) ? await (await fetch(src)).text() : readFileSync(src, "utf8"));
}
async function engineVersion(): Promise<string> {
  try {
    const headers: Record<string, string> = { Accept: "application/vnd.github+json" };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const r = await fetch("https://api.github.com/repos/MARKYangL/lens/commits/main", { headers });
    return r.ok ? ((await r.json()) as { sha: string }).sha : "unknown";
  } catch {
    return "unknown";
  }
}

const registry = (await load(a.registry ?? `${lens}/cameras.json`)) as { cameras: Camera[] };
const wanted = a.cams?.split(",");
const cams = registry.cameras.filter((c) => c.stream && (!wanted || wanted.includes(c.id)));
const t = new Date(Math.floor(Date.now() / 60000) * 60000); // the run's time, to the minute
const tmp = mkdtempSync(join(tmpdir(), "traffic-watch-"));
// views Lens calibrated by itself on earlier runs, handed back so each is calibrated only once
const presetsFile = join(a.data, "presets.json");
let presets = existsSync(presetsFile) ? parsePresets(readFileSync(presetsFile, "utf8")) : {};
const learned: string[] = [];
const browser = await chromium.launch({ channel: process.env.LENS_CHROME_CHANNEL || undefined, args: LAUNCH_ARGS });

const recs = await collectAll(cams, t, seconds, {
  record: async (cam) => {
    const file = join(tmp, `${cam.id}.mp4`);
    const r = await recordStream(cam.stream!, seconds + WARMUP_S, file);
    if (!r.ok) console.log(`${cam.id}: recording failed: ${r.detail}`);
    return { ...r, file: r.ok ? file : undefined };
  },
  analyse: async (cam, file, s) => {
    const page = await browser.newPage();
    try {
      // the network on the runner's CPU analyses about real time; allow for a much slower runner
      // (an automatic calibration can play the recording twice)
      const r = await analyse(page, lens, cam.id, file, s, Math.min(25 * 60_000, (2 * s / 0.15 + 120) * 1000), presets[cam.id] ? { [cam.id]: presets[cam.id] } : undefined);
      if ("preset" in r && r.preset) {
        const fresh = parsePresets(JSON.stringify({ [cam.id]: [r.preset] }))[cam.id]?.[0] as Preset | undefined;
        if (fresh) { presets = addPreset(presets, cam.id, fresh); learned.push(cam.id); }
      }
      return r;
    } finally {
      await page.close();
    }
  },
  remove: (file) => rmSync(file, { force: true }),
});
await browser.close();
rmSync(tmp, { recursive: true, force: true });
mkdirSync(a.data, { recursive: true });
if (learned.length) {
  writeFileSync(presetsFile, JSON.stringify(presets) + "\n");
  console.log(`learned a new view: ${learned.join(", ")}`);
}

// append to the day file, then rebuild the summary from every day on record
const daysDir = join(a.data, "days");
mkdirSync(daysDir, { recursive: true });
const dayFile = join(daysDir, `${dayKey(t)}.json`);
let day: Rec[] = existsSync(dayFile) ? JSON.parse(readFileSync(dayFile, "utf8")) : [];
for (const r of recs) day = appendRecord(day, r);
writeFileSync(dayFile, JSON.stringify(day, null, 1) + "\n");
const days: Record<string, Rec[]> = {};
for (const f of readdirSync(daysDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))) days[f.slice(0, 10)] = JSON.parse(readFileSync(join(daysDir, f), "utf8"));
writeFileSync(join(a.data, "summary.json"), JSON.stringify(buildSummary(days, cams, await engineVersion(), t), null, 1) + "\n");

for (const r of recs) {
  console.log(r.status === "ok"
    ? `${r.cam}: ${r.seconds} s, ${r.tracks} vehicles, ${r.vehicles} measured, median ${r.speedMph?.p50 ?? "–"} mph${r.flags.length ? ` [${r.flags.join(", ")}]` : ""}`
    : `${r.cam}: skipped (${r.reason})`);
}
