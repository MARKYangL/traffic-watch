import { describe, it, expect } from "vitest";
import { demoApi, ApiError } from "../src/api";
import { loadLinks, saveLinks, addLink, fromCreated } from "../src/store";

class MemoryStorage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}

describe("demo backend", () => {
  const now = Date.parse("2026-12-08T12:00:00Z");

  it("creates, reports stats for, and deletes a link with its token", async () => {
    const api = demoApi(new MemoryStorage() as Storage, () => now);
    const c = await api.create({ url: "https://example.com/talk", expiresInDays: 7 });
    expect(c.code).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(c.expiresAt).toBe("2026-12-15T12:00:00.000Z");

    const s = await api.stats(c.code, c.manageToken);
    expect(s.daily).toHaveLength(30);
    expect(s.daily.at(-1)!.date).toBe("2026-12-08");
    expect(s.clicks).toBe(s.daily.reduce((a, d) => a + d.clicks, 0));
    // breakdowns add up to the total
    expect(s.referrers.reduce((a, r) => a + r.clicks, 0)).toBe(s.clicks);
    expect(s.devices.reduce((a, r) => a + r.clicks, 0)).toBe(s.clicks);

    await expect(api.stats(c.code, "wrong")).rejects.toBeInstanceOf(ApiError);
    await api.remove(c.code, c.manageToken);
    await expect(api.stats(c.code, c.manageToken)).rejects.toMatchObject({ status: 404 });
  });

  it("gives stable stats for the same link", async () => {
    const api = demoApi(new MemoryStorage() as Storage, () => now);
    const c = await api.create({ url: "https://example.com" });
    expect(await api.stats(c.code, c.manageToken)).toEqual(await api.stats(c.code, c.manageToken));
  });

  it("validates like the real API", async () => {
    const api = demoApi(new MemoryStorage() as Storage, () => now);
    await expect(api.create({ url: "javascript:alert(1)" })).rejects.toMatchObject({ status: 400 });
    await expect(api.create({ url: "https://x.com", alias: "a b" })).rejects.toMatchObject({ status: 400 });
    await api.create({ url: "https://x.com", alias: "taken" });
    await expect(api.create({ url: "https://y.com", alias: "taken" })).rejects.toMatchObject({ status: 409 });
  });
});

describe("saved links", () => {
  const link = (code: string) => fromCreated({ code, shortUrl: `https://s.test/${code}`, url: "https://e.com", createdAt: "", expiresAt: null, manageToken: "t" + code });

  it("round-trip through storage and keep only valid entries", () => {
    const st = new MemoryStorage() as Storage;
    saveLinks([link("a"), link("b")], st);
    expect(loadLinks(st).map((l) => l.code)).toEqual(["a", "b"]);
    st.setItem("hop-links", JSON.stringify([{ code: "x" }, link("c"), null]));
    expect(loadLinks(st).map((l) => l.code)).toEqual(["c"]);
    st.setItem("hop-links", "{broken");
    expect(loadLinks(st)).toEqual([]);
  });

  it("puts new links first without duplicates", () => {
    expect(addLink([link("a"), link("b")], link("b")).map((l) => l.code)).toEqual(["b", "a"]);
  });

  it("keeps the manage token", () => {
    expect(link("a").token).toBe("ta");
  });
});
