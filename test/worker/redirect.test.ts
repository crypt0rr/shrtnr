import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createLink } from "../../src/links.ts";
import { utcDay } from "../../src/validate.ts";
import { type App, startApp } from "../harness.ts";

const DESTINATION = "https://example.org/guide?lang=en#install";
let app: App;
before(async () => {
  app = await startApp();
  await createLink(app.DB, "guide", DESTINATION);
});
after(() => app.close());

test("a short link leads to exactly the saved address, whatever the visitor adds", async () => {
  for (const path of ["/guide", "/guide?lang=fr", "/guide/", "/Guide", "/GUIDE/?a#b"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await app.visit(path, { method });
      assert.equal(response.status, 302, `${method} ${path}`);
      assert.equal(response.headers.get("Location"), DESTINATION, `${method} ${path}`);
      assert.equal(response.headers.get("Cache-Control"), "no-store");
    }
  }
});

test("a short link only accepts GET and HEAD", async () => {
  for (const path of ["/guide", "/no-such-link"]) {
    const response = await app.visit(path, { form: {} });
    assert.equal(response.status, 405, path);
    assert.equal(response.headers.get("Allow"), "GET, HEAD");
  }
  assert.equal((await app.visit("/a/b", { form: {} })).status, 404);
});

test("links that don't work all look the same, and never show the destination", async () => {
  const insert = app.DB.prepare(
    "INSERT INTO links (slug, destination, enabled, expires_on, created_at) VALUES (?, ?, ?, ?, 0)",
  );
  const yesterday = utcDay(new Date(Date.now() - 86_400_000));
  await app.DB.batch([
    insert.bind("disabled", DESTINATION, 0, null),
    insert.bind("expired", DESTINATION, 1, yesterday),
    insert.bind("circular", `${app.origin.replace(/:\d+$/, ".:1")}/guide`, 1, null),
  ]);
  const describe = async (path: string) => {
    const response = await app.visit(path);
    const headers = [...response.headers].filter(([name]) => !["connection", "date", "keep-alive"].includes(name));
    return { status: response.status, headers, body: await response.text() };
  };
  const unknown = await describe("/unknown");
  assert.equal(unknown.status, 404);
  for (const path of ["/disabled", "/expired", "/circular", "/guide/x", "/guide//", "/gui%64e", "/a.b", "/" + "a".repeat(65)]) {
    assert.deepEqual(await describe(path), unknown, path);
  }
});

test("a link still works on its last day", async () => {
  const today = utcDay();
  await app.DB.prepare("UPDATE links SET expires_on = ? WHERE slug = 'guide'").bind(today).run();
  const { status } = await app.visit("/guide");
  if (utcDay() === today) assert.equal(status, 302); // unless midnight passed in between
});

test("without storage, no link looks as if it were gone", async () => {
  await app.DB.prepare("ALTER TABLE links RENAME TO hidden").run();
  app.server.clearLogs();
  for (const path of ["/guide", "/no-such-link"]) {
    const response = await app.visit(path);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("Retry-After"), "60");
    assert.doesNotMatch(await response.text(), /npm run|doesn’t work/); // nothing for visitors to run
  }
  const logs = app.server.getLogs().map(({ message }) => message);
  assert.deepEqual(logs, Array(2).fill("shrtnr-error D1_ERROR: no such table: links: SQLITE_ERROR")); // and nothing about the visit
  assert.equal((await app.visit("/a.b")).status, 404, "this can't be a slug, so it needs no storage");
  await app.DB.prepare("ALTER TABLE hidden RENAME TO links").run();
});
