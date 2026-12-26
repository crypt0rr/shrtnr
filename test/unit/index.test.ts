import assert from "node:assert/strict";
import { test } from "node:test";
import { describeError } from "../../src/errors.ts";
import worker, { httpsAddress } from "../../src/index.ts";

test("plain http goes to https, except on this computer", () => {
  const cases: [string, string | null][] = [
    ["http://go.example.com/guide?a=1", "https://go.example.com/guide?a=1"],
    ["http://go.example.com:8080/admin", "https://go.example.com/admin"],
    ["http://localhost.example.com/", "https://localhost.example.com/"],
    ["https://go.example.com/guide", null],
    ["http://localhost:8787/admin", null],
    ["http://127.0.0.1:8787/admin", null],
  ];
  for (const [from, to] of cases) assert.equal(httpsAddress(new URL(from)), to, from);
});

test("a logged error names the database problem, but never repeats what somebody sent", () => {
  assert.equal(describeError(new Error("D1_ERROR: no such table: links")), "D1_ERROR: no such table: links");

  const logged = describeError(new TypeError("Invalid URL: https://secret.example/"));
  assert.match(logged, /^TypeError at .*index\.test\.ts/);
  assert.doesNotMatch(logged, /secret/);

  assert.equal(describeError("https://secret.example/"), "unknown");
});

test("with the database unavailable, the dashboard says so and the log stays private", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const fail = () => {
    throw new Error("Network lost: https://secret.example/");
  };
  const env = { DB: { prepare: fail } as unknown as D1Database, OWNER_KEY: "k".repeat(43) };
  const headers = { Cookie: `__Host-session=${"A".repeat(43)}` };
  const response = await worker.fetch(new Request("http://localhost/admin", { headers }), env, {} as ExecutionContext);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Retry-After"), "60");
  assert.match(await response.text(), /Storage is unavailable/);
  assert.equal(log.mock.callCount(), 1);
  assert.match(String(log.mock.calls[0]?.arguments), /^shrtnr-error,Error at /);
});
