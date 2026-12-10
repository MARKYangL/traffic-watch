import { LENS, type CameraInfo, type Summary } from "./data";
import type { Strings } from "./i18n";

type Cam = Summary["cams"][string];

export default function CameraCard({ id, info, c, t, fmtTime }: { id: string; info?: CameraInfo; c: Cam; t: Strings; fmtTime: (iso: string) => string }) {
  const latest = c.latest, a = c.last7;
  const posted = latest?.postedMph ?? info?.postedMph;
  const threshold = latest?.thresholdMph ?? (posted ? posted + 10 : null);
  const vph = latest && latest.status === "ok" && latest.seconds ? Math.round((latest.tracks * 3600) / latest.seconds) : null;
  const status = !latest ? "–" : latest.status === "ok" ? t.ok : t.skipped[latest.reason ?? "error"];
  return (
    <article className="card cam">
      <header>
        <h2>{info?.name ?? id}</h2>
        <p className="muted small">{[info?.route, info?.direction, info?.place].filter(Boolean).join(" · ")}{posted ? ` · ${t.posted(posted)}` : ""}</p>
      </header>
      <p className="small last">
        <span className={`pill ${latest?.status === "ok" ? "good" : "warn"}`}><i aria-hidden="true">{latest?.status === "ok" ? "●" : "▲"}</i>{status}</span>
        {latest && <span className="muted"> {t.last}: {fmtTime(latest.t)}</span>}
      </p>
      <dl className="tiles">
        <div><dt>{t.median7}</dt><dd>{a.p50Median ?? "–"}<small> {a.p50Median !== null ? t.mph : ""}</small></dd></div>
        <div><dt>{threshold ? t.speeding7(threshold) : "–"}</dt><dd>{a.speedingShare !== null ? `${Math.round(a.speedingShare * 100)}%` : "–"}</dd></div>
        <div><dt>{t.vphLast}</dt><dd>{vph ?? "–"}{vph !== null && latest && <small> · {t.raw(latest.tracks, latest.seconds)}</small>}</dd></div>
        <div><dt>{t.avail7}</dt><dd>{a.samples ? `${a.ok}/${a.samples}` : "–"}</dd></div>
      </dl>
      {a.auto > 0 && <p className="muted small">{t.autoShare(a.auto, a.ok)}</p>}
      <p className="actions">
        <a className="btn" href={`#/cam/${encodeURIComponent(id)}`}>{t.details}</a>
        <a className="btn ghost" href={`${LENS}/traffic.html?src=live&cam=${encodeURIComponent(id)}`} target="_blank" rel="noopener">{t.watchLive} ↗</a>
      </p>
    </article>
  );
}
