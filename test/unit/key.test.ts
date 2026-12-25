import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { isKey } from "../../src/auth.ts";

/** Runs the script in an empty folder, with a stand-in for Wrangler that notes how it is called. */
function runKey(t: TestContext, { args = [] as string[], failOn = "nothing", vars = "" } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "shrtnr-key-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const read = (name: string) => readFileSync(join(folder, name), "utf8");
  writeFileSync(join(folder, "calls"), "");
  writeFileSync(join(folder, "stored"), "");
  if (vars) writeFileSync(join(folder, ".dev.vars"), vars);
  writeFileSync(
    join(folder, "wrangler"),
    `#!/bin/sh\necho "$*" >> calls\n[ "$2" = ${failOn} ] && exit 1\n[ "$2" = put ] && cat > stored\nexit 0\n`,
    { mode: 0o755 },
  );
  const { status, stdout, stderr } = spawnSync(process.execPath, [resolve("scripts/key.mjs"), ...args], {
    cwd: folder,
    encoding: "utf8",
    env: { ...process.env, PATH: folder + delimiter + process.env.PATH },
  });
  return { status, stderr, read, shown: stdout.match(/^ {2}(\S+)$/m)?.[1] };
}

test("the key that is shown is the key that was stored", (t) => {
  const { status, read, shown } = runKey(t);
  assert.equal(status, 0);
  assert.ok(isKey(shown));
  assert.equal(read("stored"), shown);
  assert.equal(read("calls"), "secret list --format pretty\nsecret put OWNER_KEY\n");
});

test("a key that was not stored is never shown", (t) => {
  for (const [failOn, advice, calls] of [["list", /npm run deploy/, 1], ["put", /not stored/, 2]] as const) {
    const { status, stderr, read, shown } = runKey(t, { failOn });
    assert.equal(status, 1);
    assert.equal(shown, undefined);
    assert.match(stderr, advice);
    assert.equal(read("calls").trim().split("\n").length, calls);
  }
});

test("a local key replaces the old one and leaves other settings alone", (t) => {
  const { status, read, shown } = runKey(t, { args: ["--local"], vars: "COUNT_CLICKS=off\nOWNER_KEY=old\n" });
  assert.equal(status, 0);
  assert.ok(isKey(shown));
  assert.equal(read(".dev.vars"), `COUNT_CLICKS=off\nOWNER_KEY=${shown}\n`);
  assert.equal(read("calls"), "");
});
