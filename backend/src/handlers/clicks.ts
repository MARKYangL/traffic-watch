/**
 * SQS consumer: turns click events into counters.
 *
 * Events arrive in batches (up to 100, or whatever accumulated in 5 seconds). They are
 * aggregated in memory first, so 100 clicks on the same link become a handful of
 * atomic ADD updates instead of 400 writes. This keeps DynamoDB costs flat under bursts.
 *
 * Delivery is at-least-once: if an update fails, the function throws, SQS redelivers the
 * batch, and counters that had already been written may be counted twice. For analytics that
 * trade-off is acceptable; after 3 failed attempts a batch goes to the dead-letter queue and
 * raises an alarm.
 */
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { SQSEvent } from "aws-lambda";
import { ddb, TABLE, linkKey, type ClickEvent } from "../lib/db.js";
import { dayOf } from "../lib/visitor.js";

interface LinkTotals { clicks: number; last: number }

export function aggregate(events: ClickEvent[]) {
  const counters = new Map<string, number>(); // "code\u0000SK" → n
  const totals = new Map<string, LinkTotals>();
  const bump = (key: string) => counters.set(key, (counters.get(key) ?? 0) + 1);
  for (const e of events) {
    bump(`${e.code}\u0000D#${dayOf(e.at)}`);
    bump(`${e.code}\u0000R#${e.referrer}`);
    bump(`${e.code}\u0000V#${e.device}`);
    const t = totals.get(e.code) ?? { clicks: 0, last: 0 };
    t.clicks++;
    t.last = Math.max(t.last, e.at);
    totals.set(e.code, t);
  }
  return { counters, totals };
}

export async function handler(event: SQSEvent): Promise<void> {
  const events: ClickEvent[] = [];
  for (const r of event.Records) {
    try {
      const e = JSON.parse(r.body) as ClickEvent;
      if (e && typeof e.code === "string" && typeof e.at === "number") events.push(e);
    } catch {
      console.warn(JSON.stringify({ msg: "skipping malformed click", messageId: r.messageId }));
    }
  }
  const { counters, totals } = aggregate(events);

  // 1. link totals. The condition skips links deleted in the meantime.
  const alive = new Set<string>();
  await runLimited(
    [...totals].map(([code, t]) => () =>
      ddb
        .send(
          new UpdateCommand({
            TableName: TABLE,
            Key: linkKey(code),
            ConditionExpression: "attribute_exists(PK)",
            UpdateExpression: "ADD clicks :n SET lastClickAt = :last",
            ExpressionAttributeValues: { ":n": t.clicks, ":last": new Date(t.last).toISOString() },
          }),
        )
        .then(() => alive.add(code))
        .catch((err) => { if (err?.name !== "ConditionalCheckFailedException") throw err; }),
    ),
    10,
  );

  // 2. breakdown counters, only for links that still exist (no orphaned rows after a delete)
  const writes = [...counters]
    .map(([key, n]) => [...(key.split("\u0000") as [string, string]), n] as const)
    .filter(([code]) => alive.has(code))
    .map(([code, SK, n]) => () =>
      ddb.send(
        new UpdateCommand({
          TableName: TABLE,
          Key: { PK: `L#${code}`, SK },
          UpdateExpression: "ADD n :n",
          ExpressionAttributeValues: { ":n": n },
        }),
      ),
    );
  await runLimited(writes, 10);

  console.log(JSON.stringify({ msg: "clicks recorded", events: events.length, links: alive.size, writes: alive.size + writes.length }));
}

/** Runs async tasks with at most `limit` in flight. Rejects on the first failure. */
export async function runLimited(tasks: (() => Promise<unknown>)[], limit: number): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) await tasks[next++]!();
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
}
