// Browser check of the built dashboard against fixture data: node test/e2e.mjs after npm run build.
// Serves dist under /traffic-watch/ with vite preview, as Pages does; data and the Lens camera list are
// answered from test/fixtures by request routing, never copied into the build.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { lowContrast } from "./contrast.mjs";

const FIX = new URL("./fixtures/data/", import.meta.url);
const SHOTS = process.env.SHOTS; // directory for review screenshots (optional)
const PORT = 4179, ROOT = `http://127.0.0.1:${PORT}/traffic-watch/`;
// in a process group of its own: npx starts vite as a child, which a plain kill would leave running
const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], { stdio: "ignore", detached: true, env: { ...process.env, BASE_PATH: "/traffic-watch/" } });
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
try {
  for (let i = 0; i < 50; i++) { try { await fetch(ROOT); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
  const browser = await chromium.launch();
  const open = async (path, { empty = false, broken = false, scheme = null } = {}) => {
    const page = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route("**/lens/cameras.json", (r) => r.fulfill({ json: { cameras: [{ id: "d7-301", name: "I-105 at Sepulveda Blvd", route: "I-105", direction: "West", place: "Los Angeles", postedMph: 65, stream: "https://example.invalid/x.m3u8" }] } }));
    await page.route("**/traffic-watch/data/**", (r) => {
      if (broken) return r.fulfill({ status: 500, body: "" });
      const f = new URL(r.request().url().split("/traffic-watch/data/")[1], FIX);
      if (empty || !existsSync(f)) return r.fulfill({ status: 404, body: "" });
      return r.fulfill({ body: readFileSync(f), contentType: "application/json" });
    });
    if (scheme) await page.emulateMedia({ colorScheme: scheme }); // before the first paint: colours are not caught mid-transition
    await page.goto(ROOT + path);
    return { page, errors };
  };

  let { page, errors } = await open("?lang=en");
  await page.waitForSelector(".cam");
  check((await page.locator(".cam").count()) === 1, "home shows one camera card");
  check((await page.locator(".cam h2").textContent()) === "I-105 at Sepulveda Blvd", "card is named from the Lens registry");
  check(/\d/.test(await page.locator(".tiles dd").first().textContent()), "card shows a median speed");
  check(/4 of \d+ measured windows/.test(await page.locator(".cam").textContent()), "card states the share of automatically calibrated windows");
  check((await page.locator('footer a[href="https://markyangl.github.io/traffic-insights/"]').textContent()) === "Weekly report ↗", "footer links to the weekly report");
  check((await page.title()) === "Traffic Watch · live freeway speeds" && (await page.locator(".brand").textContent()) === "Traffic Watch", `title and header name the project as the owner's other sites do (${await page.title()})`);
  {
    const meta = (sel) => page.locator(sel).getAttribute("content", { timeout: 1000 }).catch(() => null);
    const image = await meta('meta[property="og:image"]');
    const served = await page.request.get(ROOT + "og.png");
    check(image === "https://markyangl.github.io/traffic-watch/og.png" && served.ok() && served.headers()["content-type"] === "image/png" && (await meta('meta[property="og:title"]')) === "Traffic Watch · live freeway speeds" && (await meta('meta[name="twitter:card"]')) === "summary_large_image",
      `a shared link has a preview: title, description and a picture the site serves (${image}, ${served.status()})`);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home.png`, fullPage: true });
  await page.click("text=Trends");
  await page.waitForSelector("path.series");
  check((await page.locator(".chart svg path.series").count()) > 0, "detail draws the speed trend");
  check((await page.locator("rect.cell").count()) > 20, "detail draws the weekday x hour heatmap");
  check((await page.locator(".seg-part").count()) >= 2, "detail draws the availability bar");
  check((await page.locator("circle.auto-mark").count()) >= 3, "hours measured with an automatic calibration are marked on the trend");
  check(/calibrating a new view/.test(await page.locator(".legend").textContent()), "the availability legend names windows lost to calibrating");
  const box = await page.locator(".chart svg").first().boundingBox();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
  check(await page.locator(".tip").isVisible(), "hovering the trend shows a readout");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/detail.png`, fullPage: true });
  await page.click("text=Last 30 days");
  await page.waitForSelector("path.series");
  check(true, "30-day range renders");
  check(errors.length === 0, `no console errors (${errors.join(" | ")})`);
  await page.close();

  ({ page, errors } = await open("?lang=zh#/methods"));
  await page.waitForSelector(".methods article");
  check((await page.locator(".methods article").count()) === 8, "methods page in Chinese");
  check((await page.locator("footer a").first().textContent()) === "每周报告 ↗", "footer link in Chinese");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/methods-zh.png`, fullPage: true });
  await page.close();

  ({ page, errors } = await open("?lang=en", { empty: true }));
  await page.waitForSelector(".notice");
  check(/No data yet/.test(await page.locator(".notice").textContent()), "no data: empty state");
  check(errors.length === 0, `empty state has no console errors (${errors.join(" | ")})`);
  await page.close();

  ({ page, errors } = await open("?lang=en", { broken: true }));
  await page.waitForSelector(".notice");
  check(/Could not load/.test(await page.locator(".notice").textContent()), "failed fetch: inline error");
  await page.close();

  // every piece of text keeps WCAG AA contrast, in the light and the dark theme
  for (const scheme of ["light", "dark"]) {
    for (const [name, path, ready, opts] of [["home", "?lang=en", ".cam"], ["camera page", "?lang=en#/cam/d7-301", ".seg-part"], ["methods", "?lang=zh#/methods", ".methods article"], ["error state", "?lang=en", ".notice", { broken: true }]]) {
      ({ page } = await open(path, { ...opts, scheme }));
      await page.waitForSelector(ready);
      const low = await lowContrast(page);
      check(low.length === 0, `${name}, ${scheme}: all text has AA contrast${low.length ? ` (${low.length}: ${low.slice(0, 4).join("; ")})` : ""}`);
      await page.close();
    }
  }

  // one language across the owner's sites on this domain: a choice saved by any of them (key "lang")
  // wins over the device language, and switching here saves it for the others
  {
    const ctx = await browser.newContext({ locale: "zh-CN", viewport: { width: 1100, height: 900 } });
    await ctx.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("lang", "en"); sessionStorage.setItem("seeded", "1"); } });
    await ctx.route("**/traffic-watch/data/**", (r) => r.fulfill({ status: 404, body: "" }));
    await ctx.route("**/lens/cameras.json", (r) => r.fulfill({ json: { cameras: [] } }));
    const p = await ctx.newPage();
    await p.goto(ROOT);
    await p.waitForSelector(".notice");
    check(/No data yet/.test(await p.locator(".notice").textContent()), "a Chinese device that chose English on another of the sites gets English");
    await p.click("text=中");
    check((await p.evaluate(() => localStorage.getItem("lang"))) === "zh", "switching language saves it under the shared key");
    await ctx.close();
  }
  await browser.close();
} finally {
  try { process.kill(-server.pid); } catch { server.kill(); }
}
process.exit(failed ? 1 : 0);
