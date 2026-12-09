# traffic-watch

Hourly traffic measurements from live Caltrans freeway cameras.

Every hour a GitHub Actions job records a few minutes of each camera's public stream. It runs the recording through [Lens](https://github.com/MARKYangL/lens), the browser-based traffic camera, in headless Chrome. Lens detects and tracks vehicles on the GPU and measures their speed from a lane-marking calibration. Only the numbers are kept. A static dashboard on GitHub Pages shows them.

**Dashboard: https://markyangl.github.io/traffic-watch/**

The dashboard has a card per camera (latest status, 7-day median speed, share over the limit, estimated vehicles per hour). Each camera has its own page with an hourly speed trend (median and the 10th–90th percentile band), a weekday × hour heatmap and availability. A Methods page sets out the limits. It is bilingual (English and Chinese).

Started with one calibrated camera (I-105 at Sepulveda Blvd, Los Angeles); more are added as they are calibrated in daylight.

## What is measured

For each camera and window:

- vehicles through the measurement zone
- speed percentiles (10th, 50th, 90th) and the share of vehicles more than 10 mph over the posted limit
- travel direction

Each record also says whether the window was skipped, and why: the stream was offline, the camera had been turned away from its calibrated view, or the analysis failed. A turned camera is detected by aligning each frame's edges with a reference thumbnail, which works by day and by night.

Each record names the detector that measured it (`detector`): `nn` is Lens's neural network (YOLOX-Tiny), `classic` its background-subtraction detector. Records from before the field existed have none and were all made with `classic`. The runners have no GPU, so Lens runs the network on the CPU with WebAssembly SIMD; the collector makes the page cross-origin isolated (it adds the COOP and COEP headers GitHub Pages cannot send) so the network uses every core. It asks for `nn` by name and rejects a window measured otherwise, so a busy runner cannot quietly switch methods.

## What is not

- **No video or images are stored.** The recording is deleted as soon as it has been analysed, and no plates are read.
- **There is no ground truth on a live road.** Speeds are estimates from the calibration. The accuracy figures in the Lens README come from its simulator, where the true speeds are known.
- **Night is thin.** After dark Lens follows headlights, so vehicles are counted, but few speeds can be measured.
- **No server and no write endpoint.** Data is committed by the scheduled job to a separate `data` branch and published as static files.

## Data source

Live streams from the California Department of Transportation's [Commercial Wholesale Web Portal (CWWP2)](https://cwwp2.dot.ca.gov), used under the Caltrans [conditions of use](https://dot.ca.gov/conditions-of-use). Camera calibrations live in Lens's [`cameras.json`](https://github.com/MARKYangL/lens/blob/main/cameras.json).

## Layout

| Path | Role |
|---|---|
| `collector/` | Records streams, drives Lens in Chrome, writes day files and a summary (TypeScript, vitest) |
| `web/` | Dashboard (React, Vite, hand-drawn SVG charts); `npm run e2e -w web` checks the built site against fixture data |
| `.github/workflows/collect.yml` | Hourly at :17: record, analyse, commit to `data`, republish |
| `.github/workflows/deploy.yml` | Build the dashboard and publish it to Pages with the data |
| `data` branch | `data/days/YYYY-MM-DD.json` and `data/summary.json`, appended by the hourly job |

## 中文简介

traffic-watch 每小时自动采集几路加州交通局（Caltrans）公开的高速公路直播摄像头。GitHub Actions 先把每路直播录几分钟，再交给 Lens（在浏览器里用 WebGL2 实现的交通摄像头）在无头 Chrome 里分析：检测和跟踪车辆，根据车道虚线标定测速。录像分析完立即删除，只保留统计数字（车流量、车速分位数、超速比例、行驶方向），也不识别车牌。数据提交到单独的 `data` 分支，看板是 GitHub Pages 上的静态页面（https://markyangl.github.io/traffic-watch/ ，中英双语），没有服务器，也没有任何公开的写入接口。看板包括每个摄像头的最新状态、7 天车速中位数、超速比例、估计车流量，每小时车速趋势、按星期与小时的热力图和可用性。夜间只能跟踪车灯，能测出的车速很少。

## License

MIT © 2026 Yang Li
