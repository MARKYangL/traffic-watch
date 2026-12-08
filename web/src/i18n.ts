export type Lang = "en" | "zh";

const en = {
  tagline: "A serverless URL shortener with click analytics.",
  by: "by Yang Li",
  demo: "Demo mode: no backend is connected, so links are stored in this browser and stats are simulated.",
  placeholder: "Paste a long URL…",
  shorten: "Shorten",
  shortening: "Shortening…",
  alias: "Custom alias (optional)",
  expiry: "Expires",
  never: "Never",
  days: (n: number) => (n === 1 ? "1 day" : n === 365 ? "1 year" : `${n} days`),
  copy: "Copy",
  copied: "Copied",
  created: "Your short link is ready. Its manage token is saved in this browser, which is how you can see its stats later.",
  yourLinks: "Your links",
  none: "Links you create appear here.",
  clicks: "clicks",
  expires: "expires",
  expired: "expired",
  stats: "Stats",
  hide: "Hide",
  remove: "Delete",
  confirmRemove: "Delete this link? The short URL stops working immediately.",
  last30: "Clicks, last 30 days",
  referrers: "Top referrers",
  devices: "Devices",
  noClicks: "No clicks yet.",
  loading: "Loading…",
  gone: "This link no longer exists.",
  errTaken: "That alias is already taken.",
  errLimit: "Daily limit reached. Please try again tomorrow.",
  errBusy: "Too many requests right now. Please try again in a moment.",
  errNetwork: "Could not reach the server.",
  howTitle: "How it works",
  how: [
    ["Fast redirects", "A visit costs one DynamoDB read and one SQS message. Analytics never slow the redirect, and if the queue is down the visitor is still redirected."],
    ["Async analytics", "A consumer Lambda drains the queue in batches of up to 100 clicks, aggregates them in memory and writes a few atomic counters, so bursts don't multiply database writes."],
    ["Single-table DynamoDB", "A link and all its counters share one partition: stats are a single Query. TTL removes expired links and rate-limit counters automatically."],
    ["Least privilege", "Each Lambda has its own IAM role. The redirect function can read one table and send to one queue, nothing else."],
    ["Infrastructure as code", "Everything is Terraform. GitHub Actions deploys through OIDC, so there are no stored AWS keys, and only the main branch can deploy."],
    ["Observability", "CloudWatch dashboard, alarms on errors, p99 latency, queue backlog and dead letters, plus a monthly cost budget, all delivered by email."],
  ] as [string, string][],
  footer: "AWS Lambda · API Gateway · DynamoDB · SQS · Terraform · React",
};

const zh: typeof en = {
  tagline: "带点击统计的无服务器短链接服务。",
  by: "作者 Yang Li",
  demo: "演示模式：没有连接后端，链接保存在这个浏览器里，统计数据是模拟的。",
  placeholder: "粘贴一个长链接…",
  shorten: "生成短链",
  shortening: "生成中…",
  alias: "自定义短码（可选）",
  expiry: "有效期",
  never: "永久",
  days: (n: number) => (n === 365 ? "1 年" : `${n} 天`),
  copy: "复制",
  copied: "已复制",
  created: "短链接已生成。它的管理令牌保存在这个浏览器里，之后查看统计就靠它。",
  yourLinks: "我的链接",
  none: "你生成的链接会显示在这里。",
  clicks: "次点击",
  expires: "到期",
  expired: "已过期",
  stats: "统计",
  hide: "收起",
  remove: "删除",
  confirmRemove: "确定删除这个链接吗？短链接会立即失效。",
  last30: "最近 30 天点击",
  referrers: "主要来源",
  devices: "设备",
  noClicks: "还没有点击。",
  loading: "加载中…",
  gone: "这个链接已不存在。",
  errTaken: "这个短码已经被占用了。",
  errLimit: "今天创建的链接已达上限，请明天再试。",
  errBusy: "当前请求太多，请稍后再试。",
  errNetwork: "无法连接服务器。",
  howTitle: "实现原理",
  how: [
    ["快速跳转", "每次访问只需一次 DynamoDB 读取和一条 SQS 消息。统计不会拖慢跳转；就算队列出故障，访客也照样能跳转。"],
    ["异步统计", "消费者 Lambda 每批最多处理 100 次点击，先在内存里聚合，再写入少量原子计数器，流量突增时数据库写入不会成倍增加。"],
    ["DynamoDB 单表设计", "一个链接和它的所有计数器在同一个分区，查统计只需一次 Query。过期链接和限流计数器由 TTL 自动清理。"],
    ["最小权限", "每个 Lambda 有独立的 IAM 角色。跳转函数只能读一张表、往一个队列发消息，别的都做不了。"],
    ["基础设施即代码", "全部资源由 Terraform 管理。GitHub Actions 通过 OIDC 部署，不保存任何 AWS 密钥，而且只有 main 分支能部署。"],
    ["可观测性", "CloudWatch 仪表盘；错误、p99 延迟、队列积压和死信都有告警；另有月度费用预算，全部通过邮件通知。"],
  ],
  footer: "AWS Lambda · API Gateway · DynamoDB · SQS · Terraform · React",
};

export const STRINGS = { en, zh };
export type Strings = typeof en;

export function detectLang(): Lang {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "en" || q === "zh") return q;
  try {
    const s = localStorage.getItem("hop-lang");
    if (s === "en" || s === "zh") return s;
  } catch {}
  return (navigator.languages?.[0] ?? navigator.language ?? "").toLowerCase().startsWith("zh") ? "zh" : "en";
}
