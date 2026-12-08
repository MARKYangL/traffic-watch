# traffic-watch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect Lens to live Caltrans freeway cameras: an hourly GitHub Actions job measures real traffic and commits aggregates to a `data` branch, and a static dashboard on GitHub Pages shows them.

**Architecture:** Lens (MARKYangL/lens) gains a camera registry, a `live` source and a camera-moved check. The hop repo becomes traffic-watch, holding a Node collector and a React dashboard. The collector downloads about 5 minutes of each camera's HLS stream, remuxes it to mp4 on the runner (no transcode), then opens the deployed Lens page with `?src=live&cam=<id>&video=<local url>`. Lens plays the file at whatever rate the software GPU can sustain, the same adaptive rate as the existing video mode. The collector reads `window.__traffic`, deletes the file and appends a record. Visitors' browsers play the real live stream instead.

**Tech Stack:** Lens: vanilla ES modules + WebGL2, `node --test`, Playwright. HLS for visitors: native `<video>` where `canPlayType('application/vnd.apple.mpegurl')`, else vendored hls.js (lazy-loaded). traffic-watch: npm workspaces, Node 22, vitest, Playwright (`channel: 'chrome'` in CI for H.264), ffmpeg on the runner, React 19 + Vite 8.

**Spec:** `docs/superpowers/specs/2026-12-08-traffic-watch-design.md` (hop repo). Read it before any task.

## Global Constraints

