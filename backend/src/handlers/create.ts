/**
 * POST /api/links   { url, alias?, expiresInDays? }
 *
 * 201 { code, shortUrl, url, createdAt, expiresAt, manageToken }
 * 400 invalid input · 409 alias taken · 429 daily limit reached
 */
import { PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLE, linkKey, type LinkItem } from "../lib/db.js";
import { newCode, isValidAlias } from "../lib/codes.js";
import { checkDestination } from "../lib/url.js";
import { newToken, hashToken, hashIp } from "../lib/tokens.js";
import { dayOf } from "../lib/visitor.js";
import { json, error, parseBody, publicBase, type Event, type Result } from "../lib/http.js";

export const DAILY_LIMIT = Number(process.env.DAILY_CREATE_LIMIT ?? 50);
export const EXPIRY_CHOICES = [0, 1, 7, 30, 365]; // days; 0 = never
const MAX_ATTEMPTS = 5;
const DAY = 86_400;

export async function handler(event: Event): Promise<Result> {
  const body = parseBody(event);
  if (!body) return error(400, "body must be a JSON object");

  const ownHost = new URL(publicBase(event)).hostname;
  const dest = checkDestination(body.url, [ownHost, event.requestContext.domainName]);
  if (!dest.ok) return error(400, dest.reason);

  const alias = body.alias == null || body.alias === "" ? undefined : String(body.alias);
  if (alias !== undefined && !isValidAlias(alias)) {
    return error(400, "alias must be 3–32 letters, digits, '-' or '_', and not a reserved word");
  }

  const days = Number(body.expiresInDays ?? 0);
  if (!EXPIRY_CHOICES.includes(days)) return error(400, `expiresInDays must be one of ${EXPIRY_CHOICES.join(", ")}`);

  // Rate limit before writing anything. API Gateway throttling caps total traffic;
  // this caps what a single visitor can create per day.
  const now = Date.now();
  if (!(await withinDailyLimit(event.requestContext.http.sourceIp, now))) {
    return error(429, `daily limit of ${DAILY_LIMIT} new links reached, try again tomorrow`, { "retry-after": "3600" });
  }

  const nowSec = Math.floor(now / 1000);
  const expiresAt = days ? nowSec + days * DAY : undefined;
  const token = newToken();
  const base: Omit<LinkItem, "PK" | "code"> = {
    SK: "META",
    url: dest.url,
    createdAt: new Date(now).toISOString(),
    expiresAt,
    tokenHash: hashToken(token),
    clicks: 0,
    // keep expired links around for a month so their owner still sees the stats, then let TTL delete them
    ttl: expiresAt ? expiresAt + 30 * DAY : undefined,
  };

  // An alias gets one attempt; a random code retries on the (very unlikely) collision.
  const attempts = alias ? [alias] : Array.from({ length: MAX_ATTEMPTS }, () => newCode());
  for (const code of attempts) {
    try {
      await ddb.send(
        new PutCommand({
          TableName: TABLE,
          Item: { ...base, ...linkKey(code), code },
          ConditionExpression: "attribute_not_exists(PK)",
        }),
      );
      return json(201, {
        code,
        shortUrl: `${publicBase(event)}/${code}`,
        url: dest.url,
        createdAt: base.createdAt,
        expiresAt: expiresAt ? new Date(expiresAt * 1000).toISOString() : null,
        manageToken: token,
      });
    } catch (err) {
      if ((err as Error)?.name !== "ConditionalCheckFailedException") throw err;
      if (alias) return error(409, "that alias is already taken");
    }
  }
  return error(503, "could not allocate a short code, please retry");
}

/** Atomically counts this visitor's links for today. */
async function withinDailyLimit(ip: string, now: number): Promise<boolean> {
  const day = dayOf(now);
  const endOfDay = Math.floor(Date.parse(day + "T00:00:00Z") / 1000) + DAY;
  const res = await ddb.send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { PK: `IP#${hashIp(ip)}`, SK: `Q#${day}` },
      UpdateExpression: "ADD n :one SET #ttl = :ttl",
      ExpressionAttributeNames: { "#ttl": "ttl" },
      ExpressionAttributeValues: { ":one": 1, ":ttl": endOfDay + DAY },
      ReturnValues: "UPDATED_NEW",
    }),
  );
  return Number(res.Attributes?.n ?? 0) <= DAILY_LIMIT;
}
