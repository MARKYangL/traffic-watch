# traffic-watch

[English](README.md) | 简体中文

每小时测量一次加州交通局（Caltrans）高速公路直播摄像头的车流量和车速。

每小时第 17 分钟，一个 GitHub Actions 任务把每个摄像头的公开直播录几分钟，然后在无头 Chrome 里交给 [Lens](https://github.com/MARKYangL/lens)（在浏览器里运行的交通摄像头）分析。Lens 用神经网络检测并跟踪车辆，根据车道标线标定测出车速。最后只保留数字，由 GitHub Pages 上的静态看板展示。

**看板：https://markyangl.github.io/traffic-watch/**

想用中文或英文直接问这些数据，可以用 [Traffic Ask](https://markyangl.github.io/traffic-ask/)（[源代码](https://github.com/MARKYangL/traffic-ask)）：AI 模型通过固定的数据查询来回答。

每个摄像头的每周汇总（典型车速、工作日与周末对比、最繁忙的时段、与上周相比）由 [Traffic Insights](https://markyangl.github.io/traffic-insights/)（[源代码](https://github.com/MARKYangL/traffic-insights)）用 Python 计算；看板页脚有它的链接。

看板上每个摄像头一张卡片（最新状态、7 天车速中位数、超速比例、估计每小时车流量）。每个摄像头有自己的页面：每小时车速趋势（中位数和第 10–90 百分位区间）、按星期和小时的热力图，以及可用率。「方法与局限」页说明了局限。看板是中英双语的，跟随设备的浅色或深色主题，两种主题下所有文字的对比度都达到 WCAG AA。

目前有一个已标定的摄像头（洛杉矶 I-105 与 Sepulveda Blvd 交叉口）；其他摄像头在白天完成标定后陆续加入。

## 测量什么

每个摄像头、每个时段记录：

- 通过测量区的车辆数
- 车速分位数（第 10、50、90 百分位），以及超过限速 10 mph 以上的车辆比例
- 行驶方向

每条记录还会说明这个时段是否被跳过、为什么：直播离线、摄像头转到了无法标定的视角、新视角还没标定完时段就结束了（`calibrating`），或者分析失败。某个视频片段一时加载失败会重试两次；被拒绝的请求（HTTP 403）不会重试。判断摄像头是否被转动的方法，是把每帧的边缘和一张参考缩略图做对齐，白天夜里都有效。

这些是云台变焦摄像头，调度员经常把它转到别的视角，一放就是几个小时。这时 Lens 会[自己标定这个视角](https://github.com/MARKYangL/lens/blob/main/README.zh-CN.md#自动标定)：用半分钟到两分钟的车流和车道线算出标定，只有通过自检才采用。每条记录写明用的是哪种标定（`calibration` 字段）：`registry` 是 Lens 的 `cameras.json` 里的手工标定，`auto` 是自动标定；加这个字段之前的记录都是 `registry`。Lens 学到的视角保存在 data 分支的 `data/presets.json` 里（一张 160 px 的灰度缩略图加四个点，和注册表一样），每次运行时再交给 Lens，所以每个视角只需要标定一次。自动标定的时段计入图表和中位数；看板上用空心圆圈标出，每个摄像头卡片上写明它们的占比。

每条记录写明是哪种检测器测的（`detector` 字段）：`nn` 是 Lens 的神经网络（YOLOX-Tiny），`classic` 是背景建模检测器。加这个字段之前的记录没有它，都是用 `classic` 测的。Actions 的机器没有显卡，所以 Lens 在 CPU 上用 WebAssembly SIMD 运行神经网络。采集脚本给页面加上 COOP 和 COEP 响应头（GitHub Pages 发不了这两个头），让页面处于跨源隔离状态，神经网络才能用上所有 CPU 核。采集时明确要求 `nn`，用别的方式测出的时段一律丢弃，这样机器繁忙时也不会悄悄换了测量方法。

## 不做什么

- **不保存视频或图片。** 录像分析完立即删除，也不识别车牌。唯一的画面数据是每个学到的视角一张 160 px 的灰度缩略图，用来认出这个视角。
- **真实道路上没有真值。** 车速是根据标定得出的估计值。Lens README 里的精度数字来自它的模拟器，那里的真实车速是已知的。
- **夜里更难。** 天黑后神经网络照样能按车的外形找到车辆，但能通过检查、测出车速的车比白天少。
- **没有服务器，也没有写入接口。** 数据由定时任务提交到单独的 `data` 分支，以静态文件发布。

## 数据来源

直播流来自加州交通局的 [Commercial Wholesale Web Portal（CWWP2）](https://cwwp2.dot.ca.gov)，按 Caltrans 的[使用条款](https://dot.ca.gov/conditions-of-use)使用。摄像头标定数据在 Lens 的 [`cameras.json`](https://github.com/MARKYangL/lens/blob/main/cameras.json) 里。

## 目录结构

| 路径 | 作用 |
|---|---|
| `collector/` | 录制直播、在 Chrome 里驱动 Lens、写入每日文件和汇总（TypeScript，vitest） |
| `web/` | 看板（React、Vite、手写 SVG 图表）；`npm run e2e -w web` 用测试数据检查构建出的网站，包括两种主题下每段文字的对比度 |
| `.github/workflows/collect.yml` | 每小时第 17 分钟由外部定时服务触发（见下文）：录制、分析、提交到 `data`、重新发布 |
| `.github/workflows/deploy.yml` | 构建看板，连同数据发布到 Pages |
| `data` 分支 | `data/days/YYYY-MM-DD.json` 和 `data/summary.json`，由每小时的任务追加；`data/presets.json`，Lens 自己标定过的视角 |

## 每小时触发

GitHub 自带的 `schedule` 只在 GitHub 有空时才运行，之前大部分小时都被跳过了，所以改由外部定时服务通过工作流的 `workflow_dispatch` 来启动采集。原来的定时任务保留作为备用；如果一次运行发现上次采集不到 40 分钟，就在第一步（[`scripts/collected-recently.sh`](scripts/collected-recently.sh)）停下：几秒钟内结束，不安装任何东西，也不重新发布网站。所以同一个小时不会记录两次，重复触发几乎没有开销。设置方法：

1. **一个只能启动这个工作流的 token。** GitHub > Settings > Developer settings > Personal access tokens > **Fine-grained tokens** > Generate new token。Repository access 选 **Only select repositories** > `traffic-watch`。Permissions 只给 **Actions: Read and write**，其他都不要。有效期选最长的，并记下到期日：token 过期后触发就会停止。
2. **定时服务。** 在 [cron-job.org](https://cron-job.org)（免费）新建一个任务：
   - URL：`https://api.github.com/repos/MARKYangL/traffic-watch/actions/workflows/collect.yml/dispatches`
   - 时间：每小时第 17 分钟
   - Advanced > Request method 选 **POST**；请求头 `Authorization: Bearer <你的 token>`、`Accept: application/vnd.github+json`、`X-GitHub-Api-Version: 2022-11-28`；请求体 `{"ref":"main"}`
3. **检查。** 点 "Test run" 应该返回 HTTP 204，Actions 里会出现一次 `collect` 运行。

## 许可证

MIT © 2026 Yang Li
