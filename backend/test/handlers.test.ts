import { describe, it, expect, beforeEach, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { DynamoDBDocumentClient, PutCommand, UpdateCommand, GetCommand, QueryCommand, DeleteCommand, BatchWriteCommand } from "@aws-sdk/lib-dynamodb";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import type { SQSEvent } from "aws-lambda";
import { apiEvent, parse } from "./helpers.js";
import { handler as create, DAILY_LIMIT } from "../src/handlers/create.js";
import { handler as redirect } from "../src/handlers/redirect.js";
import { handler as stats, summarize } from "../src/handlers/stats.js";
import { handler as remove } from "../src/handlers/remove.js";
import { handler as clicks, aggregate, runLimited } from "../src/handlers/clicks.js";
import { hashToken } from "../src/lib/tokens.js";

const ddb = mockClient(DynamoDBDocumentClient);
const sqs = mockClient(SQSClient);
const conflict = () => new ConditionalCheckFailedException({ message: "exists", $metadata: {} });

beforeEach(() => {
  ddb.reset();
  sqs.reset();
  ddb.on(UpdateCommand).resolves({ Attributes: { n: 1 } }); // rate limit counter
});

describe("POST /api/links", () => {
  const post = (body: unknown, ip?: string) => create(apiEvent({ method: "POST", path: "/api/links", body, ip }));

  it("creates a link with a random code and returns a manage token once", async () => {
    ddb.on(PutCommand).resolves({});
    const res = await post({ url: "https://example.com/talk" });
    expect(res.statusCode).toBe(201);
    const body = parse(res);
    expect(body.code).toMatch(/^[0-9A-Za-z]{7}$/);
    expect(body.shortUrl).toBe(`https://abc123.execute-api.us-west-2.amazonaws.com/${body.code}`);
    expect(body.manageToken).toBeTruthy();

    const put = ddb.commandCalls(PutCommand)[0]!.args[0].input;
    expect(put.ConditionExpression).toBe("attribute_not_exists(PK)");
    expect(put.Item).toMatchObject({ PK: `L#${body.code}`, SK: "META", url: "https://example.com/talk", clicks: 0 });
    expect(put.Item!.tokenHash).toBe(hashToken(body.manageToken)); // only the hash is stored
    expect(JSON.stringify(put.Item)).not.toContain(body.manageToken);
  });

  it("retries on a code collision instead of overwriting", async () => {
    ddb.on(PutCommand).rejectsOnce(conflict()).resolves({});
    const res = await post({ url: "https://example.com" });
    expect(res.statusCode).toBe(201);
    const calls = ddb.commandCalls(PutCommand);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.args[0].input.Item!.PK).not.toBe(calls[1]!.args[0].input.Item!.PK);
  });

  it("gives up with 503 after repeated collisions", async () => {
    ddb.on(PutCommand).rejects(conflict());
    expect((await post({ url: "https://example.com" })).statusCode).toBe(503);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(5);
  });

  it("uses a custom alias, and reports 409 if it is taken", async () => {
    ddb.on(PutCommand).resolvesOnce({}).rejects(conflict());
    const ok = await post({ url: "https://example.com", alias: "my-talk" });
    expect(parse(ok).code).toBe("my-talk");
    const taken = await post({ url: "https://example.com", alias: "my-talk" });
    expect(taken.statusCode).toBe(409);
  });

  it("sets expiry and a TTL a month later", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-08T12:00:00Z") });
    ddb.on(PutCommand).resolves({});
    const res = await post({ url: "https://example.com", expiresInDays: 7 });
    vi.useRealTimers();
    expect(parse(res).expiresAt).toBe("2026-12-15T12:00:00.000Z");
    const item = ddb.commandCalls(PutCommand)[0]!.args[0].input.Item!;
    expect(item.ttl - item.expiresAt).toBe(30 * 86400);
  });

  it.each([
    [{}, "url is required"],
    [{ url: "javascript:alert(1)" }, "only http and https"],
    [{ url: "https://abc123.execute-api.us-west-2.amazonaws.com/x" }, "this shortener"],
    [{ url: "https://example.com", alias: "a b" }, "alias"],
    [{ url: "https://example.com", expiresInDays: 3 }, "expiresInDays"],
  ])("rejects %j", async (body, message) => {
    const res = await post(body);
    expect(res.statusCode).toBe(400);
    expect(parse(res).error).toContain(message);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
  });

  it("rejects a non-JSON body", async () => {
    expect((await post("{oops")).statusCode).toBe(400);
  });

  it("enforces the per-visitor daily limit", async () => {
    ddb.on(UpdateCommand).resolves({ Attributes: { n: DAILY_LIMIT + 1 } });
    const res = await post({ url: "https://example.com" });
    expect(res.statusCode).toBe(429);
    expect(ddb.commandCalls(PutCommand)).toHaveLength(0);
    // the counter key holds a hash, never the IP itself
    const key = ddb.commandCalls(UpdateCommand)[0]!.args[0].input.Key!;
    expect(key.PK).toMatch(/^IP#[0-9a-f]{32}$/);
    expect(key.PK).not.toContain("203.0.113.7");
  });
});

