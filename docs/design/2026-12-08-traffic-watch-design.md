# traffic-watch design

Date: 2026-12-08
Repository: MARKYangL/hop → renamed to MARKYangL/traffic-watch
Related repository: MARKYangL/lens (the analysis engine)

## 1. Purpose

The author works on highway enforcement cameras. Lens already does vehicle detection, tracking, homography calibration and speed measurement in the browser with WebGL2, but its only real footage is one fixed I-495 clip, so its data never grows.

traffic-watch connects Lens to **Caltrans public live cameras**, collects real statistics on a schedule and shows them on a static dashboard. It is a portfolio project on the personal site, read by recruiters and peers. They should be able to see:

- real traffic volume and speed distributions on a few California freeways over recent days and weeks;
- a live page that detects and measures vehicles in the visitor's own browser;
- where the data comes from and how far it can be trusted, stated honestly.

## 2. Goals, non-goals, anti-goals

**Goals**
- Collect 3–5 cameras every hour, about 5 minutes each, and commit the resulting records to the repository.
- A static dashboard (GitHub Pages) showing trends and each camera's data quality.
- A live page (in Lens): the browser plays the Caltrans HLS stream and analyses it in real time.
- Bilingual (EN/ZH), like the personal site and Lens.

**Non-goals**
- Reading real vehicles' plates (not done; the simulation keeps it).
- Solid-line lane-change detection on real footage (the lines are not clear enough, and there is no ground truth).
- Storing video or screenshots (Caltrans does not archive them, and neither do we).
- Alerts, notifications, user accounts.
- AWS or any self-hosted server.

**Anti-goals (a failure even if it runs)**
- Fake or inflated data of any kind: replaying the same clip, inventing cameras, reporting numbers after a camera has turned.
- Any publicly writable endpoint.
- Anything that can incur cost.

## 3. Constraints

