import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { after, before, test } from "node:test";
import { createLink } from "../../src/links.ts";
import { type App, OWNER_KEY, startApp } from "../harness.ts";

let app: App;
before(async () => void (app = await startApp()));
after(() => app.close());

async function smoke(address: string, key = "") {
  const script = spawn(process.execPath, ["scripts/smoke.mjs", address]);
  script.stdin.end(key);
  const [output, errors, code] = await Promise.all([
    text(script.stdout),
    text(script.stderr),
    new Promise((resolve) => script.on("close", resolve)),
  ]);
  return { code, output, errors };
}

const links = async () => (await app.DB.prepare("SELECT slug, destination FROM links").all()).results;

test("the smoke test passes on a working app and cleans up after itself", async () => {
  await createLink(app.DB, { slug: "smoke-test", destination: "https://example.com/smoke?test=1#ok" }); // left by an earlier run
  const { code, output } = await smoke(app.origin, OWNER_KEY + "\n");
  assert.equal(code, 0, output);
  assert.doesNotMatch(output, /FAIL|skip/);
  assert.ok(!output.includes(OWNER_KEY));
  assert.deepEqual(await links(), []);
  assert.equal(await app.DB.prepare("SELECT count(*) AS n FROM sessions").first("n"), 0);
});

test("with counting switched off, it says so and checks everything else", async () => {
  await app.setSecrets({ COUNT_CLICKS: "off" });
  const { code, output } = await smoke(app.origin, OWNER_KEY);
  await app.setSecrets({});
  assert.equal(code, 0, output);
  assert.match(output, /skip {2}counting a click, because that is switched off\nok {4}a link can be made/);
});

test("it notices that clicks aren't counted", async () => {
  await app.DB.prepare("CREATE TRIGGER broken BEFORE INSERT ON clicks BEGIN SELECT RAISE(FAIL, 'broken'); END").run();
  const { code, output } = await smoke(app.origin, OWNER_KEY);
  await app.DB.prepare("DROP TRIGGER broken").run();
  assert.equal(code, 1);
  assert.match(output, /FAIL {2}a link can be made.*: a click wasn't counted/);
  assert.deepEqual(await links(), []);
});

test("it never touches a link of the owner", async () => {
  const mine = { slug: "smoke-test", destination: "https://example.org/mine" };
  await createLink(app.DB, mine);
  const { code, output } = await smoke(app.origin, OWNER_KEY);
  assert.equal(code, 1);
  assert.match(output, /FAIL .*there is a link called smoke-test that isn't from this check/);
  assert.deepEqual(await links(), [mine]);
});

test("without the key it says what it skipped", async () => {
  const { code, output } = await smoke(`${app.origin}/admin`);
  assert.equal(code, 0, output);
  assert.match(output, /skip {2}everything that needs the owner key/);
});

test("it fails with a wrong key, and never sends the key over plain http", async () => {
  const { code, output } = await smoke(app.origin, "wrong");
  assert.equal(code, 1);
  assert.match(output, /FAIL {2}the owner key signs in: the app has another owner key/);

  const refused = await smoke("http://go.example.com", OWNER_KEY);
  assert.equal(refused.code, 1);
  assert.match(refused.errors, /Use: npm run smoke/);
});

test("another site at the address never gets the key", async (t) => {
  const received: string[] = [];
  const site = createServer(async (request, response) => {
    received.push(await text(request));
    response.end("This domain is for sale");
  });
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  t.after(() => site.close());
  const { code, output } = await smoke(`http://127.0.0.1:${(site.address() as AddressInfo).port}`, OWNER_KEY);
  assert.equal(code, 1);
  assert.match(output, /skip {2}everything that needs the owner key/);
  assert.doesNotMatch(received.join(), new RegExp(OWNER_KEY));
});

test("it notices a broken app, and doesn't stop at the first problem", async () => {
  await app.DB.prepare("DROP TABLE links").run();
  const { code, output } = await smoke(app.origin, OWNER_KEY);
  assert.equal(code, 1);
  assert.match(output, /FAIL {2}an unknown link gives a 404.*: the app isn't ready/);
  assert.match(output, /FAIL {2}the owner key signs in/); // the list needs the table too
});
