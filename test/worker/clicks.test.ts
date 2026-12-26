import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { countClick, createLink } from "../../src/links.ts";
import { utcDay } from "../../src/validate.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
let owner: { Cookie: string };
before(async () => {
  app = await startApp();
  owner = await app.signIn();
});
beforeEach(async () => void (await app.DB.batch([app.DB.prepare("DELETE FROM clicks"), app.DB.prepare("DELETE FROM links")])));
after(() => app.close());

const DESTINATION = "https://example.org/";
/** What a browser sends when somebody opens a link. */
const BROWSER = { "Sec-Fetch-Dest": "document" };

async function make(slug: string): Promise<number> {
  return (await createLink(app.DB, { slug, destination: DESTINATION })) ?? assert.fail(`${slug} is taken`);
}
const total = () => app.DB.prepare("SELECT coalesce(sum(count), 0) AS n FROM clicks").first<number>("n");
const open = async (path: string) => (await app.visit(path, { headers: owner })).text();
const daysAgo = (days: number) => utcDay(new Date(Date.now() - days * 86_400_000));

/** Visits a link as a browser does, and waits until the click is counted. That happens after the answer. */
async function click(slug: string): Promise<void> {
  const before = await total();
  assert.equal((await app.visit(`/${slug}`, { headers: BROWSER })).status, 302);
  for (let tries = 0; (await total()) === before; tries++) {
    assert.ok(tries < 100, "the click wasn't counted");
    await setTimeout(50);
  }
}

test("only opening a link in a browser counts, and each visit counts once", async () => {
  const id = await make("guide");
  await app.DB.prepare("INSERT INTO links (slug, destination, enabled, created_at) VALUES ('disabled', ?, 0, 0), ('circular', ?, 1, 0)")
    .bind(DESTINATION, `${app.origin}/guide`).run();
  const others: [string, string, Record<string, string>][] = [
    ["GET", "/guide", {}], // a script, curl, most bots and link previews
    ["HEAD", "/guide", BROWSER],
    ["GET", "/guide", { "Sec-Fetch-Dest": "image" }],
    ["GET", "/guide", { "Sec-Fetch-Dest": "script" }],
    ["GET", "/guide", { "Sec-Fetch-Dest": "iframe" }],
    ["GET", "/guide", { "Sec-Fetch-Dest": "empty" }],
    ["GET", "/guide", { ...BROWSER, "Sec-Purpose": "prefetch" }],
    ["GET", "/guide", { ...BROWSER, "Sec-Purpose": "prefetch;prerender" }],
    ["GET", "/disabled", BROWSER],
    ["GET", "/circular", BROWSER],
    ["GET", "/no-such-link", BROWSER],
  ];
  for (const [method, path, headers] of others) await app.visit(path, { method, headers });

  const day = utcDay();
  for (const path of ["guide", "Guide/", "guide?from=mail"]) await click(path);
  assert.equal(await total(), 3);
  if (utcDay() === day) { // unless midnight passed in between
    const { results } = await app.DB.prepare("SELECT * FROM clicks").all();
    assert.deepEqual(results, [{ link_id: id, day, count: 3 }]);
  }
});

test("a click writes exactly one row, and clicks at the same moment all count", async () => {
  const id = await make("guide");
  for (const day of ["2026-12-25", "2026-12-25", "2026-12-26"]) {
    assert.equal((await countClick(app.DB, id, day)).meta.rows_written, 1, day);
  }
  await Promise.all([1, 2, 3].map(() => countClick(app.DB, id, "2026-12-27")));
  const { results } = await app.DB.prepare("SELECT day, count FROM clicks ORDER BY day").all();
  assert.deepEqual(results, [{ day: "2026-12-25", count: 2 }, { day: "2026-12-26", count: 1 }, { day: "2026-12-27", count: 3 }]);
});

