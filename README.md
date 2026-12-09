# traffic-watch

Hourly traffic measurements from live Caltrans freeway cameras.

Every hour a GitHub Actions job records a few minutes of each camera's public stream. It runs the recording through [Lens](https://github.com/MARKYangL/lens), the browser-based traffic camera, in headless Chrome. Lens detects and tracks vehicles on the GPU and measures their speed from a lane-marking calibration. Only the numbers are kept. A static dashboard on GitHub Pages shows them.

> Work in progress: the dashboard and the hourly collection are being built.

## What is measured

For each camera and window:

- vehicles through the measurement zone
- speed percentiles (10th, 50th, 90th) and the share of vehicles more than 10 mph over the posted limit
- travel direction

Each record also says whether the window was skipped, and why: the stream was offline, or the camera had been turned away from its calibrated view.

## What is not

- **No video or images are stored.** The recording is deleted as soon as it has been analysed, and no plates are read.
- **There is no ground truth on a live road.** Speeds are estimates from the calibration. The accuracy figures in the Lens README come from its simulator, where the true speeds are known.
- **No server and no write endpoint.** Data is committed by the scheduled job to a separate `data` branch and published as static files.

## Data source

Live streams from the California Department of Transportation's [Commercial Wholesale Web Portal (CWWP2)](https://cwwp2.dot.ca.gov), used under the Caltrans [conditions of use](https://dot.ca.gov/conditions-of-use). Camera calibrations live in Lens's [`cameras.json`](https://github.com/MARKYangL/lens/blob/main/cameras.json).

## Layout

| Path | Role |
|---|---|
| `collector/` | Records streams, drives Lens in Chrome, writes day files and a summary (TypeScript, vitest) |
| `web/` | Dashboard (React, Vite) |
| `data` branch | `data/days/YYYY-MM-DD.json` and `data/summary.json`, appended by the hourly job |

## 中文简介

traffic-watch 每小时自动采集几路加州交通局（Caltrans）公开的高速公路直播摄像头。GitHub Actions 先把每路直播录几分钟，再交给 Lens（在浏览器里用 WebGL2 实现的交通摄像头）在无头 Chrome 里分析：检测和跟踪车辆，根据车道虚线标定测速。录像分析完立即删除，只保留统计数字（车流量、车速分位数、超速比例、行驶方向），也不识别车牌。数据提交到单独的 `data` 分支，看板是 GitHub Pages 上的静态页面，没有服务器，也没有任何公开的写入接口。

## License

MIT © 2026 Yang Li
