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
  skipped: { stream: "stream offline", moved: "camera moved", error: "analysis failed" } as Record<string, string>,
  okLabel: "Measured",
  median7: "Median speed, 7 days",
  speeding7: (n: number) => `Over ${n} mph, 7 days`,
  vph: "Vehicles per hour (est.)",
  avail7: "Windows measured, 7 days",
  watchLive: "Watch live in Lens",
  details: "Trends",
  back: "All cameras",
  range: "Period",
  days: (n: number) => `Last ${n} days`,
  trendTitle: "Speed by hour",
  trendSub: "Median of measured vehicles (line); band from the 10th to the 90th percentile.",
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
    ["What this is", "Every hour a GitHub Actions job records a few minutes of each calibrated Caltrans camera, analyses the recording with Lens in a headless browser, and publishes only the aggregate numbers: speed percentiles, counts and status. Nothing else is stored."],
    ["Source", "Live CCTV streams from the California Department of Transportation (Caltrans) CWWP2 feeds. Caltrans does not endorse this project; streams are used as published and may be offline at any time."],
    ["Privacy", "No video, frames or images of vehicles are kept, and number plates are never read on live feeds. Each camera has one small grayscale reference thumbnail, used only to tell whether the camera has been turned."],
    ["How speed is measured", "Each camera is calibrated by hand from the lane markings (California: 12 ft dashes every 48 ft). Lens tracks vehicles through a measured zone and fits their speed from the time taken. In the Lens simulator, where the truth is known, speed error is about 1–2%."],
    ["Limits", "There is no ground truth on real feeds, so real-world accuracy is unverified. Low-resolution and distant cameras are less accurate. At night headlights are tracked but few speeds are measured. Vehicles per hour is an estimate scaled from a few minutes. Queues and congestion lower medians sharply."],
    ["Skipped windows", "A window is skipped, never guessed, when the stream is offline, when the camera has been panned, tilted or zoomed away from its calibrated view, or when analysis fails. Records with no measured vehicles or a median more than 25 mph from the limit are flagged."],
  ] as [string, string][],
  footer: "Data: Caltrans CWWP2 · Analysis: Lens · GitHub Actions · GitHub Pages",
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
  skipped: { stream: "视频流离线", moved: "摄像头已转动", error: "分析失败" },
  okLabel: "已测量",
  median7: "7 天车速中位数",
  speeding7: (n: number) => `7 天内超过 ${n} mph`,
  vph: "每小时车辆（估计）",
  avail7: "7 天成功测量的时段",
  watchLive: "在 Lens 中实时观看",
  details: "趋势",
  back: "全部摄像头",
  range: "时间范围",
  days: (n: number) => `最近 ${n} 天`,
  trendTitle: "每小时车速",
  trendSub: "线为已测车辆车速的中位数；色带为第 10 到第 90 百分位。",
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
    ["这是什么", "GitHub Actions 每小时录制每个已标定的 Caltrans 摄像头几分钟画面，用 Lens 在无头浏览器里分析，只发布汇总数字：车速百分位、计数和状态，其余一概不保存。"],
    ["数据来源", "加州交通局（Caltrans）CWWP2 公开的实时监控视频流。本项目与 Caltrans 无关，也未获其认可；视频流按原样使用，随时可能离线。"],
    ["隐私", "不保存任何视频、画面或车辆图像，实时视频中从不识别车牌。每个摄像头只有一张很小的灰度参考缩略图，仅用于判断摄像头是否被转动。"],
    ["车速怎么测", "每个摄像头都根据车道线手工标定（加州标准：每 48 英尺一段 12 英尺长的虚线）。Lens 跟踪车辆通过一段已知长度的区域，根据用时拟合车速。在已知真值的 Lens 模拟器里，车速误差约 1–2%。"],
    ["局限", "真实视频没有真值，实际准确度无法验证。低分辨率或距离远的摄像头误差更大。夜间能跟踪车灯，但能测出的车速很少。每小时车辆数是由几分钟数据推算的估计值。排队和拥堵会大幅拉低中位数。"],
    ["跳过的时段", "视频流离线、摄像头被转动或缩放离开标定视角、或分析失败时，该时段直接跳过，绝不估算。没有测到车辆，或中位数与限速相差超过 25 mph 的记录会被标记。"],
  ],
  footer: "数据：Caltrans CWWP2 · 分析：Lens · GitHub Actions · GitHub Pages",
};

export const STRINGS = { en, zh };
export type Strings = typeof en;

const KEY = "traffic-watch-lang";
export function detectLang(): Lang {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "zh") return q;
  try {
    const s = localStorage.getItem(KEY);
    if (s === "en" || s === "zh") return s;
  } catch {}
  return (navigator.languages?.[0] ?? navigator.language ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}
export function saveLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {}
}
