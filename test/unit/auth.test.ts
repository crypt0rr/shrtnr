import assert from "node:assert/strict";
import { test } from "node:test";
import { isKey } from "../../src/auth.ts";

test("only a long, URL-safe text counts as an owner key", () => {
  assert.equal(isKey("aZ0_-".repeat(8) + "abc"), true); // 43 characters, like 32 random bytes
  for (const bad of [undefined, "", "a".repeat(42), "a".repeat(42) + "=", "a".repeat(43) + "\n", " " + "a".repeat(43)]) {
    assert.equal(isKey(bad), false, JSON.stringify(bad));
  }
});
