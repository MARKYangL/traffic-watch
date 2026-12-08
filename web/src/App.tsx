import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Stats } from "./api";
import { loadLinks, saveLinks, addLink, fromCreated, type SavedLink } from "./store";
import { STRINGS, detectLang, type Lang, type Strings } from "./i18n";

const EXPIRY = [0, 1, 7, 30, 365];

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const t = STRINGS[lang];
  const [links, setLinks] = useState<SavedLink[]>(loadLinks);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = lang === "zh" ? "hop · 无服务器短链接服务" : "hop · serverless URL shortener";
  }, [lang]);
  useEffect(() => saveLinks(links), [links]);

  const toggleLang = () => {
    const next = lang === "en" ? "zh" : "en";
    setLang(next);
    try { localStorage.setItem("hop-lang", next); } catch {}
  };

  return (
    <>
      <header className="top">
        <a className="brand" href="./"><Logo />hop</a>
        <p className="tagline">{t.tagline}</p>
        <nav className="top-right">
          <a className="by" href="https://markyangl.github.io/personal-site/">{t.by}</a>
          <a className="gh" href="https://github.com/MARKYangL/hop" target="_blank" rel="noopener" aria-label="GitHub"><GitHub /></a>
          <button className="lang" onClick={toggleLang} aria-label="EN / 中 — switch language">
            <span className={lang === "en" ? "on" : ""}>EN</span><i>/</i><span className={lang === "zh" ? "on" : ""}>中</span>
          </button>
        </nav>
      </header>

      <main className="wrap">
        {api.mode === "demo" && <p className="banner">{t.demo}</p>}
        <Shorten t={t} onCreated={(l) => setLinks((ls) => addLink(ls, l))} />
        <section className="links">
          <h2>{t.yourLinks}</h2>
          {links.length === 0 && <p className="muted">{t.none}</p>}
          <ul>
            {links.map((l) => (
              <LinkRow key={l.shortUrl} link={l} t={t} lang={lang} onRemoved={() => setLinks((ls) => ls.filter((x) => x.shortUrl !== l.shortUrl))} />
            ))}
          </ul>
        </section>
        <How t={t} />
      </main>

      <footer className="foot"><span>© 2026 Yang Li</span><span>{t.footer}</span></footer>
    </>
  );
}

/* ---------------------------------------------------------------- create */

