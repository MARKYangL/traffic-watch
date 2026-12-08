import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";

/**
 * Single-table design. Everything about one link shares a partition key,
 * so one Query returns the link and all of its counters.
 *
 *   PK            SK              attributes
 *   L#<code>      META            url, createdAt, expiresAt?, tokenHash, clicks, lastClickAt?, ttl?
 *   L#<code>      D#2026-12-08    n          clicks that day (UTC)
 *   L#<code>      R#<host>        n          clicks by referring site
 *   L#<code>      V#<device>      n          clicks by device class
 *   IP#<hash>     Q#2026-12-08    n, ttl     links created by one visitor that day (rate limit)
 *
 * Expired links and rate-limit counters are removed by DynamoDB TTL on the `ttl` attribute.
 */
export const TABLE = process.env.TABLE_NAME ?? "hop-links";

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

export const linkKey = (code: string) => ({ PK: `L#${code}`, SK: "META" });

export interface LinkItem {
  PK: string;
  SK: "META";
  code: string;
  url: string;
  createdAt: string;
  expiresAt?: number; // epoch seconds
  tokenHash: string;
  clicks: number;
  lastClickAt?: string;
  ttl?: number;
}

/** Message the redirect function sends for every click. */
export interface ClickEvent {
  code: string;
  at: number; // epoch ms
  referrer: string;
  device: string;
}
