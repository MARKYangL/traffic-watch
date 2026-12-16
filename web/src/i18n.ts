export type Lang = "en" | "zh";

const en = {
  tagline: "Hourly speed and volume from live Caltrans freeway cameras, measured in the browser.",
  by: "by Yang Li",
  home: "Cameras",
  methods: "Methods & limits",
  loading: "Loading…",
  noData: "No data yet. The first hourly collection has not been published.",
  noDataCam: "No measurements for this camera in this period.",
  loadError: "Could not load the data. Try reloading the page.",
  updated: (t: string) => `Updated ${t}`,
  posted: (n: number) => `Posted ${n} mph`,
  last: "Last window",
  ok: "measured",
  skipped: { stream: "stream offline", moved: "camera moved", calibrating: "calibrating a new view", error: "analysis failed" } as Record<string, string>,
  okLabel: "Measured",
  median7: "Median speed, 7 days",
  speeding7: (n: number) => `Over ${n} mph, 7 days`,
  vph: "Vehicles per hour (est.)",
  vphLast: "Vehicles per hour, last window (est.)",
  raw: (n: number, s: number) => `${n} in ${Math.round(s / 60)} min`,
  flagsCol: "Flags",
  detectorCol: "Detector",
  detectorNames: { nn: "Neural network", classic: "Background" } as Record<string, string>,
  calibrationCol: "Calibration",
  calibrationNames: { registry: "By hand", auto: "Automatic" } as Record<string, string>,
  autoShare: (n: number, ok: number) => `${n} of ${ok} measured windows in 7 days used an automatic calibration (the camera was on another view).`,
  flagNames: { "no-vehicles": "no speeds measured", "few-vehicles": "under 3 measured", implausible: "implausible median" } as Record<string, string>,
  seen: "Seen",
  avail7: "Windows measured, 7 days",
  watchLive: "Watch live in Lens",
  details: "Trends",
  back: "All cameras",
  range: "Period",
  days: (n: number) => `Last ${n} days`,
  trendTitle: "Speed by hour",
  trendSub: "Median of measured vehicles (line); band from the 10th to the 90th percentile. Open rings: hours measured with an automatic calibration.",
  limit: "limit",
  heatTitle: "Typical speed by weekday and hour",
  heatSub: "Median of hourly median speeds, Pacific time. Empty cells have no measurements.",
  weekdays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  availTitle: "Availability",
  availSub: "Every hourly window, measured or skipped and why.",
  table: "Show as table",
  hour: "Hour (PT)",
  status: "Status",
  p10: "p10",
  p50: "Median",
  p90: "p90",
  vehicles: "Measured",
  speeding: "Speeding",
  mph: "mph",
  windows: (n: number) => (n === 1 ? "1 window" : `${n} windows`),
  pt: "PT",
  methodsBody: [
    ["What this is", "Every hour (GitHub runs scheduled jobs when it can, so some hours are skipped) a GitHub Actions job records a few minutes of each calibrated Caltrans camera, analyses the recording with Lens in a headless browser, and publishes only the aggregate numbers: speed percentiles, counts and status. Nothing else is stored."],
    ["Source", "Live CCTV streams from the California Department of Transportation (Caltrans) CWWP2 feeds. Caltrans does not endorse this project; streams are used as published and may be offline at any time."],
    ["Privacy", "No video, frames or images of vehicles are kept, and number plates are never read on live feeds. Each camera has a small grayscale reference thumbnail for each view it is calibrated in (160 pixels wide), used only to tell which view the camera shows."],
    ["How speed is measured", "Each camera is calibrated by hand from the lane markings (California: 12 ft dashes every 48 ft). Lens tracks vehicles through a measured zone and fits their speed from the time taken. In the Lens simulator, where the truth is known, speed error is about 1–2%."],
    ["Limits", "There is no ground truth on real feeds, so real-world accuracy is unverified. Low-resolution and distant cameras are less accurate. Before the neural network, few speeds were measured at night. Volume counts only vehicles followed through the calibrated lanes, so it undercounts the whole road, and vehicles per hour is an estimate scaled from a few minutes. Queues and congestion lower medians sharply."],
    ["Detector", "Until December 2026 Lens found vehicles by background subtraction, which misses stopped cars and at night sees headlight glow as vehicles. Since then it uses a neural network (YOLOX-Tiny), run on the runner's CPU with WebAssembly. Each window records which detector measured it (the Detector column), so the two series can be told apart; the change makes night speeds measurable for the first time."],
    ["Automatic calibration", "These are pan-tilt-zoom cameras, and operators often leave one on another view for hours. Lens then calibrates the new view by itself: half a minute to two minutes of traffic give the road's vanishing point, the empty road gives the lane lines and the 48 ft dash spacing, and the result is used only if self-checks pass (lane widths, parallel lines, vehicle widths, track directions). Each new view is learned once and kept, as a small grayscale thumbnail and four points, for later windows. On Lens's test clip it reproduces the hand calibration within 3%. Windows measured this way are included in the charts and medians and marked Automatic in the table; each camera card states their share."],
    ["Skipped windows", "A window is skipped, never guessed, when the stream is offline, when the camera has been turned to a view that could not be calibrated automatically, when the window ended while a new view was still being calibrated, or when analysis fails. Windows with fewer than three measured vehicles, or a median more than 25 mph from the limit, are flagged: their vehicles are counted, but their speeds stay out of the medians, the trend and the heatmap. The table lists every window with its flags."],
  ] as [string, string][],
  footer: "Data: Caltrans CWWP2 · Analysis: Lens · GitHub Actions · GitHub Pages",
  weekly: "Weekly report ↗",
};

