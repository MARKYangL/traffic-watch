import { describe, it, expect } from "vitest";
import { newCode, ALPHABET, CODE_LENGTH, isValidAlias, isPlausibleCode } from "../src/lib/codes.js";
import { checkDestination } from "../src/lib/url.js";
import { newToken, hashToken, verifyToken, bearer, hashIp } from "../src/lib/tokens.js";
import { deviceOf, referrerOf, dayOf } from "../src/lib/visitor.js";

describe("short codes", () => {
  it("are 7 base-62 characters", () => {
    for (let i = 0; i < 200; i++) {
      const c = newCode();
      expect(c).toHaveLength(CODE_LENGTH);
      expect([...c].every((ch) => ALPHABET.includes(ch))).toBe(true);
    }
  });

  it("do not repeat in practice", () => {
    const seen = new Set(Array.from({ length: 20_000 }, () => newCode()));
    expect(seen.size).toBe(20_000);
  });

  it("use every character of the alphabet (no modulo bias towards a subset)", () => {
    const used = new Set(Array.from({ length: 3000 }, () => newCode()).join(""));
    expect(used.size).toBe(62);
  });

  it("validates aliases", () => {
    expect(isValidAlias("my-talk_2026")).toBe(true);
    expect(isValidAlias("ab")).toBe(false);
    expect(isValidAlias("x".repeat(33))).toBe(false);
    expect(isValidAlias("has space")).toBe(false);
    expect(isValidAlias("API")).toBe(false); // reserved, case-insensitive
    expect(isPlausibleCode("../etc")).toBe(false);
  });
});

describe("destination URLs", () => {
  it("accepts normal web links and normalizes them", () => {
    expect(checkDestination("https://example.com")).toEqual({ ok: true, url: "https://example.com/" });
    expect(checkDestination("  http://sub.example.org/a?b=1#c ")).toEqual({ ok: true, url: "http://sub.example.org/a?b=1#c" });
  });

  it.each([
    ["javascript:alert(1)"],
    ["data:text/html,hi"],
    ["ftp://example.com/file"],
    ["not a url"],
    [""],
    [42],
    ["https://localhost:3000"],
    ["http://127.0.0.1/admin"],
    ["http://10.1.2.3"],
    ["http://172.20.0.1"],
    ["http://192.168.1.1"],
    ["http://169.254.169.254/latest/meta-data"],
    ["http://[::1]/"],
    ["http://printer.local/"],
    ["https://intranet/"],
    ["https://user:pass@example.com"],
    ["https://example.com/" + "a".repeat(2100)],
  ])("rejects %s", (input) => {
    expect(checkDestination(input).ok).toBe(false);
  });

  it("rejects links back to the shortener itself", () => {
    expect(checkDestination("https://go.example.com/abc", ["go.example.com"]).ok).toBe(false);
  });
});

describe("manage tokens", () => {
  it("verify only against their own hash", () => {
    const t = newToken();
    expect(t.length).toBeGreaterThanOrEqual(32);
    expect(verifyToken(t, hashToken(t))).toBe(true);
    expect(verifyToken(newToken(), hashToken(t))).toBe(false);
    expect(verifyToken(undefined, hashToken(t))).toBe(false);
    expect(verifyToken(t, undefined)).toBe(false);
  });

  it("are read from the Authorization header", () => {
    expect(bearer({ authorization: "Bearer abc123" })).toBe("abc123");
    expect(bearer({ authorization: "Basic abc" })).toBeUndefined();
    expect(bearer({})).toBeUndefined();
  });

  it("never store raw IPs", () => {
    expect(hashIp("203.0.113.7")).not.toContain("203");
    expect(hashIp("203.0.113.7")).toBe(hashIp("203.0.113.7"));
  });
});

describe("visitor facts", () => {
  it("classifies devices", () => {
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148")).toBe("mobile");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36")).toBe("mobile");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 13; SM-X700) Safari/537.36")).toBe("tablet");
    expect(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0")).toBe("desktop");
    expect(deviceOf("Slackbot-LinkExpanding 1.0")).toBe("bot");
    expect(deviceOf("curl/8.5.0")).toBe("bot");
    expect(deviceOf(undefined)).toBe("bot");
  });

  it("reduces referrers to a host name", () => {
    expect(referrerOf("https://www.linkedin.com/feed/?x=1")).toBe("linkedin.com");
    expect(referrerOf("https://news.ycombinator.com/item?id=1")).toBe("news.ycombinator.com");
    expect(referrerOf(undefined)).toBe("direct");
    expect(referrerOf("garbage")).toBe("direct");
  });

  it("buckets days in UTC", () => {
    expect(dayOf(Date.parse("2026-12-08T23:59:59Z"))).toBe("2026-12-08");
    expect(dayOf(Date.parse("2026-12-09T00:00:00Z"))).toBe("2026-12-09");
  });
});
