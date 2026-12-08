/**
 * DELETE /api/links/{code}      Authorization: Bearer <manageToken>
 *
 * Deletes the link and all of its counters. The link itself goes first, so the short URL
 * stops working immediately even if deleting the counters were interrupted.
 */
import { BatchWriteCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE, linkKey, type LinkItem } from "../lib/db.js";
import { verifyToken, bearer } from "../lib/tokens.js";
import { isPlausibleCode } from "../lib/codes.js";
import { error, type Event, type Result } from "../lib/http.js";
import { queryAll } from "./stats.js";

export async function handler(event: Event): Promise<Result> {
  const code = event.pathParameters?.code ?? "";
  if (!isPlausibleCode(code)) return error(404, "link not found");

  const items = await queryAll(code);
  const meta = items.find((i) => i.SK === "META") as LinkItem | undefined;
  if (!meta || !verifyToken(bearer(event.headers), meta.tokenHash)) return error(404, "link not found");

  await ddb.send(new DeleteCommand({ TableName: TABLE, Key: linkKey(code) }));

  const rest = items.filter((i) => i.SK !== "META");
  for (let i = 0; i < rest.length; i += 25) {
    let requests: any[] = rest.slice(i, i + 25).map((it) => ({ DeleteRequest: { Key: { PK: it.PK, SK: it.SK } } }));
    // BatchWrite may hand back items it did not get to; retry those with backoff
    for (let attempt = 0; requests.length && attempt < 5; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
      const res = await ddb.send(new BatchWriteCommand({ RequestItems: { [TABLE]: requests } }));
      requests = res.UnprocessedItems?.[TABLE] ?? [];
    }
  }
  return { statusCode: 204 };
}
