/**
 * API client. With VITE_API_URL set (by the deploy workflow) it talks to the real backend;
 * without it, an in-browser demo backend stands in so the UI can be explored and tested locally.
 */

export interface CreateInput { url: string; alias?: string; expiresInDays?: number }
export interface Created { code: string; shortUrl: string; url: string; createdAt: string; expiresAt: string | null; manageToken: string }
export interface Count { name: string; clicks: number }
export interface Stats {
  code: string; shortUrl: string; url: string; createdAt: string; expiresAt: string | null;
  clicks: number; lastClickAt: string | null;
  daily: { date: string; clicks: number }[];
  referrers: Count[]; devices: Count[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface Api {
  mode: "live" | "demo";
  create(input: CreateInput): Promise<Created>;
  stats(code: string, token: string): Promise<Stats>;
  remove(code: string, token: string): Promise<void>;
}

export function liveApi(base: string): Api {
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(base.replace(/\/+$/, "") + path, init);
    if (res.status === 204) return null;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, body.error ?? `request failed (${res.status})`);
    return body;
  };
  return {
    mode: "live",
    create: (input) => call("/api/links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }),
    stats: (code, token) => call(`/api/links/${encodeURIComponent(code)}/stats`, { headers: { authorization: `Bearer ${token}` } }),
    remove: async (code, token) => { await call(`/api/links/${encodeURIComponent(code)}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }); },
  };
}

/* ---------------------------------------------------------------- demo backend */

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const DAY = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Deterministic pseudo-random numbers from a string, so demo stats stay stable across reloads. */
function seeded(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
}

export function demoApi(storage?: Storage, now: () => number = Date.now): Api {
  const KEY = "hop-demo-db";
  type Row = Omit<Created, "manageToken" | "shortUrl"> & { token: string };
  const store = () => storage ?? localStorage; // resolved lazily, so importing this module never touches storage
  const load = (): Record<string, Row> => JSON.parse(store().getItem(KEY) ?? "{}");
  const save = (db: Record<string, Row>) => store().setItem(KEY, JSON.stringify(db));
  const base = "https://hop.demo";
  const wait = () => new Promise((r) => setTimeout(r, 250));

  return {
    mode: "demo",
    async create({ url, alias, expiresInDays = 0 }) {
      await wait();
      let parsed: URL;
      try { parsed = new URL(url); } catch { throw new ApiError(400, "url is not valid"); }
      if (!/^https?:$/.test(parsed.protocol)) throw new ApiError(400, "only http and https links are allowed");
      if (alias && !/^[A-Za-z0-9_-]{3,32}$/.test(alias)) throw new ApiError(400, "alias must be 3–32 letters, digits, '-' or '_'");
      const db = load();
      if (alias && db[alias]) throw new ApiError(409, "that alias is already taken");
      const code = alias || Array.from({ length: 7 }, () => ALPHABET[Math.floor(Math.random() * 62)]).join("");
      const t = now();
      const row: Row = {
        code, url: parsed.href, createdAt: new Date(t).toISOString(),
        expiresAt: expiresInDays ? new Date(t + expiresInDays * DAY).toISOString() : null,
        token: crypto.randomUUID(),
      };
      db[code] = row;
      save(db);
      const { token, ...rest } = row;
      return { ...rest, shortUrl: `${base}/${code}`, manageToken: token };
    },

    async stats(code, token) {
      await wait();
      const row = load()[code];
      if (!row || row.token !== token) throw new ApiError(404, "link not found");
      // simulated traffic since creation: a few clicks a day, more on the first days
      const rnd = seeded(code);
      const created = Date.parse(row.createdAt);
      const daily = Array.from({ length: 30 }, (_, k) => {
        const ms = now() - (29 - k) * DAY;
        const age = Math.floor((ms - created) / DAY);
        const clicks = ms < created - DAY ? 0 : Math.round(rnd() * 6 + 14 * Math.exp(-Math.max(age, 0) / 4) * rnd());
        return { date: day(ms), clicks };
      });
      const total = daily.reduce((s, d) => s + d.clicks, 0);
      const split = (names: string[], weights: number[]) => {
        const sum = weights.reduce((a, b) => a + b, 0);
        let left = total;
        return names
          .map((name, i) => {
            const c = i === names.length - 1 ? left : Math.round((total * weights[i]!) / sum);
            left -= c;
            return { name, clicks: c };
          })
          .filter((c) => c.clicks > 0)
          .sort((a, b) => b.clicks - a.clicks);
      };
      return {
        code, shortUrl: `${base}/${code}`, url: row.url, createdAt: row.createdAt, expiresAt: row.expiresAt,
        clicks: total, lastClickAt: total ? new Date(now() - 3_600_000).toISOString() : null,
        daily,
        referrers: split(["linkedin.com", "direct", "github.com", "news.ycombinator.com", "x.com"], [5, 4, 2, 1 + rnd(), rnd()]),
        devices: split(["mobile", "desktop", "tablet", "bot"], [5, 4, 0.6, 0.4]),
      };
    },

    async remove(code, token) {
      await wait();
      const db = load();
      if (!db[code] || db[code]!.token !== token) throw new ApiError(404, "link not found");
      delete db[code];
      save(db);
    },
  };
}

export const api: Api = import.meta.env.VITE_API_URL ? liveApi(import.meta.env.VITE_API_URL) : demoApi();
