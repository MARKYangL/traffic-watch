import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";

export type Event = APIGatewayProxyEventV2;
export type Result = APIGatewayProxyStructuredResultV2;

export function json(statusCode: number, body: unknown, headers: Record<string, string> = {}): Result {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
    body: JSON.stringify(body),
  };
}

export const error = (statusCode: number, message: string, headers?: Record<string, string>) =>
  json(statusCode, { error: message }, headers);

/** Parses a JSON body (API Gateway may base64-encode it). Returns null if it is not a JSON object. */
export function parseBody(event: Event): Record<string, unknown> | null {
  if (!event.body) return null;
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** Base URL that short links are built on: a custom domain if configured, else the API's own domain. */
export function publicBase(event: Event): string {
  const configured = process.env.PUBLIC_BASE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return `https://${event.requestContext.domainName}`;
}

export function html(statusCode: number, title: string, message: string): Result {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return {
    statusCode,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    body: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05060a;color:#e8ecf3;font:16px/1.6 system-ui,sans-serif;text-align:center}h1{font-size:28px;margin:0 0 8px}p{color:#9ba4b8;margin:0}</style>
<div><h1>${esc(title)}</h1><p>${esc(message)}</p></div></html>`,
  };
}
