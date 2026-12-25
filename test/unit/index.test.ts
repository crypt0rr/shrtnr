import assert from "node:assert/strict";
import { test } from "node:test";
import { describe as describeError, httpsAddress } from "../../src/index.ts";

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
