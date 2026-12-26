import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("npm run login asks only for permissions that Wrangler knows, and for no more than the app needs", () => {
  const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
  const scopes = scripts.login.split(" --scopes ")[1].split(" ");
  assert.deepEqual(scopes.toSorted(), ["account:read", "d1:write", "user:read", "workers_scripts:write", "workers_tail:read"]);
  const list = execSync("npx wrangler login --scopes-list", { encoding: "utf8" });
  const known = Array.from(list.matchAll(/^│ (\S+)/gm), ([, scope]) => scope);
  for (const scope of scopes) assert.ok(known.includes(scope), `Wrangler has no permission called ${scope}`);
});
