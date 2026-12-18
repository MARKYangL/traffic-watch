// Charts, drawn as plain SVG. One series per chart, so no legends: titles say what is plotted.
// Hover and keyboard focus give the same readout; every value is also in the table view.
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { localParts, TZ, type Hour } from "./data";
import type { Strings } from "./i18n";

const W = 720;
const PAD = { l: 40, r: 64, t: 12, b: 26 };

const fmtHour = (h: Hour) => h.localHour.slice(5).replace("-", "/");

/** Speed by hour: p50 line over a p10–p90 band, posted limit as a reference rule, crosshair readout. */
export function TrendChart({ hours, postedMph, t, lang, span }: { hours: Hour[]; postedMph: number; t: Strings; lang: string; span: [number, number] }) {
  const [hover, setHover] = useState<number | null>(null);
  const H = 240;
  const pts = hours.filter((h) => h.p50 !== null);
  const lo = Math.min(postedMph - 15, ...pts.map((h) => h.p10!)), hi = Math.max(postedMph + 15, ...pts.map((h) => h.p90!));
  const y0 = Math.floor(lo / 10) * 10, y1 = Math.ceil(hi / 10) * 10;
  const x = (tm: number) => PAD.l + ((tm - span[0]) / (span[1] - span[0])) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  // break the line and band wherever an hour has no measurement
  const runs: Hour[][] = [];
  let run: Hour[] = [];
  hours.forEach((h, i) => {
    const gap = i > 0 && h.t - hours[i - 1]!.t > 1.5 * 3600e3;
    if (h.p50 === null || gap) { if (run.length) runs.push(run); run = []; }
    if (h.p50 !== null) run.push(h);
  });
  if (run.length) runs.push(run);
  const line = (r: Hour[]) => r.map((h, i) => `${i ? "L" : "M"}${x(h.t).toFixed(1)},${y(h.p50!).toFixed(1)}`).join("");
  const band = (r: Hour[]) => r.map((h, i) => `${i ? "L" : "M"}${x(h.t).toFixed(1)},${y(h.p90!).toFixed(1)}`).join("") +
    [...r].reverse().map((h) => `L${x(h.t).toFixed(1)},${y(h.p10!).toFixed(1)}`).join("") + "Z";
  const yTicks = [];
  for (let v = y0; v <= y1; v += y1 - y0 > 40 ? 20 : 10) yTicks.push(v);
  // ticks at local midnights (weekly over a month)
  const midnights: number[] = [];
  for (let tm = Math.ceil(span[0] / 3600e3) * 3600e3; tm <= span[1]; tm += 3600e3) if (localParts(tm, TZ).hour === 0) midnights.push(tm);
  const days = midnights.length > 10 ? midnights.filter((_, i) => i % 7 === 0) : midnights;
  const dayLabel = (tm: number) => new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { timeZone: TZ, month: "short", day: "numeric" }).format(tm);

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
    let best = -1, bd = Infinity;
    pts.forEach((h, i) => { const d = Math.abs(x(h.t) - px); if (d < bd) { bd = d; best = i; } });
    setHover(best >= 0 && bd < 40 ? best : null);
  };
  const key = (e: KeyboardEvent) => {
    if (!pts.length) return;
    if (e.key === "ArrowRight") setHover((h) => Math.min(pts.length - 1, (h ?? -1) + 1));
    else if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? pts.length) - 1));
    else return;
    e.preventDefault();
  };
  const hv = hover !== null ? pts[hover] : undefined;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.trendTitle} tabIndex={0}
        onPointerMove={pick} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}>
        {yTicks.map((v) => (
          <g key={v}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="tick" x={PAD.l - 6} y={y(v) + 4} textAnchor="end">{v}</text>
          </g>
        ))}
        {days.map((d) => <text key={d} className="tick" x={x(d)} y={H - 6} textAnchor="middle">{dayLabel(d)}</text>)}
        <line className="ref" x1={PAD.l} x2={W - PAD.r} y1={y(postedMph)} y2={y(postedMph)} />
        <text className="tick" x={W - PAD.r + 6} y={y(postedMph) + 4}>{t.limit} {postedMph}</text>
        {runs.map((r, i) => <path key={"b" + i} className="band" d={band(r)} />)}
        {runs.map((r, i) => r.length > 1
          ? <path key={"l" + i} className="series" d={line(r)} />
          : <circle key={"l" + i} className="dot" cx={x(r[0]!.t)} cy={y(r[0]!.p50!)} r={4} />)}
        {/* hours measured with an automatic calibration: an open ring on the line */}
        {hours.filter((h) => h.calibration === "auto" && h.p50 !== null).map((h) => <circle key={"a" + h.t} className="auto-mark" cx={x(h.t)} cy={y(h.p50!)} r={3.5} />)}
        {hv && (
          <g>
            <line className="cross" x1={x(hv.t)} x2={x(hv.t)} y1={PAD.t} y2={H - PAD.b} />
            <circle className="dot" cx={x(hv.t)} cy={y(hv.p50!)} r={5} />
          </g>
        )}
        <text className="axis-title" x={PAD.l} y={PAD.t - 2}>{t.mph}</text>
      </svg>
      {hv && (
        <div className="tip" style={{ left: `${(x(hv.t) / W) * 100}%` }}>
          <div className="tip-head">{fmtHour(hv)} {t.pt}</div>
          <div><b>{hv.p50}</b> {t.mph} <span className="muted">{t.p50}</span></div>
          <div><b>{hv.p10}–{hv.p90}</b> <span className="muted">p10–p90</span></div>
          <div><b>{hv.vehicles}</b> <span className="muted">{t.vehicles}</span></div>
          {hv.calibration === "auto" && <div className="muted">{t.calibrationNames.auto} · {t.calibrationCol}</div>}
          {hv.vehiclesPerHour !== null && <div><b>{hv.vehiclesPerHour}</b> <span className="muted">{t.vph} · {t.raw(hv.tracks, hv.seconds)}</span></div>}
        </div>
      )}
    </div>
  );
}

