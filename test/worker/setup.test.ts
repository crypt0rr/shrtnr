import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { type App, OWNER_KEY, startApp } from "../harness.ts";

let app: App;
before(async () => void (app = await startApp()));
after(() => app.close());

test("a new owner key ends every session", async () => {
  const headers = await app.signIn();
  assert.equal((await app.visit("/admin", { headers })).status, 200);
  await app.changeKey("n".repeat(43));
  assert.equal((await app.visit("/admin", { headers })).status, 401);
  assert.equal((await app.visit("/admin/sign-in", { form: { key: OWNER_KEY } })).status, 401);
  assert.equal((await app.visit("/admin/sign-in", { form: { key: "n".repeat(43) } })).status, 303);
});

test("without a usable owner key, the dashboard says how to make one and nobody can sign in", async () => {
  await app.DB.prepare("DELETE FROM sessions").run();
  for (const key of ["", "too-short"]) {
    await app.changeKey(key);
    for (const visit of [app.visit("/admin"), app.visit("/admin/sign-in", { form: { key } })]) {
      const response = await visit;
      assert.equal(response.status, 503, key);
      assert.equal(response.headers.get("Retry-After"), "60");
      assert.match(await response.text(), /npm run key/);
    }
    assert.equal((await app.visit("/no-such-link")).status, 404, "short links don't need the key");
  }
  assert.equal(await app.DB.prepare("SELECT count(*) AS n FROM sessions").first("n"), 0);
  await app.changeKey(OWNER_KEY);
});

test("the number of a deleted link is never given to another one", async () => {
  const insert = app.DB.prepare("INSERT INTO links (slug, destination, created_at) VALUES ('a', 'https://example.org/', 0) RETURNING id");
  const first = await insert.first("id");
  await app.DB.prepare("DELETE FROM links").run();
  assert.notEqual(await insert.first("id"), first);
});

test("without tables, the dashboard says how to make them", async () => {
  const headers = await app.signIn();
  await app.DB.prepare("DROP TABLE sessions").run();
  app.server.clearLogs();

  // The sign-in form itself needs no database.
  assert.equal((await app.visit("/admin")).status, 401);

  for (const visit of [app.visit("/admin", { headers }), app.visit("/admin/sign-in", { form: { key: OWNER_KEY } })]) {
    const response = await visit;
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), "60");
    assert.match(await response.text(), /npm run deploy/);
  }
  const logs = app.server.getLogs().map((log) => log.message);
  assert.equal(logs.length, 2);
  for (const log of logs) assert.match(log, /^shrtnr-error D1_ERROR: no such table: sessions/);
});
