import { useEffect, useState } from "react";
import { AvailabilityBar, Heatmap, TrendChart, type Avail } from "./charts";
import { groupHourly, heatmap, LENS, loadRecords, type CameraInfo, type Rec, type Summary } from "./data";
import type { Lang, Strings } from "./i18n";

const RANGES = [7, 30] as const;

export default function CameraDetail({ id, info, summary, base, t, lang, fmtTime }: {
  id: string; info?: CameraInfo; summary: Summary; base: string; t: Strings; lang: Lang; fmtTime: (iso: string) => string;
}) {
  const [days, setDays] = useState<(typeof RANGES)[number]>(7);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [error, setError] = useState(false);
  const now = Date.parse(summary.updated);
  const span: [number, number] = [now - days * 86400e3, now];

  useEffect(() => {
    let live = true;
    setError(false);
    loadRecords(base, summary.days, id, { from: new Date(span[0]), to: new Date(span[1]) })
      .then((r) => { if (live) setRecs(r.filter((x) => Date.parse(x.t) >= span[0])); }, () => { if (live) setError(true); });
    return () => { live = false; };
  }, [days, id, summary]); // eslint-disable-line react-hooks/exhaustive-deps

  const latest = summary.cams[id]!.latest;
  const posted = latest?.postedMph ?? info?.postedMph ?? 65;
  const hours = recs ? groupHourly(recs) : [];
  const avail: Avail = { ok: 0, moved: 0, calibrating: 0, error: 0, stream: 0 };
  for (const r of recs ?? []) avail[r.status === "ok" ? "ok" : (r.reason ?? "error")]++;
  const measured = hours.some((h) => h.p50 !== null);

  return (
    <section className="detail">
      <p><a href="#/" className="muted small">← {t.back}</a></p>
      <h1>{info?.name ?? id}</h1>
      <p className="muted small">{[info?.route, info?.direction, info?.place].filter(Boolean).join(" · ")} · {t.posted(posted)} · <a href={`${LENS}/traffic.html?src=live&cam=${encodeURIComponent(id)}`} target="_blank" rel="noopener">{t.watchLive} ↗</a></p>

      <div className="filters" role="group" aria-label={t.range}>
        {RANGES.map((n) => <button key={n} className={n === days ? "on" : ""} aria-pressed={n === days} onClick={() => setDays(n)}>{t.days(n)}</button>)}
      </div>

      {error && <p className="notice error" role="alert">{t.loadError}</p>}
      <div className={recs === null ? "loading" : ""}>
        <section className="card panel">
          <h2>{t.trendTitle}</h2>
          <p className="muted small">{t.trendSub}</p>
          {measured ? <TrendChart hours={hours} postedMph={posted} t={t} lang={lang} span={span} /> : <p className="empty muted">{recs === null ? t.loading : t.noDataCam}</p>}
        </section>
        <section className="card panel">
          <h2>{t.heatTitle}</h2>
          <p className="muted small">{t.heatSub}</p>
          {measured ? <Heatmap m={heatmap(recs ?? [])} t={t} /> : <p className="empty muted">{recs === null ? t.loading : t.noDataCam}</p>}
        </section>
        <section className="card panel">
          <h2>{t.availTitle}</h2>
          <p className="muted small">{t.availSub}</p>
          {recs !== null && <AvailabilityBar a={avail} t={t} />}
        </section>
        {hours.length > 0 && (
          <details className="card panel table-view">
            <summary>{t.table}</summary>
            <div className="scroll">
              <table>
                <thead><tr><th>{t.hour}</th><th>{t.status}</th><th>{t.p10}</th><th>{t.p50}</th><th>{t.p90}</th><th>{t.vehicles}</th><th>{t.speeding}</th><th>{t.seen}</th><th>{t.vph}</th><th>{t.flagsCol}</th><th>{t.detectorCol}</th><th>{t.calibrationCol}</th></tr></thead>
                <tbody>
                  {[...hours].reverse().map((h) => (
                    <tr key={h.localHour}>
                      <td>{h.localHour}</td>
                      <td>{h.status === "ok" ? t.ok : t.skipped[h.status]}</td>
                      <td>{h.p10 ?? "–"}</td><td>{h.p50 ?? "–"}</td><td>{h.p90 ?? "–"}</td>
                      <td>{h.status === "ok" ? h.vehicles : "–"}</td>
                      <td>{h.speedingShare !== null ? `${Math.round(h.speedingShare * 100)}%` : "–"}</td>
                      <td>{h.status === "ok" ? t.raw(h.tracks, h.seconds) : "–"}</td>
                      <td>{h.vehiclesPerHour ?? "–"}</td>
                      <td>{h.flags.map((f) => t.flagNames[f] ?? f).join(", ")}</td>
                      <td>{h.detector ? t.detectorNames[h.detector] : "–"}</td>
                      <td>{h.calibration ? t.calibrationNames[h.calibration] : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
      <p className="muted small updated">{t.updated(fmtTime(summary.updated))}</p>
    </section>
  );
}