function Shorten({ t, onCreated }: { t: Strings; onCreated: (l: SavedLink) => void }) {
  const [url, setUrl] = useState("");
  const [alias, setAlias] = useState("");
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SavedLink | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const target = /^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
      const created = fromCreated(await api.create({ url: target, alias: alias.trim() || undefined, expiresInDays: days }));
      onCreated(created);
      setResult(created);
      setUrl("");
      setAlias("");
    } catch (err) {
      setError(errorText(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card shorten">
      <form onSubmit={submit}>
        <div className="row-main">
          <input className="big" type="text" inputMode="url" autoComplete="off" spellCheck={false}
            placeholder={t.placeholder} value={url} onChange={(e) => setUrl(e.target.value)} required aria-label={t.placeholder} />
          <button className="primary" disabled={busy || !url.trim()}>{busy ? t.shortening : t.shorten}</button>
        </div>
        <div className="row-opts">
          <label>
            <span>{t.alias}</span>
            <input type="text" value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="my-talk" maxLength={32} spellCheck={false} />
          </label>
          <label>
            <span>{t.expiry}</span>
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPIRY.map((d) => <option key={d} value={d}>{d ? t.days(d) : t.never}</option>)}
            </select>
          </label>
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <div className="result">
          <div className="short-line">
            <a href={result.shortUrl} target="_blank" rel="noopener">{result.shortUrl.replace(/^https?:\/\//, "")}</a>
            <Copy text={result.shortUrl} t={t} />
          </div>
          <p className="muted small">{t.created}</p>
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- list + stats */

function LinkRow({ link, t, lang, onRemoved }: { link: SavedLink; t: Strings; lang: Lang; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "gone" | "error">("idle");
  const [msg, setMsg] = useState("");
  const expired = link.expiresAt != null && Date.parse(link.expiresAt) <= Date.now();
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", { month: "short", day: "numeric", year: "numeric" });

  async function load() {
    setState("loading");
    try {
      setStats(await api.stats(link.code, link.token));
      setState("idle");
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setState("gone");
      else { setState("error"); setMsg(String((err as Error).message)); }
    }
  }
  useEffect(() => { load(); }, []); // clicks count in the row

  async function remove() {
    if (!confirm(t.confirmRemove)) return;
    try {
      await api.remove(link.code, link.token);
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 404)) { setMsg((err as Error).message); setState("error"); return; }
    }
    onRemoved();
  }

  return (
    <li className={"card link" + (open ? " open" : "")}>
      <div className="link-head">
        <div className="link-main">
          <div className="short-line">
            <a href={link.shortUrl} target="_blank" rel="noopener">{link.shortUrl.replace(/^https?:\/\//, "")}</a>
            <Copy text={link.shortUrl} t={t} />
          </div>
          <p className="dest" title={link.url}>{link.url}</p>
          <p className="meta">
            {fmt(link.createdAt)}
            {link.expiresAt && <> · <span className={expired ? "warn" : ""}>{expired ? t.expired : `${t.expires} ${fmt(link.expiresAt)}`}</span></>}
          </p>
        </div>
        <div className="link-side">
          <b className="count">{state === "gone" ? "–" : stats ? stats.clicks.toLocaleString() : "·"}</b>
          <span className="muted small">{t.clicks}</span>
        </div>
      </div>
      <div className="link-actions">
        <button onClick={() => { setOpen(!open); if (!open) load(); }} disabled={state === "gone"}>{open ? t.hide : t.stats}</button>
        <button className="danger" onClick={remove}>{t.remove}</button>
      </div>
      {state === "gone" && <p className="muted small">{t.gone}</p>}
      {state === "error" && <p className="error small">{msg}</p>}
      {open && stats && <StatsView s={stats} t={t} />}
      {open && !stats && state === "loading" && <p className="muted small">{t.loading}</p>}
    </li>
  );
}

function StatsView({ s, t }: { s: Stats; t: Strings }) {
  const max = Math.max(1, ...s.daily.map((d) => d.clicks));
  const W = 600, H = 120, bw = W / s.daily.length;
  return (
    <div className="stats">
      <div className="chart">
        <h3>{t.last30}</h3>
        <svg viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={t.last30}>
          <defs>
            <linearGradient id="bar" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#7cf9ff" /><stop offset="1" stopColor="#a46bff" />
            </linearGradient>
          </defs>
          {s.daily.map((d, i) => {
            const h = (d.clicks / max) * H;
            return (
              <g key={d.date}>
                <rect x={i * bw + 2} y={H - h} width={bw - 4} height={Math.max(h, d.clicks ? 2 : 0.5)} rx="2" fill={d.clicks ? "url(#bar)" : "#2a2f3d"}>
                  <title>{`${d.date}: ${d.clicks}`}</title>
                </rect>
              </g>
            );
          })}
          <text x="0" y={H + 15} className="axis">{s.daily[0]?.date.slice(5)}</text>
          <text x={W} y={H + 15} className="axis" textAnchor="end">{s.daily.at(-1)?.date.slice(5)}</text>
        </svg>
      </div>
      <Breakdown title={t.referrers} items={s.referrers} empty={t.noClicks} />
      <Breakdown title={t.devices} items={s.devices} empty={t.noClicks} />
    </div>
  );
}

function Breakdown({ title, items, empty }: { title: string; items: { name: string; clicks: number }[]; empty: string }) {
  const max = Math.max(1, ...items.map((i) => i.clicks));
  return (
    <div className="breakdown">
      <h3>{title}</h3>
      {items.length === 0 && <p className="muted small">{empty}</p>}
      {items.map((i) => (
        <div className="bar-row" key={i.name}>
          <span className="name">{i.name}</span>
          <span className="num">{i.clicks}</span>
          <i style={{ width: `${(100 * i.clicks) / max}%` }} />
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- bits */

/** Known errors in the visitor's language; validation messages come from the API as is. */
function errorText(err: unknown, t: Strings): string {
  if (!(err instanceof ApiError)) return t.errNetwork;
  if (err.status === 409) return t.errTaken;
  if (err.status === 429) return err.message.includes("daily") ? t.errLimit : t.errBusy;
  return err.message;
}

function Copy({ text, t }: { text: string; t: Strings }) {
  const [done, setDone] = useState(false);
  return (
    <button className="copy" type="button" onClick={async () => {
      try { await navigator.clipboard.writeText(text); } catch {}
      setDone(true);
      setTimeout(() => setDone(false), 1400);
    }}>{done ? t.copied : t.copy}</button>
  );
}

function How({ t }: { t: Strings }) {
  return (
    <section className="how">
      <h2>{t.howTitle}</h2>
      <Diagram />
      <div className="how-grid">
        {t.how.map(([h, p]) => <article key={h}><h3>{h}</h3><p>{p}</p></article>)}
      </div>
    </section>
  );
}

function Diagram() {
  const box = (x: number, y: number, w: number, label: string, sub: string, accent = false) => (
    <g>
      <rect x={x} y={y} width={w} height="54" rx="10" className={accent ? "box accent" : "box"} />
      <text x={x + w / 2} y={y + 24} textAnchor="middle" className="box-t">{label}</text>
      <text x={x + w / 2} y={y + 42} textAnchor="middle" className="box-s">{sub}</text>
    </g>
  );
  const arrow = (d: string, label?: string, lx = 0, ly = 0) => (
    <g>
      <path d={d} className="arrow" markerEnd="url(#head)" />
      {label && <text x={lx} y={ly} textAnchor="middle" className="arrow-t">{label}</text>}
    </g>
  );
  return (
    <div className="diagram-wrap"><svg className="diagram" viewBox="0 0 860 250" role="img" aria-label="Architecture: browser, API Gateway, Lambda functions, DynamoDB, SQS">
      <defs>
        <marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="#9ba4b8" />
        </marker>
      </defs>
      {box(10, 30, 120, "Browser", "dashboard / visitor")}
      {box(190, 30, 140, "API Gateway", "HTTP API · throttled")}
      {box(400, 0, 170, "λ create · stats · remove", "Node.js 22 · arm64")}
      {box(400, 80, 170, "λ redirect", "GetItem + SendMessage", true)}
      {box(660, 40, 190, "DynamoDB", "single table · TTL")}
      {box(400, 180, 170, "SQS clicks", "+ dead-letter queue")}
      {box(660, 180, 190, "λ clicks", "batch 100 · aggregate")}
      {arrow("M130 57 L188 57")}
      {arrow("M330 50 L398 27")}
      {arrow("M330 64 L398 107")}
      {arrow("M570 27 L658 60")}
      {arrow("M570 107 L658 80", "1 read", 610, 86)}
      {arrow("M485 134 L485 178", "async", 510, 160)}
      {arrow("M570 207 L658 207")}
      {arrow("M755 180 L755 96", "ADD counters", 805, 140)}
    </svg></div>
  );
}

const Logo = () => (
  <svg viewBox="0 0 100 100" width="26" height="26" aria-hidden="true">
    <path d="M18 72 Q50 8 82 72" fill="none" stroke="#7cf9ff" strokeWidth="11" strokeLinecap="round" />
    <circle cx="82" cy="72" r="10" fill="#ff5fa2" />
  </svg>
);

const GitHub = () => (
  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
);
