import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import worker, { type Env } from "../../src/index.ts";
import { isCounting } from "../../src/redirect.ts";

test("clicks are counted unless COUNT_CLICKS is something else than on", () => {
  const counting = (COUNT_CLICKS?: string) => isCounting({ COUNT_CLICKS } as Env);
  assert.equal(counting(), true);
  assert.equal(counting("on"), true);
  for (const value of ["off", "", "no", "0", "ON"]) assert.equal(counting(value), false, value);
});

test("a click is counted after the visitor has been sent on. If that fails, it isn't tried again and the log stays private", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const order: string[] = [];
  const later: Promise<unknown>[] = [];
  const statement = {
    bind: () => statement,
    first: async () => ({ id: 1, destination: "https://example.org/" }),
    run: async () => {
      order.push(await setTimeout(50, "counting"));
      throw new Error("D1_ERROR: too slow");
    },
  };
  const env = { DB: { prepare: () => statement } } as unknown as Env;
  const ctx = { waitUntil: (work: Promise<unknown>) => later.push(work) } as unknown as ExecutionContext;
  const { status } = await worker.fetch(new Request("http://localhost/guide", { headers: { "Sec-Fetch-Dest": "document" } }), env, ctx);
  order.push(`sent on with ${status}`);
  await Promise.all(later);
  assert.deepEqual(order, ["sent on with 302", "counting"]);
  assert.deepEqual(log.mock.calls.map((call) => call.arguments), [["shrtnr-error", "D1_ERROR: too slow"]]);
});
