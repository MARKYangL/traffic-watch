/**
 * GET /api/links/{code}/stats      Authorization: Bearer <manageToken>
 *
 * One Query on the link's partition returns the link and every counter.
 */
import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE, type LinkItem } from "../lib/db.js";
import { verifyToken, bearer } from "../lib/tokens.js";
import { isPlausibleCode } from "../lib/codes.js";
import { dayOf } from "../lib/visitor.js";
import { json, error, publicBase, type Event, type Result } from "../lib/http.js";

export const DAYS = 30;

export async function handler(event: Event): Promise<Result> {
  const code = event.pathParameters?.code ?? "";
  if (!isPlausibleCode(code)) return error(404, "link not found");

  const items = await queryAll(code);
  const meta = items.find((i) => i.SK === "META") as LinkItem | undefined;
  // same answer for "no such link" and "wrong token", so tokens cannot be used to probe for links
  if (!meta || !verifyToken(bearer(event.headers), meta.tokenHash)) return error(404, "link not found");

  return json(200, summarize(meta, items, Date.now(), publicBase(event)));
}

export async function queryAll(code: string): Promise<Record<string, any>[]> {
  const items: Record<string, any>[] = [];
  let start: Record<string, any> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: "PK = :pk",
        ExpressionAttributeValues: { ":pk": `L#${code}` },
        ExclusiveStartKey: start,
      }),
    );
    items.push(...(page.Items ?? []));
    start = page.LastEvaluatedKey;
  } while (start);
  return items;
}

/** Turns raw counter items into the response: last 30 days (zero-filled), top referrers, devices. */
export function summarize(meta: LinkItem, items: Record<string, any>[], now: number, base: string) {
  const counts = (prefix: string) =>
    items
      .filter((i) => i.SK.startsWith(prefix))
      .map((i) => ({ name: i.SK.slice(prefix.length) as string, clicks: Number(i.n ?? 0) }))
      .sort((a, b) => b.clicks - a.clicks || a.name.localeCompare(b.name));

  const perDay = new Map(counts("D#").map((d) => [d.name, d.clicks]));
  const daily = Array.from({ length: DAYS }, (_, k) => {
    const date = dayOf(now - (DAYS - 1 - k) * 86_400_000);
    return { date, clicks: perDay.get(date) ?? 0 };
  });

  return {
    code: meta.code,
    shortUrl: `${base}/${meta.code}`,
    url: meta.url,
    createdAt: meta.createdAt,
    expiresAt: meta.expiresAt ? new Date(meta.expiresAt * 1000).toISOString() : null,
    clicks: Number(meta.clicks ?? 0),
    lastClickAt: meta.lastClickAt ?? null,
    daily,
    referrers: counts("R#").slice(0, 10),
    devices: counts("V#"),
  };
}
