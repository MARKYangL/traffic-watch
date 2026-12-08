import type { APIGatewayProxyEventV2 } from "aws-lambda";

/** Minimal API Gateway HTTP API (payload v2) event. */
export function apiEvent(opts: {
  method?: string;
  path?: string;
  body?: unknown;
  headers?: Record<string, string>;
  pathParameters?: Record<string, string>;
  ip?: string;
} = {}): APIGatewayProxyEventV2 {
  return {
    version: "2.0",
    routeKey: "$default",
    rawPath: opts.path ?? "/",
    rawQueryString: "",
    headers: opts.headers ?? {},
    pathParameters: opts.pathParameters,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
    isBase64Encoded: false,
    requestContext: {
      accountId: "123456789012",
      apiId: "abc123",
      domainName: "abc123.execute-api.us-west-2.amazonaws.com",
      domainPrefix: "abc123",
      http: { method: opts.method ?? "GET", path: opts.path ?? "/", protocol: "HTTP/1.1", sourceIp: opts.ip ?? "203.0.113.7", userAgent: "test" },
      requestId: "req-1",
      routeKey: "$default",
      stage: "$default",
      time: "",
      timeEpoch: 0,
    },
  } as APIGatewayProxyEventV2;
}

export const parse = (r: { body?: string }) => JSON.parse(r.body ?? "null");