test("with a broken counter, the link still works and the log says why", async () => {
  await make("guide");
  await app.DB.prepare("ALTER TABLE clicks RENAME TO hidden").run();
  app.server.clearLogs();
  const response = await app.visit("/guide", { headers: BROWSER });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("Location"), DESTINATION);
  for (let tries = 0; app.server.getLogs().length === 0 && tries < 100; tries++) await setTimeout(50);
  assert.match(app.server.getLogs()[0]?.message ?? "", /^shrtnr-error D1_ERROR: no such table: clicks/);
  // The dashboard does need the table.
  assert.match(await open("/admin"), /npm run deploy/);
  await app.DB.prepare("ALTER TABLE hidden RENAME TO clicks").run();
});

test("the dashboard shows all clicks, and those of the last 30 days per day", async () => {
  const [guide] = [await make("guide"), await make("unused")];
  const insert = app.DB.prepare("INSERT INTO clicks (link_id, day, count) VALUES (?, ?, ?)");
  const [today, first, older] = [daysAgo(0), daysAgo(29), daysAgo(30)];
  await app.DB.batch([insert.bind(guide, today, 12), insert.bind(guide, first, 1), insert.bind(guide, older, 1200)]);

  const numbers = [...(await open("/admin")).matchAll(/<td class="number">([^<]*)<\/td>/g)].map((match) => match[1]);
  assert.deepEqual(numbers, ["0", "1,213"]);

  const page = await open(`/admin/links/${guide}`);
  if (daysAgo(0) !== today) return; // midnight passed in between
  assert.match(page, /<p>1,213 in total, 13 in the last 30 days\.<\/p>/);
  assert.equal(page.match(/<g>/g)?.length, 30);
  for (const part of [
    // The highest number, the first and the last day, and their columns. The one for a single click still shows.
    "<span>12</span>",
    `<title>${first}: 1</title><rect x="0" width="1" height="100"/>\n<rect x="0.1" y="91" `,
    `<title>${today}: 12</title><rect x="29" width="1" height="100"/>\n<rect x="29.1" y="0" `,
    `<span>${first}</span><span>${today}</span>`,
    `<ul><li>${today}: 12</li><li>${first}: 1</li></ul>`,
  ]) assert.ok(page.includes(part), part);
  assert.doesNotMatch(page, /Counting is switched off/);

  const unused = await open(`/admin/links/${guide + 1}`);
  assert.match(unused, /<p>0 in total, 0 in the last 30 days\.<\/p>/);
  assert.doesNotMatch(unused, /<svg/);
});

test("deleting a link deletes its clicks, and only those", async () => {
  const [guide, menu] = [await make("guide"), await make("menu")];
  for (const id of [guide, guide, menu]) await countClick(app.DB, id, "2026-12-25");
  assert.equal((await app.visit(`/admin/links/${guide}/delete`, { form: {}, headers: owner })).status, 303);
  const { results } = await app.DB.prepare("SELECT * FROM clicks").all();
  assert.deepEqual(results, [{ link_id: menu, day: "2026-12-25", count: 1 }]);
  // If a link can't be deleted, its clicks stay too.
  await app.DB.prepare("CREATE TRIGGER locked BEFORE DELETE ON links BEGIN SELECT RAISE(FAIL, 'locked'); END").run();
  assert.equal((await app.visit(`/admin/links/${menu}/delete`, { form: {}, headers: owner })).status, 503);
  await app.DB.prepare("DROP TRIGGER locked").run();
  assert.equal(await total(), 1);
  // A visit that began before the deletion can't leave anything behind either.
  await assert.rejects(countClick(app.DB, guide), /FOREIGN KEY/);
});

test("counting can be switched off. Links work, nothing is written, and earlier numbers stay", async () => {
  const id = await make("guide");
  await click("guide");
  await app.setSecrets({ COUNT_CLICKS: "off" });
  assert.equal((await app.visit("/guide", { headers: BROWSER })).status, 302);
  for (const path of ["/admin", `/admin/links/${id}`]) assert.match(await open(path), /Counting is switched off/, path);
  assert.match(await open(`/admin/links/${id}`), /<p>1 in total/);

  await app.setSecrets({});
  await click("guide");
  assert.equal(await total(), 2, "the visit in between wasn't counted");
});