- Zero cost: GitHub Actions + GitHub Pages only. No AWS, no server, no publicly writable endpoint.
- Every commit authored as `MARKYangL <90874019+MARKYangL@users.noreply.github.com>`. No AI signature, no `Co-Authored-By`/session trailers, no mention of AI anywhere (code, docs, commit messages).
- Never store video or screenshots of real cameras. The only exception is the low-res grayscale reference thumbnail per camera (`media/cams/<id>.jpg`, ≤ 160 px wide). Never read plates on real vehicles.
- Data source credited as Caltrans CWWP2 (https://cwwp2.dot.ca.gov), linking to https://dot.ca.gov/conditions-of-use.
- Speeding: `thresholdMph = postedMph + 10`, written into every record.
- Plausibility flag: `implausible` when `|p50 − postedMph| > 25`. The record stays `status: "ok"`.
- Records are append-only. `summary.json` carries `engineVersion` (the Lens commit SHA).
- Collected data lives only on the orphan branch `data` (never `gh-pages`, never `main`).
- UI copy bilingual EN/ZH, matching Lens and the personal site.
- Lens keeps its "zero dependencies" claim for the core. hls.js is a vendored file loaded only in live mode, and its Apache-2.0 license is kept next to it.
- Lens unit tests: `npm test`; Lens e2e: serve the repo, then `BASE=http://127.0.0.1:8766 npm run e2e` (Playwright with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`; headless Chromium has no H.264, so test fixtures use VP9 WebM).

## Review Focus

1. **Frozen or stalled stream.** The playlist returns 200 but the segments repeat or stop, so the recording is short or every frame is identical. This must become `skipped: "stream"`, never an `ok` record with 0 vehicles. Test in Task 6.
2. **Resolution changed since calibration.** Caltrans swaps an encoder and the frame size no longer matches `size`. Lens must report `moved: true` (reason `size`) and not scale the calibration silently. Test in Task 3.
3. **Zero vehicles in a valid window.** At night or with an empty road, the record is `ok` with `vehicles: 0`, `speedMph: null`, `flags: ["no-vehicles"]`, and summary maths must not divide by zero. Test in Task 5.
4. **Empty or partial data.** On the first run, missing days or a camera with only skipped records, the dashboard shows "no data yet" or the availability figure, never a blank page or an exception. Test in Task 8.
5. **Local-time day boundaries.** Records are filed by UTC date, and the dashboard groups by America/Los_Angeles (including DST changes), so a local day spans two UTC files. Test in Task 8.

---

### Task 1: Feasibility check on a GitHub runner (spike, throwaway)

**Files:**
- Create (temporary, hop repo): `.github/workflows/spike.yml`, `spike/check.mjs`

**Interfaces:** none (findings only).

This spike answers four questions before any real build: can the runner reach `wzmedia.dot.ca.gov`? Can it record and remux the stream? Can Chrome (`channel: 'chrome'`) decode the H.264 mp4 into WebGL? How fast does the existing Lens video mode analyse it with the software GPU?

- [ ] **Step 1:** Write `spike/check.mjs`. It takes a playlist URL and a duration in seconds, and fetches the chunklist, then the new segments every 2 s until the duration is covered. It concatenates them and runs `ffmpeg -c copy -movflags +faststart` to make `out.mp4`. Then it opens the deployed `https://markyangl.github.io/lens/traffic.html?src=video` in Playwright Chrome, swaps the page video's `src` to the local file served with `Access-Control-Allow-Origin: *`, and logs media seconds analysed per wall second over 60 s, plus `window.__traffic.stats`.
- [ ] **Step 2:** Add `spike.yml` with `workflow_dispatch` only, `ubuntu-latest`, Node 22, `npx playwright install chrome` if not present, and run `check.mjs` on `https://wzmedia.dot.ca.gov/D7/CCTV-301.stream/playlist.m3u8` for 60 s.
- [ ] **Step 3:** Commit, push, run `gh workflow run spike.yml`, then `gh run watch`.
  Expected: the log shows the recorded duration (≥ 55 s), the decoded video size and an analysis rate R (media s / wall s).
- [ ] **Step 4: Decide the run budget.** The run must finish in ≤ 40 min, so cameras × minutes ≤ 40 × R minus recording overhead. Write the chosen camera count and window length into the spec's section 11 ("留给实现者"). **Stop and report to the user** if the runner cannot reach Caltrans, Chrome cannot decode the file, or R × 40 < 10 minutes of media.
- [ ] **Step 5:** Delete `spike/` and `spike.yml`, and commit ("Remove feasibility spike").

### Task 2: Lens live helpers (pure functions)

**Files:**
- Create: `lens/src/traffic/live.js`
- Test: `lens/tests/live.test.mjs`

**Interfaces:**
- Produces:
  - `parseCameras(json) -> Camera[]`. Throws `Error("camera <id>: <field>")` on a missing or invalid field.
    `Camera = { id, name, route, direction, district, stream, info, size:[w,h], points:[[x,y]×4], cycles, lanes, postedMph, postedSource, reference, roi? }`.
  - `signature(gray: Uint8Array|Float32Array, w, h, out = 64) -> Float32Array`. Downsample to `out` px wide, keeping aspect, with Sobel magnitude, zero-mean and unit norm.
  - `sceneMatch(a: Float32Array, b: Float32Array) -> number`. NCC in [−1, 1]; −1 when the lengths differ.
  - `MOVED_THRESHOLD` (number, set from real frames in Task 3).

- [ ] **Step 1: Write failing tests**
  - `parseCameras` accepts a valid entry, and rejects an entry with 3 points, a missing `postedMph` or a non-HLS `stream` (must end in `.m3u8` or be `null`).
  - `sceneMatch(signature(img), signature(img)) > 0.99`.
  - Shifting the image by 8 % of its width drops `sceneMatch` below 0.5, and so does zooming it by 1.25×. Use a synthetic road-like image: dark ground, white dashed lines, a horizon.
  - A brightness change (gray × 0.6 + 20) keeps `sceneMatch > 0.9`.
  - Signatures of different lengths give −1.
- [ ] **Step 2:** `npm test`. Expected: the new tests FAIL (module not found).
- [ ] **Step 3:** Implement `live.js`.
- [ ] **Step 4:** `npm test`. Expected: all pass, including the 29 existing tests.
- [ ] **Step 5:** Commit ("Live camera helpers: registry parsing and scene signature").

### Task 3: Camera registry, references and calibration export

**Files:**
- Create: `lens/cameras.json`, `lens/media/cams/<id>.jpg` (one per camera), `lens/media/cams/README.md` (what the thumbnails are and why they exist)
- Modify: `lens/src/traffic/live.js` (set `MOVED_THRESHOLD`), `lens/src/traffic/traffic.js` (dev export button behind `?dev=1`)
- Test: `lens/tests/live.test.mjs`

**Interfaces:**
- Consumes: `parseCameras`, `signature`, `sceneMatch` (Task 2).
- Produces: `cameras.json` = `{ "cameras": Camera[] }`, served at `https://markyangl.github.io/lens/cameras.json`. It includes one test entry `{ "id": "test-i495", "stream": null, ... }` that copies the I-495 clip's calibration (points, cycles 3, size [960,540], postedMph 55), used by the e2e and smoke tests.

- [ ] **Step 1: Pick the cameras.** Pick 3 to 5 from the CWWP2 JSON (districts 4, 7, 11 and 12; `https://cwwp2.dot.ca.gov/data/d<N>/cctv/cctvStatusD<NN>.json`), working within the count set in Task 1. Each must be a fixed view with visible lane dashes, ≥ 640×480 and heavy traffic. Start from D7 CAM 301 (`D7/CCTV-301`) and D11 C209. Record about 20 s from each candidate at 3 different times of day, in a scratch folder only, never committed.
- [ ] **Step 2: Calibrate each camera.** On a car-free median frame, mark 4 dash starts on two adjacent lane lines, `cycles` dash cycles apart, the same method as I-495. Cross-check: an unused dash must land within 0.3 m of a multiple of 12.192 m. Look up `postedMph` and write the source into `postedSource`.
- [ ] **Step 3: Choose `MOVED_THRESHOLD`.** Compute `sceneMatch` between the reference and frames from the other two times of day, which must pass, and against the same frames shifted 5 % or zoomed 1.15×, which must fail. Pick the midpoint and write a unit test that loads the reference thumbnails and asserts both sides for every camera, using the small scratch frames converted to fixtures ≤ 160 px wide in `tests/fixtures/cams/`.
- [ ] **Step 4:** Add a test asserting that `parseCameras(JSON.parse(readFileSync('cameras.json')))` succeeds, that all ids are unique, and that every `reference` file exists.
- [ ] **Step 5:** Add the dev export: with `?dev=1` in live or video mode, an "Export camera" button copies the current `cal.points`, `cal.cycles`, video size and a 160 px grayscale reference (as a data URL to save) to the clipboard as a registry entry.
- [ ] **Step 6:** `npm test`. Expected: all pass.
- [ ] **Step 7:** Commit ("Camera registry: N Caltrans cameras with lane-marking calibration").

### Task 4: Lens `live` source

**Files:**
- Create: `lens/src/vendor/hls.min.js` and `lens/src/vendor/HLS-LICENSE` (only if the Task 1 note or a check shows `canPlayType('application/vnd.apple.mpegurl')` is empty in desktop Chrome)
- Modify: `lens/src/traffic/traffic.js`, `lens/src/traffic/strings.js`, `lens/traffic.html`, `lens/style.css`, `lens/tests/e2e.mjs`, `lens/README.md`

**Interfaces:**
- Consumes: `parseCameras`, `signature`, `sceneMatch` and `MOVED_THRESHOLD` (Task 2/3); `cameras.json` (Task 3).
- Produces:
  - URL: `traffic.html?src=live&cam=<id>[&video=<url>]`. `video` overrides the stream with a file URL (collector, e2e).
  - `window.__traffic` in live mode:
    `{ mode: "live", cam, time, mediaSeconds, streamOk, moved: { value: boolean, reason: "scene"|"size"|null, score }, stats: { tracks, measured, meanSpeed, medianSpeed, towards, away }, vehicles(): [{ id, speed /* m/s */, dir }] }`.
    `tracks` counts every track id seen inside the ROI. `mediaSeconds` counts only post-warm-up media time that was analysed while `moved.value === false`.

- [ ] **Step 1: Write the failing e2e step** in `tests/e2e.mjs`:
  - Open `traffic.html?src=live&cam=test-i495&video=media/i495.webm&lang=en`, wait until `__traffic.mode === "live" && __traffic.stats.measured >= 6`, then assert no page errors, `moved.value === false` and a median between 45 and 80 mph.
  - Open the same URL with `&cam=d7-301` (size mismatch), and assert `moved.reason === "size"` and `stats.measured === 0` after 10 s.
- [ ] **Step 2:** Serve and run e2e. Expected: the live steps FAIL and the earlier steps pass.
- [ ] **Step 3:** Implement the live mode:
  - **Loading.** Fetch `cameras.json` once. Add a camera `<select>` in a `.live-only` control group. `setMode("live")` loads the camera's calibration into `cal` and recalibrates.
  - **Playback.** With `video=`, use the existing `loadVideo` path (adaptive `playbackRate`, `loop` false). Without it, play the HLS stream natively or through lazy-loaded hls.js at real time; `playbackRate` stays 1, and slow processing just skips frames.
  - **Detector.** Same options as video mode (shadows, jitter, close 2), no background seeding, 45-frame warm-up.
  - **Scene check.** At start and every 30 s of media time, compute `signature` from a 160 px grayscale draw of the frame and run `sceneMatch` against the reference. If the size differs from `size`, set `moved = { value: true, reason: "size" }` immediately. Once moved, stop counting new vehicles and show `tr("camMoved")` over the view.
  - **Stats.** Write the `window.__traffic` shape above.
  - **UI.** Caltrans credit with a conditions-of-use link and "analysed live, nothing stored" in EN/ZH. Live stats rows use the existing `.video-only` styling pattern (`.live-only` class, plus the body class `mode-live`).
- [ ] **Step 4:** Run the e2e again. Expected: all steps OK, existing ones included. Also open `?src=live&cam=d7-301` in a normal (headed, non-test) session if one is available; otherwise note that it is unverified until the Task 9 check.
- [ ] **Step 5:** Update the README (EN + ZH sections): live cameras, the registry, the moved check, and that frames are never stored.
- [ ] **Step 6:** Commit ("Traffic camera: live Caltrans feeds"). Push and confirm the Lens test workflow and Pages are green.

### Task 5: Convert hop into traffic-watch; collector data library

**Files:**
- Delete: `hop/backend/`, `hop/infra/`, `hop/.github/workflows/deploy.yml` (rewritten in Task 7), and AWS-related devDependencies
- Modify: `hop/package.json` (`name: "traffic-watch"`, workspaces `["collector", "web"]`, description), `hop/.github/workflows/ci.yml`, `hop/README.md` (rewrite skeleton: what it is, data source, method, limits; EN + 中文摘要)
- Create: `hop/collector/package.json`, `hop/collector/src/records.ts`, `hop/collector/test/records.test.ts`

**Interfaces:**
- Produces (`collector/src/records.ts`):
  - `type Rec = { t: string; cam: string; status: "ok"|"skipped"; reason: "stream"|"moved"|"error"|null; seconds: number; tracks: number; vehicles: number; speedMph: { p10, p50, p90, mean } | null; speeding: number; postedMph: number; thresholdMph: number; towards: number; away: number; flags: string[] }`
  - `type LiveResult = { mediaSeconds: number; tracks: number; speeds: number[] /* m/s, from __traffic.vehicles() */; towards: number; away: number }`. This is the plain object the collector extracts from the page.
  - `makeRecord(cam: Camera, t: Date, live: LiveResult | null, skip?: { reason }) -> Rec`. Converts m/s to mph, and computes percentiles by linear interpolation on the sorted speeds. `seconds = round(live.mediaSeconds)`.
  - `appendRecord(day: Rec[], rec: Rec) -> Rec[]`. Rejects a duplicate `(t, cam)`.
  - `dayKey(t: Date) -> "YYYY-MM-DD"` (UTC).
  - `buildSummary(days: Record<string, Rec[]>, cams: Camera[], engineVersion: string, now: Date) -> Summary`, where `Summary = { engineVersion, updated, days: string[], cams: { [id]: { latest: Rec|null, last7: Agg, last30: Agg } } }` and `Agg = { samples, ok, skipped: { stream, moved, error }, vehicles, p50Median: number|null, speedingShare: number|null }`.

- [ ] **Step 1:** Delete the AWS parts. Keep `web/` building (it still holds the old shortener UI until Task 8). Run `npm install`, `npm run build -w web`. Expected: builds.
- [ ] **Step 2: Write failing tests** in `records.test.ts`:
  - `makeRecord` with speeds [20, 25, 30, 35] m/s and posted 65: p50 = 61.5 mph (± 0.1), thresholdMph 75, speeding = 1 (35 m/s = 78.3 mph), flags [].
  - `vehicles: 0` gives `speedMph: null`, `speeding: 0` and flags `["no-vehicles"]` (Review Focus 3).
  - p50 = 30 mph against posted 65 gives flags containing `"implausible"`, status `"ok"`.
  - A skip gives `status "skipped"` with the reason, zeros and `speedMph null`.
  - `appendRecord` with a duplicate throws.
  - `dayKey(new Date("2026-12-09T07:30:00Z")) === "2026-12-09"`.
  - `buildSummary` over a camera with only skipped records gives `p50Median: null`, `speedingShare: null` and the right skip counts.
- [ ] **Step 3:** `npm test -w collector`. Expected: FAIL.
- [ ] **Step 4:** Implement `records.ts`.
- [ ] **Step 5:** `npm test`. Expected: all pass; CI workflow runs collector + web tests and the web build.
- [ ] **Step 6:** Commit ("Turn hop into traffic-watch: drop the AWS stack, add collector records"). Push. Then rename the repo: `gh repo rename traffic-watch -R MARKYangL/hop --yes`; if that is refused, ask the user to rename it in Settings. Update `git remote set-url`. Expected: `gh repo view MARKYangL/traffic-watch` works and the old URL redirects.

### Task 6: Collector run

**Files:**
- Create: `collector/src/stream.ts`, `collector/src/run.ts`, `collector/src/main.ts`, `collector/test/stream.test.ts`, `collector/test/smoke.test.ts`

**Interfaces:**
- Consumes: `makeRecord`, `appendRecord`, `dayKey`, `buildSummary` (Task 5); Lens URL contract and `window.__traffic` live shape (Task 4).
- Produces:
  - `recordStream(playlistUrl, seconds, outFile, fetchImpl = fetch) -> Promise<{ ok: boolean; seconds: number; reason?: "stream" }>`. Polls the chunklist every 2 s and downloads only new segments, then remuxes with `ffmpeg -c copy -movflags +faststart`. It returns `ok: false` if the recorded media is < 80 % of `seconds`, no new segment arrives for 20 s, or every segment is byte-identical (Review Focus 1).
  - `analyse(page, lensBase, cam, fileUrl, mediaSeconds, timeoutMs) -> Promise<LiveResult | { moved: true }>`. Waits for `__traffic.mediaSeconds >= mediaSeconds` (or for the file to end, whichever comes first), or for `moved.value`. It then builds `LiveResult` from `__traffic.stats` and `__traffic.vehicles()` inside `page.evaluate`.
  - CLI `node collector/dist/main.js --data <dir> [--lens https://markyangl.github.io/lens] [--cams id,id] [--seconds 300]`. It writes `<dir>/days/<day>.json` and `<dir>/summary.json`, and prints one line per camera.
  - `engineVersion` comes from `gh api repos/MARKYangL/lens/commits/main --jq .sha` (via `GITHUB_TOKEN`), or `"unknown"`.

- [ ] **Step 1: Write failing tests**
  - `stream.test.ts`, with a fake `fetchImpl` serving a chunklist:
    - Growing segments give `ok: true`.
    - A playlist that stops changing after 2 segments gives `ok: false, reason "stream"`.
    - Identical segment bytes give `ok: false`.
    - A 404 playlist gives `ok: false`.
  - `smoke.test.ts` (skipped unless `LENS_BASE` is set): serve the Lens repo locally, run `analyse` on `test-i495` with `media/i495.webm` and 20 media seconds, then assert `measured >= 3` and `moved.value === false`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement `stream.ts`, `run.ts` and `main.ts`.
  - **Order.** Record each camera, analyse it, then delete its mp4 before the next one. Nothing is left on disk except the JSON.
  - **Serving.** Serve the mp4 from a localhost static server with `Access-Control-Allow-Origin: *` and range support.
  - **Browser.** Chromium in tests; in CI, `chromium.launch({ channel: process.env.LENS_CHROME_CHANNEL })`.
  - **Failures.** A thrown error becomes `skipped: "error"`. One camera failing never stops the others.
- [ ] **Step 4:** Run the unit tests, then the smoke test with `LENS_BASE=http://127.0.0.1:8766` (Lens served). Expected: all pass.
- [ ] **Step 5:** Commit ("Collector: record, analyse and log one window per camera").

### Task 7: Workflows: hourly collection on the `data` branch, Pages deploy

**Files:**
- Create: `.github/workflows/collect.yml`, `scripts/assemble-site.sh`
- Modify: `.github/workflows/deploy.yml` (rewritten: builds `web/` and assembles with data; triggered on push to `main` and `workflow_dispatch`)

**Interfaces:**
- Consumes: the collector CLI (Task 6); `web` build output `web/dist` (Task 8 builds into it; until then the old UI).
- Produces:
  - Branch `data` (orphan) containing only `data/`.
  - Site layout: `web/dist/*` plus `data/` copied to `<site>/data/`, so the dashboard fetches `./data/summary.json` and `./data/days/<day>.json`.

- [ ] **Step 1:** Write `scripts/assemble-site.sh <web-dist> <data-dir> <out>`. Run it locally on fixture data. Expected: `<out>/index.html` and `<out>/data/summary.json` both exist.
- [ ] **Step 2:** Write `collect.yml`:
  - Triggers: `schedule: cron "17 * * * *"` and `workflow_dispatch`. Permissions: `contents: write, pages: write, id-token: write`. `concurrency: { group: collect, cancel-in-progress: false }`, `timeout-minutes: 50`.
  - Checkout: `main`, then checkout `data` into `./databranch`. If the `data` branch does not exist, create it as an orphan holding an empty `data/`.
  - Setup: Node 22, `npm ci`, `npx playwright install --with-deps chrome`; ffmpeg via `apt-get install -y ffmpeg` if absent.
  - Run: the collector with `--data databranch/data`, `LENS_CHROME_CHANNEL=chrome` and the camera count and window from Task 1.
  - Commit: in `databranch`, `git -c user.name=MARKYangL -c user.email=90874019+MARKYangL@users.noreply.github.com commit -m "data: <UTC timestamp>"`. Commit even when every record is skipped.
  - Push: retry up to 3 times with `git pull --rebase` in between.
  - Deploy: build `web`, run `assemble-site.sh`, `actions/upload-pages-artifact`, `actions/deploy-pages`.
- [ ] **Step 3:** Rewrite `deploy.yml` with the same build, assemble and deploy steps. It reads data from `origin/data` (skipped if the branch is missing) and uses `concurrency: pages`.
- [ ] **Step 4:** Commit and push. Run `gh workflow run collect.yml`, then `gh run watch`. Expected:
  - The run succeeds.
  - `git log origin/data -1` shows the author as MARKYangL with a `data:` message.
  - `curl -s https://markyangl.github.io/traffic-watch/data/summary.json` lists every camera, with at least one `ok` record. If none are ok, investigate before going on.
- [ ] **Step 5:** Check that `main` received no new commit from the run, and that the CI workflow did not trigger.

### Task 8: Dashboard

**Files:**
- Replace: `web/src/*` (remove shortener code: `api.ts`, `store.ts`, old `App.tsx`), keeping `main.tsx`, `i18n.ts` (rewritten strings) and Vite config (`base: "/traffic-watch/"`)
- Create: `web/src/data.ts`, `web/src/App.tsx`, `web/src/CameraCard.tsx`, `web/src/CameraDetail.tsx`, `web/src/charts.tsx`, `web/src/Methods.tsx`, `web/test/data.test.ts`
- Modify: `web/index.html` (title, meta), `web/package.json`

**Interfaces:**
- Consumes: `Summary`, `Rec` (Task 5); site layout `./data/...` (Task 7); camera metadata `https://markyangl.github.io/lens/cameras.json` (name, route, postedMph).
- Produces (`web/src/data.ts`):
  - `localDayKeys(range: { from: Date, to: Date }, tz = "America/Los_Angeles") -> string[]`. Returns the UTC file keys needed to cover those local days.
  - `groupHourly(recs: Rec[], tz) -> { localHour: string; p10, p50, p90, vehiclesPerHour, speedingShare, status }[]`. `vehiclesPerHour = tracks × 3600 / seconds`, labelled as an estimate in the UI.
  - `heatmap(recs, tz) -> number[7][24]` (median p50 by weekday × hour; NaN when empty).

- [ ] **Step 1: Write failing tests** in `data.test.ts`:
  - Local day 2026-03-08 (US DST start) in LA maps to UTC keys `["2026-03-08", "2026-03-09"]`, and local hours from 00 to 23 skip the missing 02:00 (Review Focus 5).
  - A record at `2026-12-09T07:30:00Z` groups into local day 2026-12-08 at 23:00.
  - `vehiclesPerHour` for 300 s with 50 tracks = 600.
  - Skipped records give a status entry with null speeds.
  - `heatmap([])` is all NaN, without throwing.
- [ ] **Step 2:** `npm test -w web`. Expected: FAIL.
- [ ] **Step 3:** Implement `data.ts`, then the UI.
  - **Before charting.** Read the dataviz skill first.
  - **Home page.** One card per camera: name, route, posted limit, last status with time, median speed, speeding share (threshold shown), est. vehicles/hour, and a "Watch live in Lens" link to `https://markyangl.github.io/lens/traffic.html?src=live&cam=<id>`.
  - **Camera detail.** 7-day and 30-day hourly trend (p10–p90 band and p50 line), weekday × hour heatmap, availability bar (ok and the skip reasons).
  - **Methods & limits.** Data source and credit, no stored video or plates, no ground truth on real feeds, accuracy figures from the Lens simulator, low-res cameras less accurate, auto-skip when a camera moves, flagged records.
  - **Empty states.** For empty or missing data, show "No data yet" or the availability figure; a failed fetch shows an inline error (Review Focus 4).
  - **Language.** EN/ZH toggle stored like the personal site's.
- [ ] **Step 4:** Run `npm test`, then `npm run build -w web`. Run a Playwright check on `vite preview` with fixture data in `public/data`, kept only in `test/fixtures` and copied by the test. Assert that the home page shows the camera cards, the detail page renders an SVG chart, and `?empty` fixtures show the empty state with no console errors. Screenshots at deviceScaleFactor 1 for your own review.
- [ ] **Step 5:** Commit ("Dashboard: camera cards, trends, availability and methods"). Push, then confirm deploy.yml publishes with the live data.

### Task 9: Go live and verify

**Files:**
- Modify: `hop/README.md` (final), `hop/package.json` description, the repo description and homepage (`gh repo edit`), `lens/README.md` (link to the dashboard)

- [ ] **Step 1:** Let at least 3 scheduled runs happen, checking each with `gh run list -w collect.yml`. Expected:
  - Every run succeeds.
  - The `data` branch grows by one commit per run.
  - Skips have reasons that match what the stream actually did.
- [ ] **Step 2: Sanity check.** For each camera, p50 is within 25 mph of posted (or is flagged), towards and away fit the camera's direction, and vehicles per hour is plausible for the route (hundreds to a few thousand). If a camera is consistently off, recheck its calibration in Lens with `?dev=1`.
- [ ] **Step 3:** Open the live Lens page for each camera in a headed browser if one is available, or ask the user to open one link and confirm it plays.
- [ ] **Step 4:** Finalise both READMEs, set the repo description and homepage to `https://markyangl.github.io/traffic-watch/`, and commit.
- [ ] **Step 5:** Report to the user the links, the per-camera results, and the steps they need to take: none expected beyond the rename, if `gh` was refused. The personal-site card is a separate follow-up.