- Zero cost: GitHub Actions (free for public repositories) and GitHub Pages.
- Every commit is authored as the repository owner: MARKYangL <90874019+MARKYangL@users.noreply.github.com>, with no trailers.
- Only aggregate numbers are stored: no video, screenshots or plates.
- Data source: Caltrans CWWP2 (https://cwwp2.dot.ca.gov). It is published for third-party integration and free to use, and its content is generally in the public domain. The dashboard and README credit the source and link the Caltrans Conditions of Use.
- Caltrans streams are H.264 HLS. Headless Chromium cannot decode H.264, so Actions uses Playwright's `channel: 'chrome'` (Google Chrome is installed on the runner). Whether Chrome plays HLS natively has to be tested; if not, Lens vendors hls.js.

## 4. Approaches

| Approach | How | Trade-off |
|---|---|---|
| **A (chosen)** Everything on GitHub | Actions opens the deployed Lens in Chrome on a schedule to analyse the live streams and commits statistics as JSON; the dashboard is a static page that reads the JSON | No cost, cannot be abused, no server to maintain; hop's AWS parts are dropped |
| B GitHub processing, AWS storage and queries | Actions writes to DynamoDB through OIDC; the dashboard queries through a read-only API Gateway + Lambda | Keeps the AWS/Terraform work, but a read-only endpoint can still be abused into cost, and AWS has to be bootstrapped first |
| C Video processing on AWS | Lambda or Fargate pulls and analyses the streams | WebGL is hard on Lambda and an always-on container is billed by the hour; ruled out |

The author chose A: what matters most is spending nothing and keeping the data real.

## 5. Architecture

```
Caltrans HLS stream ──► deployed Lens page traffic.html?src=live&cam=<id>
                          ▲  (visitor's browser: the live page)
                          │
GitHub Actions, hourly ───┘  Playwright + Chrome, about 5 minutes per camera,
        │                    reads window.__traffic
        ▼
data branch data/*.json ──commit──► same workflow deploys Pages ──► dashboard (static)
```

Responsibilities:
- **Lens**: the engine, the camera registry (with calibration), live mode and moved-camera detection. Both the live page and the collector need these, so they live in Lens.
- **traffic-watch**: the collector, the scheduled workflow, the data and the dashboard.

## 6. Changes in Lens

### 6.1 Camera registry `lens/cameras.json`
One entry per camera:
- `id` (short, such as `d7-301`), `name`, `route`, `direction`, `district`
- `stream`: the HLS URL; `info`: CWWP2 location details
- `size`: the video resolution used for calibration
- `points`: 4 image points (the same format as the I-495 clip), plus `cycles` (dash cycles) and `lanes` (lane count)
- `postedMph`: the speed limit, checked for each camera, with its source in a `postedSource` note field
- `reference`: path of a reference thumbnail (`media/cams/<id>.jpg`, small and grey, used only to detect a moved camera, never as a recording)
- `roi`: an optional detection region

The implementer picks the first cameras: a fixed view, clear lane dashes, enough traffic and at least 640×480. Known candidates: D7 CAM 301 (I-105 at Sepulveda, 1280×720) and D11 C209 (I-8 at Fairmount, 640×480).

### 6.2 Live mode `traffic.html?src=live&cam=<id>`
- A third source next to sim and video, shown as a camera dropdown.
- A `<video>` plays the HLS stream (natively or through hls.js). The analysis reuses video mode: the homography comes from the registry, there is no stabilisation, and the background model starts cold.
- A live stream has no loop point, so statistics are rolling.
- `window.__traffic` gains `mode: 'live'`, `cam`, `mediaSeconds` (media time analysed), `moved` (the moved-camera result), `streamOk`, and the same statistics as video mode. The per-vehicle speed list must also be available, for percentiles.
- The page credits Caltrans and says the stream is analysed live and not stored.

### 6.3 Moved-camera detection
- When analysis starts, and every 30 seconds after, the current frame is reduced to a small grey edge map and compared with the reference by NCC.
- Below a threshold, `moved = true`: the page shows "camera has moved, measurement paused" and nothing more is counted.
- The threshold is tuned on real frames: the same camera at different times (including overcast and dusk) must not trigger, and a manual pan or zoom must.

### 6.4 Calibration tool
- Reuse the existing draggable calibration points. Add an Export button that writes the current points and reference frame as a registry entry, available only during development (`?dev=1`).

## 7. traffic-watch

### 7.1 Repository changes
- Delete `backend/`, `infra/`, the AWS workflows and dependencies. AWS was never deployed (the bootstrap never ran), so there are no live resources to destroy.
- Keep `web/` on React 19 + Vite 8 and turn it into the dashboard.
- Add a `collector/` workspace (Node + Playwright).
- Rename the repository on GitHub from hop to traffic-watch (the old URL redirects); Pages moves to `/traffic-watch/`.
- Rewrite the README to cover the data source, method and limits.

### 7.2 Collector `collector/`
- Read `cameras.json` from the deployed Lens, then for each camera:
  1. Probe the stream (HTTP 200 and a segment can be fetched). If it is unavailable, record `skipped: 'stream'`.
  2. Record about 5 minutes of the stream on the runner and remux it to mp4 (no transcoding). Then open `https://markyangl.github.io/lens/traffic.html?src=live&cam=<id>&video=<local URL>` in Chrome. The runner has no GPU and software rendering cannot keep up with real time; playing a local file lets video mode's adaptive playback rate do its job. Delete the mp4 right after analysis; nothing is archived.
  3. Wait for the background to converge (warm-up, not counted).
  4. After about 5 minutes of media time, read `window.__traffic`. If `moved` was reported at any point, record `skipped: 'moved'`.
- Cameras are isolated from each other: one failure (timeout, page error) is recorded for that camera only.
- Times are recorded in UTC; the dashboard shows them in the camera's local time (America/Los_Angeles).

### 7.3 Data format
- All paths below are on the `data` branch.
- `data/days/YYYY-MM-DD.json`: an array of the day's records. Each record:
  ```json
  {
    "t": "2026-12-08T22:17:00Z", "cam": "d7-301",
    "status": "ok" | "skipped", "reason": "stream" | "moved" | "error" | null,
    "seconds": 300, "tracks": 171, "vehicles": 142,
    "speedMph": { "p10": 51.2, "p50": 63.8, "p90": 74.1, "mean": 63.1 },
    "speeding": 9, "postedMph": 65, "thresholdMph": 75,
    "towards": 80, "away": 62, "flags": []
  }
  ```
- Field meanings (the implementer's call; the author can change them):
  - `tracks`: every track seen in the window; this stands for traffic volume.
  - `vehicles`: vehicles with a measured speed. Percentiles and speeding use only these.
  - `speeding`: vehicles faster than `thresholdMph`, where `thresholdMph = postedMph + 10` as the author confirmed. Each record stores its threshold, so old records still read correctly if the definition changes.
  - `flags`: results of plausibility checks, for example `implausible` when the median is more than 25 mph from the limit. A flagged record stays `ok` and is not excluded (congestion is real); the dashboard marks it.
- `data/summary.json`: each camera's latest status, 7- and 30-day aggregates and the list of available days. It is regenerated after every run, so the dashboard loads it and only a few day files.
- Append-only: existing records are never rewritten, and a change of algorithm affects only later records. If old data ever needs reinterpreting, `summary.json` carries `engineVersion` (the Lens commit).

### 7.4 Scheduled workflow `.github/workflows/collect.yml`
- `schedule` hourly (off the hour, such as minute 17), plus `workflow_dispatch`.
- `concurrency` allows one run at a time, and `timeout-minutes` caps it.
- Data lives on its own `data` branch (it must not be called `gh-pages`). main holds only code; the data branch holds only `data/` (an orphan branch).
- After a run, commit to `data` as the repository owner (message such as `data: 2026-12-08 22:17Z`) and push. This way:
  - the commits do not count on the author's contribution graph, since GitHub counts only the default branch and `gh-pages`;
  - they do not trigger CI on main.
- On a push conflict (for example a manual run colliding with the schedule), rebase and retry; `concurrency` prevents most of these.
- Pages deployment: check out the code from main and `data/` from the `data` branch, and bundle them together. Pushes made with `GITHUB_TOKEN` do not trigger other workflows, so the collect workflow deploys right after committing data; code changes on main are deployed by the deploy workflow (which also bundles the `data` branch).
- A run where every camera was skipped is still committed, as an honest record.
- GitHub disables schedules in repositories with no activity for 60 days; the hourly data commits count as activity.

### 7.5 Dashboard `web/`
- Home: one card per camera with name, road, limit, latest status, median speed, share over the threshold and volume.
- Volume (the implementer's call): shown as "about N vehicles per hour", scaled from the 5-minute sample and labelled clearly as estimated from it. The raw sample count is shown too, so the estimate is never presented as a measured total. A link opens the camera live in Lens.
- Camera detail: hourly volume and speed percentile trends (7 and 30 days), a weekday × hour heatmap, and availability (ok / skipped share and reasons).
- A "Methods and limits" section that makes four points clear:
  - real footage has no hand-checked ground truth;
  - accuracy figures come from the Lens simulation;
  - low-resolution cameras have larger errors;
  - a moved camera is skipped automatically.
- Charts follow the dataviz guidelines and read well in light and dark mode.
- Language toggle, like the personal site and Lens.

## 8. Testing

- **Lens unit tests**: moved-camera detection (the same view passes; a pan or zoom triggers) and registry parsing.
- **Lens e2e**: live mode without the network. Live mode can run on a local video plus a registry entry; the e2e reuses the I-495 clip and calibration to check the statistics, the `moved` field and the skip logic.
- **traffic-watch unit tests (vitest)**: record building, `summary.json` aggregation, percentiles, skip reasons.
- **Collector smoke test**: the whole flow against a locally served Lens page (Playwright), without touching Caltrans.
- **Field test**: one manual Actions run before launch, to confirm the runner reaches wzmedia.dot.ca.gov and Chrome plays the streams.

## 9. Risks

| Risk | Response |
|---|---|
| An operator turns the camera | Moved-camera detection and skipping; the dashboard shows availability |
| Streams often return 404/403 | Probe each one every run; record skipped; keep spare cameras |
| Actions cannot reach Caltrans, or Chrome cannot play HLS | Test this first; fall back to hls.js; if unreachable, stop and discuss with the author |
| Detection degrades at night and in rain | Record as usual; the dashboard shows results by time of day and hides nothing |
| Real speeds have no ground truth | Plausibility checks (median near the limit, consistency along a road), stated on the dashboard |
| The data directory grows without bound | One small file a day, a few MB a year; acceptable |

## 10. Decided by the author

- Caltrans public live streams are the source of real data.
- Approach A: everything on GitHub, no AWS.
- Rework the hop repository and rename it traffic-watch.
- No real plates read, no public write endpoint, no stored video.
- Commits are authored by the repository owner.
- Data commits go to a separate `data` branch and stay off the contribution graph.
- Speeding means more than 10 mph over the limit.

## 11. Left to the implementer

- Which 3–5 cameras, their calibration and checking their limits.
- The moved-camera threshold and its implementation.
- Fine-tuning warm-up and window length (about 5 minutes).
  - **Field results (2026-12-09, GitHub runner, Chrome with software rendering):** the runner reaches wzmedia.dot.ca.gov. Chrome decodes H.264 and plays HLS natively (`canPlayType` returns "maybe"). 1280×720 runs at about 2 frames per second, about 0.24× real time; 640×480 at about 5 frames per second, about 0.6×.
  - **Adjusted accordingly:** each camera's window becomes **3 minutes**, starting with **3 cameras**, at most one above 640×480. All cameras record at the same time (about 3 minutes) and are then analysed one by one, keeping a run under 40 minutes.
  - **Also found:** one recording had only 10 seconds of usable timeline, so stream timestamps sometimes jump. After recording, check that duration ≈ frames / frame rate and that the duration is at least 80% of the window; otherwise record `skipped: "stream"`. Timestamps are not regenerated, because that assumes a constant frame rate and would overstate speeds when frames are dropped.
- The dashboard's visual design (following the existing sites).
- Whether hls.js is needed (decided after the field test).
- A new project card on the personal site (a separate step, after launch).
