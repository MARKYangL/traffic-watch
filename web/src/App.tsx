import { useEffect, useState } from "react";
import CameraCard from "./CameraCard";
import CameraDetail from "./CameraDetail";
import Methods from "./Methods";
import { loadCameras, loadSummary, type CameraInfo, type Summary } from "./data";
import { detectLang, saveLang, STRINGS, type Lang } from "./i18n";

const BASE = import.meta.env.BASE_URL;
type Route = { page: "home" } | { page: "cam"; id: string } | { page: "methods" };
function parseRoute(): Route {
  const h = location.hash.replace(/^#\/?/, "");
  if (h.startsWith("cam/")) return { page: "cam", id: decodeURIComponent(h.slice(4)) };
  if (h === "methods") return { page: "methods" };
  return { page: "home" };
}

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const t = STRINGS[lang];
  const [route, setRoute] = useState<Route>(parseRoute);
  const [summary, setSummary] = useState<Summary | null | undefined>(undefined); // undefined: loading
  const [error, setError] = useState(false);
  const [cams, setCams] = useState<CameraInfo[]>([]);

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = lang === "zh" ? "Traffic Watch · 加州高速实时车速" : "Traffic Watch · live freeway speeds";
  }, [lang]);
  useEffect(() => {
    const on = () => { setRoute(parseRoute()); window.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    loadSummary(BASE).then(setSummary, () => setError(true));
    loadCameras().then(setCams, () => {}); // names are a nicety: ids stand in if Lens is unreachable
  }, []);
  const toggleLang = () => {
    const next = lang === "en" ? "zh" : "en";
    setLang(next);
    saveLang(next);
  };

  const ids = summary ? Object.keys(summary.cams) : [];
  const info = (id: string) => cams.find((c) => c.id === id);
  const fmtTime = (iso: string) => new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) + " " + t.pt;

  let body;
  if (route.page === "methods") body = <Methods t={t} />;
  else if (error) body = <p className="notice error" role="alert">{t.loadError}</p>;
  else if (summary === undefined) body = <p className="notice muted">{t.loading}</p>;
  else if (!summary || !ids.length) body = <p className="notice">{t.noData}</p>;
  else if (route.page === "cam" && summary.cams[route.id]) body = <CameraDetail key={route.id} id={route.id} info={info(route.id)} summary={summary} base={BASE} t={t} lang={lang} fmtTime={fmtTime} />;
  else body = (
    <>
      <p className="muted small updated">{t.updated(fmtTime(summary.updated))}</p>
      <div className="cards">
        {ids.map((id) => <CameraCard key={id} id={id} info={info(id)} c={summary.cams[id]!} t={t} fmtTime={fmtTime} />)}
      </div>
    </>
  );

  return (
    <>
      <header className="top">
        <a className="brand" href="#/">Traffic Watch</a>
        <nav className="nav">
          <a href="#/" className={route.page !== "methods" ? "on" : ""}>{t.home}</a>
          <a href="#/methods" className={route.page === "methods" ? "on" : ""}>{t.methods}</a>
        </nav>
        <div className="top-right">
          <a className="by" href="https://markyangl.github.io/personal-site/">{t.by}</a>
          <a className="gh" href="https://github.com/MARKYangL/traffic-watch" target="_blank" rel="noopener" aria-label="GitHub"><GitHub /></a>
          <button className="lang" onClick={toggleLang} aria-label="EN / 中 — switch language">
            <span className={lang === "en" ? "on" : ""}>EN</span><i>/</i><span className={lang === "zh" ? "on" : ""}>中</span>
          </button>
        </div>
      </header>
      <main className="wrap">
        <p className="tagline">{t.tagline}</p>
        {body}
      </main>
      <footer className="foot">
        <span>
          {t.footer} · <a href="https://markyangl.github.io/traffic-insights/" target="_blank" rel="noopener">{t.weekly}</a>
        </span>
        {summary?.engineVersion && summary.engineVersion !== "unknown" && <span className="mono">lens@{summary.engineVersion.slice(0, 7)}</span>}
      </footer>
    </>
  );
}

const GitHub = () => (
  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
);