describe("GET /{code}", () => {
  const visit = (code: string, headers: Record<string, string> = {}) =>
    redirect(apiEvent({ path: `/${code}`, pathParameters: code ? { code } : undefined, headers }));

  it("redirects with 302 and queues a click", async () => {
    ddb.on(GetCommand).resolves({ Item: { url: "https://example.com/talk" } });
    sqs.on(SendMessageCommand).resolves({});
    const res = await visit("aB3dE9x", { referer: "https://www.linkedin.com/feed", "user-agent": "Mozilla/5.0 (iPhone) Mobile" });
    expect(res.statusCode).toBe(302);
    expect(res.headers!.location).toBe("https://example.com/talk");
    const msg = JSON.parse(sqs.commandCalls(SendMessageCommand)[0]!.args[0].input.MessageBody!);
    expect(msg).toMatchObject({ code: "aB3dE9x", referrer: "linkedin.com", device: "mobile" });
  });

  it("still redirects when the analytics queue is down", async () => {
    ddb.on(GetCommand).resolves({ Item: { url: "https://example.com" } });
    sqs.on(SendMessageCommand).rejects(new Error("SQS unavailable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await visit("aB3dE9x")).statusCode).toBe(302);
  });

  it("returns 404 for unknown codes and 410 for expired links", async () => {
    ddb.on(GetCommand).resolvesOnce({}).resolvesOnce({ Item: { url: "https://example.com", expiresAt: 1 } });
    expect((await visit("missing1")).statusCode).toBe(404);
    expect((await visit("expired1")).statusCode).toBe(410);
    expect(sqs.commandCalls(SendMessageCommand)).toHaveLength(0);
  });

  it("rejects junk paths without a database read", async () => {
    expect((await visit("../../etc")).statusCode).toBe(404);
    expect(ddb.commandCalls(GetCommand)).toHaveLength(0);
  });

  it("sends the root path to the dashboard", async () => {
    process.env.DASHBOARD_URL = "https://example.github.io/hop/";
    const res = await visit("");
    delete process.env.DASHBOARD_URL;
    expect(res.statusCode).toBe(302);
    expect(res.headers!.location).toBe("https://example.github.io/hop/");
  });
});

describe("stats and delete", () => {
  const token = "secret-token";
  const meta = { PK: "L#aB3dE9x", SK: "META", code: "aB3dE9x", url: "https://example.com", createdAt: "2026-12-01T00:00:00.000Z", tokenHash: hashToken(token), clicks: 7, lastClickAt: "2026-12-08T10:00:00.000Z" };
  const counters = [
    { PK: "L#aB3dE9x", SK: "D#2026-12-08", n: 5 },
    { PK: "L#aB3dE9x", SK: "D#2026-12-06", n: 2 },
    { PK: "L#aB3dE9x", SK: "R#linkedin.com", n: 4 },
    { PK: "L#aB3dE9x", SK: "R#direct", n: 3 },
    { PK: "L#aB3dE9x", SK: "V#mobile", n: 6 },
    { PK: "L#aB3dE9x", SK: "V#desktop", n: 1 },
  ];
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });

  it("summarizes counters: 30 zero-filled days, sorted breakdowns", () => {
    const s = summarize(meta as any, [meta, ...counters], Date.parse("2026-12-08T12:00:00Z"), "https://x.test");
    expect(s.daily).toHaveLength(30);
    expect(s.daily.at(-1)).toEqual({ date: "2026-12-08", clicks: 5 });
    expect(s.daily.at(-2)).toEqual({ date: "2026-12-07", clicks: 0 });
    expect(s.daily.at(-3)).toEqual({ date: "2026-12-06", clicks: 2 });
    expect(s.daily[0]!.date).toBe("2026-11-09");
    expect(s.referrers).toEqual([{ name: "linkedin.com", clicks: 4 }, { name: "direct", clicks: 3 }]);
    expect(s.devices[0]).toEqual({ name: "mobile", clicks: 6 });
    expect(s.clicks).toBe(7);
    expect(s.shortUrl).toBe("https://x.test/aB3dE9x");
  });

  it("requires the manage token, and answers 404 either way so links cannot be probed", async () => {
    ddb.on(QueryCommand).resolves({ Items: [meta, ...counters] });
    const ok = await stats(apiEvent({ pathParameters: { code: "aB3dE9x" }, headers: auth(token) }));
    expect(ok.statusCode).toBe(200);
    expect(parse(ok).clicks).toBe(7);
    const wrong = await stats(apiEvent({ pathParameters: { code: "aB3dE9x" }, headers: auth("nope") }));
    const none = await stats(apiEvent({ pathParameters: { code: "aB3dE9x" } }));
    expect([wrong.statusCode, none.statusCode]).toEqual([404, 404]);
  });

  it("follows pagination when a link has many counters", async () => {
    ddb.on(QueryCommand)
      .resolvesOnce({ Items: [meta], LastEvaluatedKey: { PK: "L#aB3dE9x", SK: "META" } })
      .resolvesOnce({ Items: counters });
    const res = await stats(apiEvent({ pathParameters: { code: "aB3dE9x" }, headers: auth(token) }));
    expect(parse(res).referrers).toHaveLength(2);
    expect(ddb.commandCalls(QueryCommand)).toHaveLength(2);
  });

  it("deletes the link first, then its counters in batches, retrying unprocessed items", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ PK: "L#aB3dE9x", SK: `D#day${i}`, n: 1 }));
    ddb.on(QueryCommand).resolves({ Items: [meta, ...many] });
    ddb.on(DeleteCommand).resolves({});
    ddb.on(BatchWriteCommand)
      .resolvesOnce({ UnprocessedItems: { "hop-links": [{ DeleteRequest: { Key: { PK: "L#aB3dE9x", SK: "D#day0" } } }] } })
      .resolves({});
    const res = await remove(apiEvent({ method: "DELETE", pathParameters: { code: "aB3dE9x" }, headers: auth(token) }));
    expect(res.statusCode).toBe(204);
    expect(ddb.commandCalls(DeleteCommand)[0]!.args[0].input.Key).toEqual({ PK: "L#aB3dE9x", SK: "META" });
    const batches = ddb.commandCalls(BatchWriteCommand).map((c) => c.args[0].input.RequestItems!["hop-links"]!.length);
    expect(batches).toEqual([25, 1, 5]); // 25, the retried leftover, then the last 5
  });

  it("refuses to delete without the token", async () => {
    ddb.on(QueryCommand).resolves({ Items: [meta] });
    const res = await remove(apiEvent({ method: "DELETE", pathParameters: { code: "aB3dE9x" }, headers: auth("nope") }));
    expect(res.statusCode).toBe(404);
    expect(ddb.commandCalls(DeleteCommand)).toHaveLength(0);
  });
});

