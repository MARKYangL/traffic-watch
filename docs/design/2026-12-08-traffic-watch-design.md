# traffic-watch 设计文档

日期：2026-12-08
仓库：MARKYangL/hop → 改名为 MARKYangL/traffic-watch
相关仓库：MARKYangL/lens（分析引擎）

## 1. 目的

作者的本职工作是高速公路执法摄像头。Lens 已经能在浏览器里用 WebGL2 做车辆检测、跟踪、单应性标定和测速，但真实画面只有一段固定的 I-495 录像，数据不会增长。

traffic-watch 把 Lens 接到 **Caltrans 公开直播摄像头** 上，定时采集真实统计数据，并用静态看板展示。它是个人网站上的作品集项目，读者是招聘方和同行。他们应该能看到：

- 几条加州高速公路最近几天、几周的真实车流量与车速分布；
- 一个直播页面：在访客自己的浏览器里实时识别车辆并测速；
- 数据怎么来的、可信到什么程度（写得诚实）。

## 2. 目标 / 非目标 / 反目标

**目标**
- 每小时自动采集 3–5 个摄像头，每个约 5 分钟，产出统计记录并提交到仓库。
- 静态看板（GitHub Pages）展示趋势与每个摄像头的数据质量。
- 直播页面（在 Lens 里）：浏览器直接播放 Caltrans HLS 流并实时分析。
- 双语（EN/ZH），与个人网站和 Lens 一致。

**非目标**
- 读取真实车辆车牌（不做，模拟场景里仍保留）。
- 真实画面上的压实线变道检测（看不清实线，也没有真值）。
- 保存视频或截图（Caltrans 自己不存档，我们也不存）。
- 报警、推送、用户账户。
- AWS 或任何自建服务器。

**反目标（即使能跑也算失败）**
- 任何形式的假数据或虚增数据：重复跑同一段录像、编造摄像头、在摄像头转动后继续出数。
- 任何公开可写的接口。
- 任何可能产生费用的东西。

## 3. 约束

- 成本为零：GitHub Actions（公开仓库免费）+ GitHub Pages。
- 提交作者统一用仓库主人身份：MARKYangL <90874019+MARKYangL@users.noreply.github.com>。不出现任何 AI 署名或 trailer。
- 只存聚合数字，不存视频、截图、车牌。
- 数据来源：Caltrans CWWP2（https://cwwp2.dot.ca.gov）。官方定位是供第三方集成，免费使用，内容一般属于公共领域。看板与 README 注明来源，并链接 Caltrans Conditions of Use。
- Caltrans 流是 H.264 HLS。headless Chromium 不支持 H.264，Actions 里要用 Playwright 的 `channel: 'chrome'`（runner 上有 Google Chrome）。Chrome 是否原生支持 HLS 需要实测，不支持就在 Lens 里 vendor hls.js。

## 4. 方案比较

| 方案 | 做法 | 取舍 |
|---|---|---|
| **A（选定）** 全部放在 GitHub | Actions 定时用 Chrome 打开线上 Lens 分析直播流，统计 JSON 提交到仓库；看板是读 JSON 的静态页 | 零成本，无法被刷，不用维护服务器；hop 原来的 AWS 部分不再使用 |
| B GitHub 处理 + AWS 存储/查询 | Actions 经 OIDC 写 DynamoDB，看板经 API Gateway + Lambda 只读查询 | 保留 AWS/Terraform 能力，但只读接口仍可能被刷出费用，还要先完成 AWS 初始化 |
| C AWS 上处理视频 | Lambda/Fargate 拉流分析 | Lambda 跑 WebGL 困难，常驻容器按小时计费，排除 |

作者选了 A：最在意的是不花冤枉钱和数据真实。

## 5. 架构

```
Caltrans HLS 流 ──► Lens 线上页面 traffic.html?src=live&cam=<id>
                       ▲  （访客浏览器：直播页面）
                       │
GitHub Actions 每小时 ─┘  Playwright + Chrome，逐个摄像头分析约 5 分钟
        │                 读 window.__traffic
        ▼
data 分支 data/*.json ──提交──► 同一工作流部署 Pages ──► 看板（静态）
```

职责划分：
- **Lens**：引擎 + 摄像头注册表（含标定）+ 直播模式 + 摄像头转动检测。这些在直播页面和采集里都要用，所以放在 Lens。
- **traffic-watch**：采集脚本、定时工作流、数据、看板。

## 6. Lens 侧改动

### 6.1 摄像头注册表 `lens/cameras.json`
每个摄像头一条：
- `id`（短名，如 `d7-301`）、`name`、`route`、`direction`、`district`
- `stream`：HLS 地址；`info`：CWWP2 位置信息
- `size`：标定时的视频分辨率
- `points`：4 个图像点（同现有 I-495 的格式）+ `cycles`（虚线周期数）、`lanes`（车道数）
- `postedMph`：限速，逐个查实，来源记在注释字段 `postedSource`
- `reference`：参考帧缩略图路径（`media/cams/<id>.jpg`，低分辨率灰度，只用于转动检测，不作为录像存档）
- `roi`：可选的检测区域

