/**
 * GET /{code}  → 302 to the destination
 * GET /        → 302 to the dashboard
 *
 * This is the hot path, so it does the minimum: one GetItem, one SQS message.
 * Analytics are recorded asynchronously by the `clicks` function; if SQS is unavailable
 * the visitor is still redirected, and only the click is lost.
 *
 * 302 (not 301) on purpose: browsers cache 301s forever, so repeat visits would skip
 * the shortener entirely. That would break click counting, expiry and deletion.
 */
import { GetCommand } from "@aws-sdk/lib-dynamodb";
import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { ddb, TABLE, linkKey, type ClickEvent } from "../lib/db.js";
import { isPlausibleCode } from "../lib/codes.js";
import { deviceOf, referrerOf } from "../lib/visitor.js";
import { html, type Event, type Result } from "../lib/http.js";

export const sqs = new SQSClient({});

export async function handler(event: Event): Promise<Result> {
  const code = event.pathParameters?.code ?? "";
  if (!code) {
    const dashboard = process.env.DASHBOARD_URL;
    return dashboard ? { statusCode: 302, headers: { location: dashboard } } : html(200, "hop", "A tiny URL shortener.");
  }
  if (!isPlausibleCode(code)) return notFound();

  const res = await ddb.send(
    new GetCommand({
      TableName: TABLE,
      Key: linkKey(code),
      ProjectionExpression: "#u, expiresAt",
      ExpressionAttributeNames: { "#u": "url" },
    }),
  );
  const link = res.Item as { url: string; expiresAt?: number } | undefined;
  if (!link) return notFound();
  if (link.expiresAt && link.expiresAt * 1000 <= Date.now()) {
    return html(410, "Link expired", "This short link has expired.");
  }

  const click: ClickEvent = {
    code,
    at: Date.now(),
    referrer: referrerOf(event.headers?.referer),
    device: deviceOf(event.headers?.["user-agent"]),
  };
  try {
    await sqs.send(new SendMessageCommand({ QueueUrl: process.env.QUEUE_URL, MessageBody: JSON.stringify(click) }));
  } catch (err) {
    console.error(JSON.stringify({ msg: "click not recorded", code, error: String(err) }));
  }

  return {
    statusCode: 302,
    headers: { location: link.url, "cache-control": "private, max-age=0", "referrer-policy": "unsafe-url" },
  };
}

const notFound = () => html(404, "Link not found", "This short link does not exist or was deleted.");