describe("click aggregation", () => {
  const at = Date.parse("2026-12-08T10:00:00Z");
  const ev = (code: string, referrer = "direct", device = "desktop", t = at) => ({ code, at: t, referrer, device });

  it("collapses a batch into a few counter updates", () => {
    const events = [...Array.from({ length: 98 }, () => ev("a")), ev("a", "linkedin.com", "mobile"), ev("b")];
    const { counters, totals } = aggregate(events);
    expect(totals.get("a")).toEqual({ clicks: 99, last: at });
    expect(counters.get("a\u0000D#2026-12-08")).toBe(99);
    expect(counters.get("a\u0000R#direct")).toBe(98);
    expect(counters.get("a\u0000V#mobile")).toBe(1);
    expect(counters.size).toBe(8); // a: day, 2 referrers, 2 devices · b: day, referrer, device
  });

  it("writes totals, then counters only for links that still exist", async () => {
    ddb.on(UpdateCommand).resolves({});
    ddb.on(UpdateCommand, { Key: { PK: "L#gone", SK: "META" } }).rejects(conflict());
    vi.spyOn(console, "log").mockImplementation(() => {});
    const records = [ev("a"), ev("a"), ev("gone"), { bad: true }].map((b, i) => ({ messageId: String(i), body: JSON.stringify(b) }));
    records.push({ messageId: "x", body: "not json" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await clicks({ Records: records } as unknown as SQSEvent);

    const keys = ddb.commandCalls(UpdateCommand).map((c) => `${c.args[0].input.Key!.PK}/${c.args[0].input.Key!.SK}`);
    expect(keys).toContain("L#a/META");
    expect(keys).toContain("L#a/D#2026-12-08");
    expect(keys.filter((k) => k.startsWith("L#gone/") && !k.endsWith("META"))).toEqual([]);
    const total = ddb.commandCalls(UpdateCommand).find((c) => c.args[0].input.Key!.PK === "L#a" && c.args[0].input.Key!.SK === "META")!;
    expect(total.args[0].input.ExpressionAttributeValues![":n"]).toBe(2);
  });

  it("fails the batch on a real error so SQS retries it", async () => {
    ddb.on(UpdateCommand).rejects(new Error("throttled"));
    await expect(clicks({ Records: [{ messageId: "1", body: JSON.stringify(ev("a")) }] } as unknown as SQSEvent)).rejects.toThrow("throttled");
  });

  it("runs tasks with bounded concurrency", async () => {
    let inFlight = 0, peak = 0;
    const tasks = Array.from({ length: 25 }, () => async () => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
    });
    await runLimited(tasks, 4);
    expect(peak).toBe(4);
  });
});