初始摄像头由实现者挑选。标准：画面固定、车道虚线清楚、车流量足、分辨率 ≥ 640×480。已知候选：D7 CAM 301（I-105 Sepulveda，1280×720）、D11 C209（I-8 Fairmount，640×480）。

### 6.2 直播模式 `traffic.html?src=live&cam=<id>`
- 第三种来源，和 sim、video 并列。UI 上是一个摄像头下拉框。
- 用 `<video>` 播放 HLS（原生或 hls.js），分析管线复用现有 video 模式：单应性来自注册表，没有稳像，背景模型从冷启动开始收敛。
- 直播没有循环点，统计是滚动的。
- `window.__traffic` 增加：`mode: 'live'`、`cam`、`mediaSeconds`（已分析的媒体时长）、`moved`（转动检测结果）、`streamOk`，以及和 video 模式相同的统计字段。另外需要能拿到按车辆的速度列表，用来算分位数。
- 页面注明来源（Caltrans）和"实时分析、不存储"。

### 6.3 转动检测
- 开始分析时，以及之后每 30 秒，把当前帧缩小成灰度边缘图，和参考帧做 NCC。
- 低于阈值就判定 `moved = true`。页面上显示"摄像头已转动，暂停测量"，并且不再计入统计。
- 阈值用实际抓到的帧调：同一摄像头、不同时段（含阴天、傍晚）不能误报；人为平移或变焦后必须报警。

### 6.4 标定工具
- 沿用现有的拖动标定点 UI。新增"导出"按钮，把当前点位和参考帧导出成注册表条目，只在开发时使用（`?dev=1`）。

## 7. traffic-watch 侧

### 7.1 仓库改造
- 删除 `backend/`、`infra/`、AWS 相关工作流和依赖。AWS 从未初始化部署（bootstrap 没做过），所以没有在运行、需要销毁的资源。
- `web/` 保留 React 19 + Vite 8，改成看板。
- 新增 `collector/` workspace（Node + Playwright）。
- 在 GitHub 上把仓库从 hop 改名为 traffic-watch（旧地址自动跳转），Pages 地址变为 `/traffic-watch/`。
- README 重写（EN + 中文摘要）：说明数据来源、方法、局限。

### 7.2 采集脚本 `collector/`
- 读取 Lens 线上的 `cameras.json`，逐个摄像头执行：
  1. 先探测流是否可用（HTTP 200 且能拿到分片），不可用就记 `skipped: 'stream'`。
  2. 先在 runner 上录约 5 分钟直播流，并转封装为 mp4（不转码）。然后用 Chrome 打开 `https://markyangl.github.io/lens/traffic.html?src=live&cam=<id>&video=<本地地址>`。这样做的原因是 runner 没有 GPU，软件渲染跟不上实时；改成播放本地文件后，可以沿用 video 模式的自适应播放速度。分析完立即删除 mp4，不存档。
  3. 等背景收敛（预热，不计入统计）。
  4. 采集约 5 分钟媒体时长后读取 `window.__traffic`；期间只要报过 `moved`，就记 `skipped: 'moved'`。
- 各摄像头之间相互隔离：单个失败（超时、页面错误）只记录到该摄像头。
- 采样时间按 UTC 记录；看板按摄像头当地时间（America/Los_Angeles）展示。

### 7.3 数据格式
- 以下路径都在 `data` 分支上。
- `data/days/YYYY-MM-DD.json`：当天所有记录的数组。每条：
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
- 字段含义（实现者的判断，作者可改）：
  - `tracks`：窗口内出现过的所有轨迹数，代表车流量。
  - `vehicles`：成功测出车速的车辆数。分位数和超速只基于这些车。
  - `speeding`：车速 > `thresholdMph` 的车辆数。`thresholdMph = postedMph + 10`，这是作者确认过的定义。每条记录都写入阈值，以后改定义时旧记录仍能正确解读。
  - `flags`：合理性检查的结果，比如车速中位数与限速相差 25 mph 以上时记 `implausible`。被标记的记录仍然是 `ok`，不会被排除（拥堵是真实的），看板上用标记显示出来。
- `data/summary.json`：每个摄像头的最新状态、近 7 天和 30 天的聚合、可用天数列表。每次采集后重新生成，看板只需加载它和少数几个日文件。
- 只增不改：已有记录不重写，改算法只影响之后的记录。如果需要重新解释旧数据，在 `summary.json` 里带上 `engineVersion`（Lens 提交号）。

### 7.4 定时工作流 `.github/workflows/collect.yml`
- `schedule` 每小时一次（错开整点，如第 17 分），同时支持 `workflow_dispatch`。
- `concurrency` 保证同一时间只跑一个，`timeout-minutes` 设上限。
- 数据放在独立的 `data` 分支（不能叫 `gh-pages`）。main 上只有代码，data 分支上只有 `data/` 目录（orphan 分支）。
- 采集完成后，以仓库主人身份提交到 `data` 分支（message 如 `data: 2026-12-08 22:17Z`），然后 push。这样做的好处：
  - GitHub 只统计默认分支和 `gh-pages` 上的提交，所以这些提交不会计入作者主页的贡献图；
  - 也不会触发 main 上的 CI。
