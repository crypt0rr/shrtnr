import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createLink, getLink, updateLink } from "../../src/links.ts";
import { utcDay } from "../../src/validate.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
let owner: { Cookie: string };
before(async () => {
  app = await startApp();
  owner = await app.signIn();
});
beforeEach(async () => void (await app.DB.prepare("DELETE FROM links").run()));
after(() => app.close());

const OLD = "https://example.org/old";
const NEW = "https://example.org/new";
const YESTERDAY = utcDay(new Date(Date.now() - 86_400_000));

/** Saves a link without the form and returns its number. */
async function make(slug: string): Promise<number> {
  return (await createLink(app.DB, { slug, destination: OLD })) ?? assert.fail(`${slug} is taken`);
}
/** Sends the form of the manage page. A field with undefined is left out, as a browser does with an empty checkbox. */
function edit(id: number, changes: Record<string, string | undefined> = {}): Promise<Response> {
  const fields = { version: "1", destination: NEW, expires: "", enabled: "on", ...changes };
  const form = Object.entries(fields).filter((field): field is [string, string] => field[1] !== undefined);
  return app.visit(`/admin/links/${id}`, { form: Object.fromEntries(form), headers: owner });
}
const remove = (id: number) => app.visit(`/admin/links/${id}/delete`, { form: {}, headers: owner });
const open = async (path: string) => (await app.visit(path, { headers: owner })).text();
/** Where a short link leads, or the status if it doesn't lead anywhere. */
async function follow(slug: string) {
  const response = await app.visit(`/${slug}`);
  return response.headers.get("Location") ?? response.status;
}

test("a changed destination applies to the next visit", async () => {
  const today = utcDay();
  const id = await make("guide");
  assert.equal(await follow("guide"), OLD);
  const response = await edit(id);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), `/admin/links/${id}?saved`);
  assert.equal(await follow("guide"), NEW);

  const page = await open(`/admin/links/${id}?saved`);
  assert.match(page, /<title>Saved: guide.*Saved\./s);
  assert.match(page, new RegExp(`Active\\. No expiry date\\. Created on (${today}|${utcDay()})\\.`));
  assert.ok(page.includes(`name="destination" value="${NEW}"`));
});

test("a disabled link stops at once, and works again after enabling it", async () => {
  const id = await make("guide");
  await edit(id, { enabled: undefined });
  assert.equal(await follow("guide"), 404);
  assert.match(await open(`/admin/links/${id}`), /Disabled\..*name="enabled" aria-describedby="enabled-hint" >/s);
  assert.match(await open("/admin"), /<td>Disabled<\/td>/);
  await edit(id, { version: "2" });
  assert.equal(await follow("guide"), NEW);
});

test("a link works on its last day and not on the next", async () => {
  const today = utcDay();
  const id = await make("guide");
  await edit(id, { expires: today });
  const [onTheLastDay, list] = [await follow("guide"), await open("/admin")];
  if (utcDay() === today) { // unless midnight passed in between
    assert.equal(onTheLastDay, NEW);
    assert.match(list, /<td>Active<\/td>/);
  }
  assert.equal((await edit(id, { version: "2", expires: YESTERDAY })).status, 303);
  assert.equal(await follow("guide"), 404);
  assert.match(await open("/admin"), /<td>Expired<\/td>/);
  assert.ok((await open(`/admin/links/${id}`)).includes(`Expired. Last day: ${YESTERDAY}. Created on `));
  await edit(id, { version: "3" }); // takes the date away
  assert.equal(await follow("guide"), NEW);
});

test("disabled, expired, deleted and unknown links look the same to visitors", async () => {
  await edit(await make("disabled"), { enabled: undefined });
  await edit(await make("expired"), { expires: YESTERDAY });
  await remove(await make("deleted"));
  const [unknown, ...others] = await Promise.all(["unknown", "disabled", "expired", "deleted"].map(async (slug) => {
    const response = await app.visit(`/${slug}`);
    const headers = [...response.headers].filter(([name]) => !["connection", "date", "keep-alive"].includes(name));
    return { status: response.status, headers, body: await response.text() };
  }));
  assert.equal(unknown?.status, 404);
  for (const other of others) assert.deepEqual(other, unknown);
});