/** Sequential single-hue blue scale for speed: slow recedes into the surface, fast stands out.
 *  On a light surface that means light → dark; on a dark one, dark → light. */
const RAMP_LIGHT = ["#DCEBFD", "#B3D4FB", "#7FB5F6", "#4A93EE", "#1F6FD6", "#0F4FA8"];
const RAMP_DARK = ["#0f4a96", "#1b64be", "#257de0", "#519ced", "#84b9f3", "#b6d5f8"];
const dark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
const ramp = () => (dark() ? RAMP_DARK : RAMP_LIGHT);
function rampColor(f: number) {
  const r = ramp();
  const i = Math.max(0, Math.min(r.length - 1, Math.round(f * (r.length - 1))));
  return r[i]!;
}

/** Weekday x hour heatmap of median speed. */
export function Heatmap({ m, t }: { m: number[][]; t: Strings }) {
  const [hover, setHover] = useState<[number, number] | null>(null);
  const vals = m.flat().filter((v) => !Number.isNaN(v));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const L = 44, T = 4, cw = (W - L - 8) / 24, ch = 22, H = T + 7 * ch + 22;
  const f = (v: number) => (hi > lo ? (v - lo) / (hi - lo) : 1);
  const hv = hover ? m[hover[0]]![hover[1]]! : NaN;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.heatTitle} onPointerLeave={() => setHover(null)}>
        {m.map((row, d) => (
          <g key={d}>
            <text className="tick" x={L - 6} y={T + d * ch + ch / 2 + 4} textAnchor="end">{t.weekdays[d]}</text>
            {row.map((v, h) => Number.isNaN(v)
              ? <rect key={h} className="cell-empty" x={L + h * cw + 1} y={T + d * ch + 1} width={cw - 2} height={ch - 2} rx={3} />
              : <rect key={h} className={hover && hover[0] === d && hover[1] === h ? "cell on" : "cell"} x={L + h * cw + 1} y={T + d * ch + 1} width={cw - 2} height={ch - 2} rx={3}
                  fill={rampColor(f(v))} onPointerEnter={() => setHover([d, h])}>
                  <title>{`${t.weekdays[d]} ${String(h).padStart(2, "0")}:00 · ${v} ${t.mph}`}</title>
                </rect>)}
          </g>
        ))}
        {[0, 6, 12, 18, 23].map((h) => <text key={h} className="tick" x={L + h * cw + cw / 2} y={H - 6} textAnchor="middle">{String(h).padStart(2, "0")}</text>)}
      </svg>
      <div className="heat-legend">
        <span>{vals.length ? Math.round(lo) : "–"} {t.mph}</span>
        <span className="ramp" style={{ background: `linear-gradient(90deg, ${ramp().join(",")})` }} />
        <span>{vals.length ? Math.round(hi) : "–"} {t.mph}</span>
        {hover && !Number.isNaN(hv) && <span className="heat-read"><b>{hv}</b> {t.mph} · {t.weekdays[hover[0]]} {String(hover[1]).padStart(2, "0")}:00</span>}
      </div>
    </div>
  );
}

export type Avail = { ok: number; moved: number; calibrating: number; error: number; stream: number };
// order chosen so neighbours stay distinguishable (validated: no adjacent pair below the floors)
// the labels on them are near-black in both themes: white fails AA on every one of these fills
const AVAIL: { k: keyof Avail; color: string }[] = [
  { k: "ok", color: "#34C759" },
  { k: "moved", color: "#FFCC00" },
  { k: "calibrating", color: "#0A84FF" },
  { k: "error", color: "#FF3B30" },
  { k: "stream", color: "#FF9500" },
];

/** Tall segmented bar: share of windows measured and skipped by reason, with a legend. */
export function AvailabilityBar({ a, t }: { a: Avail; t: Strings }) {
  const total = a.ok + a.moved + a.calibrating + a.error + a.stream;
  const label = (k: keyof Avail) => (k === "ok" ? t.okLabel : t.skipped[k]!);
  if (!total) return <p className="muted">{t.noDataCam}</p>;
  const parts = AVAIL.filter((p) => a[p.k] > 0);
  return (
    <div>
      <div className="seg" role="img" aria-label={parts.map((p) => `${label(p.k)} ${a[p.k]} (${Math.round((a[p.k] / total) * 100)}%)`).join(", ")}>
        {parts.map((p) => {
          const share = a[p.k] / total;
          return (
            <div key={p.k} className="seg-part" style={{ flexGrow: a[p.k], background: p.color }}
              title={`${label(p.k)}: ${a[p.k]} (${Math.round(share * 100)}%)`}>
              {share >= 0.12 ? `${Math.round(share * 100)}%` : ""}
            </div>
          );
        })}
      </div>
      <ul className="legend">
        {parts.map((p) => (
          <li key={p.k}><i style={{ background: p.color }} />{label(p.k)} <span className="muted">{t.windows(a[p.k])}</span></li>
        ))}
      </ul>
    </div>
  );
}
