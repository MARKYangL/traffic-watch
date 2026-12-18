# traffic-watch

English | [简体中文](README.zh-CN.md)

Hourly traffic measurements from live Caltrans freeway cameras.

Every hour, at :17, a GitHub Actions job records a few minutes of each camera's public stream. It runs the recording through [Lens](https://github.com/MARKYangL/lens), the browser-based traffic camera, in headless Chrome. Lens detects and tracks vehicles with its neural network and measures their speed from a lane-marking calibration. Only the numbers are kept. A static dashboard on GitHub Pages shows them.

**Dashboard: https://markyangl.github.io/traffic-watch/**

To ask questions about the data in plain English or Chinese, see [Traffic Ask](https://markyangl.github.io/traffic-ask/) ([source](https://github.com/MARKYangL/traffic-ask)): an AI model answers from typed queries over these records.

A weekly summary of each camera (typical speed, weekdays against the weekend, busiest hours, week over week) is computed in Python by [Traffic Insights](https://markyangl.github.io/traffic-insights/) ([source](https://github.com/MARKYangL/traffic-insights)); the dashboard footer links to it.

The dashboard has a card per camera (latest status, 7-day median speed, share over the limit, estimated vehicles per hour). Each camera has its own page with an hourly speed trend (median and the 10th–90th percentile band), a weekday × hour heatmap and availability. A Methods page sets out the limits. It is bilingual (English and Chinese), follows the device's light or dark theme, and keeps every piece of text at WCAG AA contrast in both.

Started with one calibrated camera (I-105 at Sepulveda Blvd, Los Angeles); more are added as they are calibrated in daylight.

## What is measured

For each camera and window:

- vehicles through the measurement zone
- speed percentiles (10th, 50th, 90th) and the share of vehicles more than 10 mph over the posted limit
- travel direction

Each record also says whether the window was skipped, and why: the stream was offline, the camera had been turned to a view that could not be calibrated, the window ended while a new view was still being calibrated (`calibrating`), or the analysis failed. A segment that briefly fails to load is retried twice; a refused request (HTTP 403) is not. A turned camera is detected by aligning each frame's edges with a reference thumbnail, which works by day and by night.

These are pan-tilt-zoom cameras, and operators often leave one on another view for hours. Lens then [calibrates that view by itself](https://github.com/MARKYangL/lens#automatic-calibration), from half a minute to two minutes of traffic and the lane markings, and uses the result only if its self-checks pass. Each record says which calibration measured it (`calibration`): `registry` is the hand calibration in Lens's `cameras.json`, `auto` the automatic one; records from before the field are all `registry`. A view Lens has learned is kept in `data/presets.json` on the data branch (a 160 px gray thumbnail and four points, like the registry) and handed back to Lens on every run, so each view is calibrated once. Automatic windows count in the charts and medians; the dashboard marks them with open rings and gives their share on each camera card.

Each record names the detector that measured it (`detector`): `nn` is Lens's neural network (YOLOX-Tiny), `classic` its background-subtraction detector. Records from before the field existed have none and were all made with `classic`. The runners have no GPU, so Lens runs the network on the CPU with WebAssembly SIMD; the collector makes the page cross-origin isolated (it adds the COOP and COEP headers GitHub Pages cannot send) so the network uses every core. It asks for `nn` by name and rejects a window measured otherwise, so a busy runner cannot quietly switch methods.

## What is not

- **No video or images are stored.** The recording is deleted as soon as it has been analysed, and no plates are read. The only picture data is a 160 px gray thumbnail per learned view, used to recognise the view.
- **There is no ground truth on a live road.** Speeds are estimates from the calibration. The accuracy figures in the Lens README come from its simulator, where the true speeds are known.
- **Night is harder.** After dark the neural network still finds vehicles by their shape, but fewer speeds pass the checks than by day.
- **No server and no write endpoint.** Data is committed by the scheduled job to a separate `data` branch and published as static files.

## Data source

Live streams from the California Department of Transportation's [Commercial Wholesale Web Portal (CWWP2)](https://cwwp2.dot.ca.gov), used under the Caltrans [conditions of use](https://dot.ca.gov/conditions-of-use). Camera calibrations live in Lens's [`cameras.json`](https://github.com/MARKYangL/lens/blob/main/cameras.json).

## Layout

| Path | Role |
|---|---|
| `collector/` | Records streams, drives Lens in Chrome, writes day files and a summary (TypeScript, vitest) |
| `web/` | Dashboard (React, Vite, hand-drawn SVG charts); `npm run e2e -w web` checks the built site against fixture data, including the contrast of every piece of text in both themes |
| `.github/workflows/collect.yml` | Hourly at :17, started by an external scheduler (see below): record, analyse, commit to `data`, republish |
| `.github/workflows/deploy.yml` | Build the dashboard and publish it to Pages with the data |
| `data` branch | `data/days/YYYY-MM-DD.json` and `data/summary.json`, appended by the hourly job; `data/presets.json`, the views Lens has calibrated by itself |

## Hourly trigger

GitHub's own `schedule` runs only when GitHub has capacity and skipped most hours, so an external scheduler starts the collection instead, through the workflow's `workflow_dispatch`. The schedule stays as a fallback; a run that finds a collection less than 40 minutes old stops at its first step ([`scripts/collected-recently.sh`](scripts/collected-recently.sh)), within seconds and before anything is installed, and publishes nothing, so an hour is never recorded twice and a duplicate trigger costs almost nothing. Setting it up:

1. **A token that can only start this workflow.** GitHub > Settings > Developer settings > Personal access tokens > **Fine-grained tokens** > Generate new token. Repository access: **Only select repositories** > `traffic-watch`. Permissions: **Actions: Read and write** (nothing else). Choose the longest expiry and note the date: the trigger stops when the token expires.
2. **The scheduler.** At [cron-job.org](https://cron-job.org) (free), create a job:
   - URL: `https://api.github.com/repos/MARKYangL/traffic-watch/actions/workflows/collect.yml/dispatches`
   - Schedule: every hour at minute 17
   - Advanced > Request method **POST**; headers `Authorization: Bearer <the token>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`; request body `{"ref":"main"}`
3. **Check.** "Test run" should answer HTTP 204, and a `collect` run appears under Actions.

## License

MIT © 2026 Yang Li