- push 冲突（例如手动触发和定时任务撞在一起）时，先 rebase 再重试；`concurrency` 也能避免大部分冲突。
- Pages 部署：构建时检出 main 的代码，再检出 `data` 分支的 `data/`，一起打包。用 `GITHUB_TOKEN` 推送不会触发其他工作流，所以 collect 工作流在提交数据后直接部署；main 上的代码有变更时，由 deploy 工作流部署（同样会带上 `data` 分支的数据）。
- 采集结果全部是 skipped 时也要提交，诚实记录。
- GitHub 会停用 60 天无活动仓库的定时任务，每小时的数据提交本身就算活动。

### 7.5 看板 `web/`
- 首页：每个摄像头一张卡片，显示名称、路段、限速、最近一次状态、车速中位数、超速比例和车流量。
- 车流量的展示（实现者的判断）：显示"约 N 辆/小时"，由 5 分钟样本按比例换算，旁边明确标注"由 5 分钟采样估算"。原始的样本计数也一并显示，不把换算结果包装成实测总数。另有"在 Lens 中看直播"的链接。
- 摄像头详情：按小时的车流量与车速分位数趋势（7 天和 30 天），按星期几、按小时的热力图，可用率（ok / skipped 比例与原因）。
- "方法与局限"段落要讲清楚四点：
  - 真实数据没有人工核对的真值；
  - 精度指标来自 Lens 模拟测试；
  - 低分辨率摄像头误差更大；
  - 摄像头转动时自动跳过。
- 图表遵循 dataviz 规范，浅色和深色模式都要可读。
- 双语切换，与个人网站和 Lens 一致。

## 8. 测试

- **Lens 单元测试**：转动检测（同一画面通过，平移、缩放后报警）、注册表解析。
- **Lens e2e**：直播模式不依赖外网。live 模式允许用本地视频 + 注册表条目运行，e2e 复用现有 I-495 录像和标定，验证统计输出、`moved` 字段和跳过逻辑。
- **traffic-watch 单元测试（vitest）**：记录生成、`summary.json` 聚合、分位数、跳过原因处理。
- **采集脚本冒烟测试**：对一个本地服务的 Lens 页面跑完整流程（Playwright），不访问 Caltrans。
- **实测**：上线前在 Actions 里手动触发一次，确认 runner 能连上 wzmedia.dot.ca.gov，并且 Chrome 能播放这些流。

## 9. 风险

| 风险 | 应对 |
|---|---|
| 摄像头被调度员转动 | 转动检测 + 跳过；看板显示可用率 |
| 流时常 404/403 | 每次逐个探测；记录 skipped；摄像头数量留余量 |
| Actions 连不上 Caltrans，或 Chrome 播不了 HLS | 第一步先做实测；播不了就用 hls.js；连不上就停下来和作者商量 |
| 夜间和雨天检测变差 | 记录照常；看板按时段显示，不隐藏 |
| 真实测速没有真值 | 合理性检查（中位数接近限速、同路段一致），并在看板写明 |
| 数据目录无限增长 | 每天一个小文件，一年约几 MB，可接受 |

## 10. 作者已决定

- 用 Caltrans 公开直播流作为真实数据来源。
- 方案 A：全部放在 GitHub，不用 AWS。
- 改造 hop 仓库，并改名为 traffic-watch。
- 不读真实车辆车牌，没有任何公开写入接口，不存视频。
- 提交作者为仓库主人，不出现 AI 署名。
- 数据提交放在独立的 `data` 分支，不计入贡献图。
- 超速 = 超过限速 10 mph。

## 11. 留给实现者

- 具体挑哪 3–5 个摄像头，以及它们的标定与限速核实。
- 转动检测的阈值和实现细节。
- 预热时长、采集时长的微调（大约 5 分钟）。
  - **实测结果（2026-12-09，GitHub runner，Chrome + 软件渲染）：** runner 能连上 wzmedia.dot.ca.gov。Chrome 能解码 H.264，并且原生支持 HLS（`canPlayType` 返回 "maybe"）。1280×720 每秒处理约 2 帧，播放速度约为实时的 0.24 倍；640×480 每秒处理约 5 帧，约 0.6 倍。
  - **据此调整：** 每个摄像头的采集窗口改为 **3 分钟**，摄像头数量先定 **3 个**，其中最多 1 个超过 640×480。所有摄像头先同时录制（约 3 分钟），再逐个分析，整次运行控制在 40 分钟以内。
  - **另外发现：** 有一次录制只得到 10 秒的有效时间轴，说明流的时间戳偶尔会跳变。录制完成后要校验"时长 ≈ 帧数 / 帧率"且时长 ≥ 窗口的 80%，不满足就记为 `skipped: "stream"`。不重新生成时间戳，因为那样会假设帧率恒定，丢帧时会把车速测高。
- 看板的具体视觉设计（遵循现有站点风格）。
- 是否需要 hls.js（实测后定）。
- 个人网站上的新项目卡片（单独一步，项目上线后再做）。