test("a new link can have a last day, but not one that is over", async () => {
  const create = (expires: string, slug = "guide") =>
    app.visit("/admin/links", { form: { destination: NEW, slug, expires }, headers: owner });
  for (const expires of [YESTERDAY, "2027-02-30", "soon"]) {
    const response = await create(expires);
    assert.equal(response.status, 400, expires);
    const page = await response.text();
    assert.match(page, new RegExp(`<details open>.*name="expires" value="${expires}"[^>]* autofocus aria-invalid="true"`, "s"));
  }
  assert.equal(await follow("guide"), 404);
  assert.match(await (await create("2099-12-31", "-")).text(), /name="expires" value="2099-12-31"/); // the slug is wrong
  for (const slug of ["guide", ""]) {
    assert.equal((await create("2099-12-31", slug)).status, 303);
    assert.equal(await app.DB.prepare("SELECT expires_on FROM links ORDER BY id DESC").first("expires_on"), "2099-12-31");
  }
});

test("a page that was opened before a change can't undo that change", async () => {
  const id = await make("guide");
  await edit(id, { enabled: undefined }); // on the phone
  const current = await getLink(app.DB, id);
  for (const version of ["1", "3", "", undefined]) {
    const response = await edit(id, { version, destination: "https://example.org/old-tab" });
    assert.equal(response.status, 409, `version ${version}`);
    const page = await response.text();
    assert.match(page, /<title>Not saved: guide.*Nothing was saved/s);
    assert.ok(page.includes(`name="version" value="2"`) && page.includes(`name="destination" value="${NEW}"`));
    assert.doesNotMatch(page, /old-tab| checked/);
  }
  assert.equal((await edit(id, { destination: "typo" })).status, 409, "also with a mistake in it");
  assert.deepEqual(await getLink(app.DB, id), current);
});

test("of three simultaneous edits, one is saved and the others are refused", async () => {
  const id = await make("guide");
  const destinations = [1, 2, 3].map((n) => `https://example.org/${n}`);
  // Not over HTTP, because there the first request is usually done before the others start.
  const save = (destination: string) => updateLink(app.DB, { id, version: 1, destination, expires_on: null, enabled: true });
  const saved = await Promise.all(destinations.map(save));
  assert.deepEqual(saved.toSorted(), [false, false, true]);
  assert.equal(await follow("guide"), destinations[saved.indexOf(true)]);
});

test("mistakes in an edit keep the form as it was sent, and change nothing", async () => {
  const id = await make("guide");
  const before = await getLink(app.DB, id);
  const response = await edit(id, { destination: "example.org", expires: "soon", enabled: undefined });
  assert.equal(response.status, 400);
  const page = await response.text();
  assert.match(page, /<title>Not saved: guide.*name="destination" value="example\.org"[^>]* autofocus aria-invalid="true"/s);
  assert.match(page, /name="expires" value="soon"[^>]* aria-invalid="true"/);
  assert.equal(page.match(/autofocus/g)?.length, 1);
  assert.doesNotMatch(page, / checked/);
  assert.equal((await edit(id, { destination: `${app.origin}/guide` })).status, 400, "a link to the shortener itself");
  assert.deepEqual(await getLink(app.DB, id), before);
});

test("a deleted link is gone, and its slug is free for a new link with a new number", async () => {
  const id = await make("guide");
  const response = await remove(id);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/admin?deleted");
  assert.match(await open("/admin?deleted"), /<title>Deleted.*<p class="card">Deleted\.<\/p>/s);
  assert.equal(await follow("guide"), 404);

  const next = await make("guide");
  assert.ok(next > id);
  // Whatever an old tab still sends can't reach the new link.
  assert.equal((await edit(id)).status, 404);
  assert.equal((await remove(id)).status, 404);
  assert.equal((await app.visit(`/admin/links/${id}`, { headers: owner })).status, 404);
  assert.equal(await follow("guide"), OLD);
});

test("the error for a taken slug leads to the link that has it", async () => {
  const id = await make("guide");
  const response = await app.visit("/admin/links", { form: { destination: NEW, slug: "Guide", expires: "2099-12-31" }, headers: owner });
  assert.equal(response.status, 409);
  const page = await response.text();
  assert.ok(page.includes(`value="${NEW}"`) && page.includes('value="2099-12-31"'), "still filled in");
  assert.match(page, new RegExp(`id="slug-error"[^>]*><a href="/admin/links/${id}">guide</a> already exists`));
});

test("a form that is too large changes nothing", async () => {
  const id = await make("guide");
  const destination = `${NEW}?${"x".repeat(32 * 1024)}`;
  assert.equal((await edit(id, { destination })).status, 413);
  assert.equal((await app.visit("/admin/links", { form: { destination }, headers: owner })).status, 413);
  assert.equal(await follow("guide"), OLD);
});