const zh: typeof en = {
  tagline: "来自加州交通局（Caltrans）高速公路实时摄像头的每小时车速与车流量，在浏览器里测量。",
  by: "作者 Yang Li",
  home: "摄像头",
  methods: "方法与局限",
  loading: "加载中…",
  noData: "还没有数据，第一次每小时采集尚未发布。",
  noDataCam: "这个摄像头在这段时间没有测量数据。",
  loadError: "数据加载失败，请刷新页面重试。",
  updated: (t: string) => `更新于 ${t}`,
  posted: (n: number) => `限速 ${n} mph`,
  last: "最近一次",
  ok: "已测量",
  skipped: { stream: "视频流离线", moved: "摄像头已转动", calibrating: "正在标定新视角", error: "分析失败" },
  okLabel: "已测量",
  median7: "7 天车速中位数",
  speeding7: (n: number) => `7 天内超过 ${n} mph`,
  vph: "每小时车辆（估计）",
  vphLast: "每小时车辆，最近一次（估计）",
  raw: (n: number, s: number) => `${Math.round(s / 60)} 分钟内 ${n} 辆`,
  flagsCol: "标记",
  detectorCol: "检测方式",
  detectorNames: { nn: "神经网络", classic: "背景建模" },
  calibrationCol: "标定",
  calibrationNames: { registry: "手工", auto: "自动" },
  autoShare: (n: number, ok: number) => `7 天里 ${ok} 个成功测量的时段中，有 ${n} 个用了自动标定（摄像头当时在别的视角）。`,
  flagNames: { "no-vehicles": "未测出车速", "few-vehicles": "测出不足 3 辆", implausible: "中位数不合理" },
  seen: "看到",
  avail7: "7 天成功测量的时段",
  watchLive: "在 Lens 中实时观看",
  details: "趋势",
  back: "全部摄像头",
  range: "时间范围",
  days: (n: number) => `最近 ${n} 天`,
  trendTitle: "每小时车速",
  trendSub: "线为已测车辆车速的中位数；色带为第 10 到第 90 百分位。空心圆圈：用自动标定测量的小时。",
  limit: "限速",
  heatTitle: "按星期与小时的典型车速",
  heatSub: "每小时车速中位数再取中位数，太平洋时间。空格表示没有测量。",
  weekdays: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
  availTitle: "可用性",
  availSub: "每个小时时段：成功测量，或跳过及原因。",
  table: "以表格显示",
  hour: "时间（太平洋）",
  status: "状态",
  p10: "p10",
  p50: "中位数",
  p90: "p90",
  vehicles: "已测车辆",
  speeding: "超速",
  mph: "mph",
  windows: (n: number) => `${n} 个时段`,
  pt: "太平洋时间",
  methodsBody: [
    ["这是什么", "GitHub Actions 每小时（定时任务有空才跑，所以有些小时会跳过）录制每个已标定的 Caltrans 摄像头几分钟画面，用 Lens 在无头浏览器里分析，只发布汇总数字：车速百分位、计数和状态，其余一概不保存。"],
    ["数据来源", "加州交通局（Caltrans）CWWP2 公开的实时监控视频流。本项目与 Caltrans 无关，也未获其认可；视频流按原样使用，随时可能离线。"],
    ["隐私", "不保存任何视频、画面或车辆图像，实时视频中从不识别车牌。每个摄像头的每个已标定视角各有一张很小的灰度参考缩略图（160 像素宽），仅用于判断摄像头当前是哪个视角。"],
    ["车速怎么测", "每个摄像头都根据车道线手工标定（加州标准：每 48 英尺一段 12 英尺长的虚线）。Lens 跟踪车辆通过一段已知长度的区域，根据用时拟合车速。在已知真值的 Lens 模拟器里，车速误差约 1–2%。"],
    ["局限", "真实视频没有真值，实际准确度无法验证。低分辨率或距离远的摄像头误差更大。改用神经网络之前，夜间几乎测不出车速。车流量只计入在已标定车道内被完整跟踪的车辆，比整条路的实际车流少；每小时车辆数是由几分钟数据推算的估计值。排队和拥堵会大幅拉低中位数。"],
    ["检测方式", "2026 年 12 月之前，Lens 用背景建模找车，停着的车看不到，夜里还会把车灯照亮的路面当成车。之后改用神经网络（YOLOX-Tiny），在采集服务器的 CPU 上用 WebAssembly 运行。每个时段都记录了用哪种方式测量（“检测方式”一栏），两段数据可以分开看；这次切换后，夜间车速第一次能测出来。"],
    ["自动标定", "这些是云台变焦摄像头，调度员经常把它转到别的视角，一放就是几个小时。这时 Lens 会自己标定新视角：用半分钟到两分钟的车流求出道路的消失点，从空路面找出车道线和 48 英尺的虚线间距，只有通过自检（车道宽度、车道线平行、车辆宽度、轨迹方向）才采用。每个新视角只学一次，以一张小的灰度缩略图和四个点保存下来，供之后的时段使用。在 Lens 的测试录像上，它和手工标定相差不到 3%。这样测得的时段计入图表和中位数，在表格里标为“自动”，每个摄像头卡片上会写明它们的占比。"],
    ["跳过的时段", "视频流离线、摄像头转到了无法自动标定的视角、新视角还没标定完时段就结束了、或分析失败时，该时段直接跳过，绝不估算。测出的车辆不足 3 辆，或中位数与限速相差超过 25 mph 的时段会被标记：车辆照常计数，但车速不计入中位数、趋势图和热力图。表格里列出每个时段及其标记。"],
  ],
  footer: "数据：Caltrans CWWP2 · 分析：Lens · GitHub Actions · GitHub Pages",
  weekly: "每周报告 ↗",
};

export const STRINGS = { en, zh };
export type Strings = typeof en;

// One language across the owner's sites on markyangl.github.io (personal site, Lens, Traffic Watch,
// Traffic Ask, Traffic Insights): they share this origin's storage, so a choice made on any of them
// holds on all. The old key of this dashboard is still read once, as a fallback.
const KEY = "lang", OLD_KEY = "traffic-watch-lang";
export function detectLang(): Lang {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "zh") return q;
  try {
    for (const k of [KEY, OLD_KEY]) {
      const s = localStorage.getItem(k);
      if (s === "en" || s === "zh") return s;
    }
  } catch {}
  return (navigator.languages?.[0] ?? navigator.language ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}
export function saveLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {}
}
