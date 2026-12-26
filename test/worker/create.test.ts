import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createLink, createRandomLink } from "../../src/links.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
let owner: { Cookie: string };
before(async () => {
  app = await startApp();
  owner = await app.signIn();
});
beforeEach(async () => void (await app.DB.prepare("DELETE FROM links").run()));
after(() => app.close());

const create = (destination: string, slug = "") =>
  app.visit("/admin/links", { form: { destination, slug }, headers: owner });
const saved = async () => (await app.DB.prepare("SELECT slug, destination FROM links ORDER BY id").all()).results;

test("a pasted address becomes a short link, which the dashboard then shows and focuses", async () => {
  const response = await create("https://example.org/guide?lang=en#install", "Guide");
  assert.equal(response.status, 303);
  assert.match(response.headers.get("Location") ?? "", /^\/admin\?new=\d+$/);
  assert.deepEqual(await saved(), [{ slug: "guide", destination: "https://example.org/guide?lang=en#install" }]);

  const page = await (await app.visit(response.headers.get("Location") ?? "", { headers: owner })).text();
  assert.ok(page.includes(`<a href="${app.origin}/guide" class="short" autofocus>${app.origin}/guide</a>`));
  assert.equal(page.match(/autofocus/g)?.length, 1);
});

test("without a custom slug, the link gets eight random characters", async () => {
  await create("https://example.org/");
  await create("https://example.org/");
  const slugs = (await saved()).map((link) => String(link.slug));
  assert.ok(slugs.every((slug) => /^[2-9a-km-np-z]{8}$/.test(slug)), slugs.join());
  assert.equal(new Set(slugs).size, 2);
});

test("of three simultaneous claims of one slug, one wins and the others change nothing", async () => {
  const destinations = [1, 2, 3].map((n) => `https://example.org/${n}`);
  const responses = await Promise.all(destinations.map((destination) => create(destination, "guide")));
  assert.deepEqual(responses.map((response) => response.status).sort(), [303, 409, 409]);
  const winner = destinations[responses.findIndex((response) => response.status === 303)];
  assert.deepEqual(await saved(), [{ slug: "guide", destination: winner }]);

  const loser = await responses.find((response) => response.status === 409)?.text();
  assert.match(loser ?? "", /id="slug-error".*already exists/);
  assert.ok(loser?.includes(`<a href="${app.origin}/guide">`));
});

test("mistakes keep the form filled in, and the first wrong field gets the focus", async () => {
  const cases = [
    { destination: "example.org", slug: "guide", wrong: ["destination"], focus: "destination" },
    { destination: "https://example.org/", slug: "-", wrong: ["slug"], focus: "slug" },
    { destination: `${"http"}://${new URL(app.origin).host}/x`, slug: "admin", wrong: ["destination", "slug"], focus: "destination" },
  ];
  for (const { destination, slug, wrong, focus } of cases) {
    const response = await create(destination, slug);
    const page = await response.text();
    assert.equal(response.status, 400);
    assert.ok(page.includes(`value="${destination}"`) && page.includes(`value="${slug}"`), "still filled in");
    assert.match(page, /<details open>/, "the slug and its error can be seen");
    assert.deepEqual([...page.matchAll(/<p id="(\w+)-error"/g)].map((match) => match[1]), wrong);
    const inputs = [...page.matchAll(/<input id="(\w+)"[^>]*>/g)];
    assert.deepEqual(inputs.filter(([tag]) => tag.includes("autofocus")).map((match) => match[1]), [focus]);
    const marked = inputs.filter(([tag, name]) => tag.includes(`aria-invalid="true" aria-describedby="${name}-error`));
    assert.deepEqual(marked.map((match) => match[1]), wrong);
  }
  assert.deepEqual(await saved(), []);
});

test("text in a form can't become part of the page", async () => {
  const nasty = `"><script>alert(1)</script>`;
  for (const response of [await create(nasty, nasty), await create(`https://example.org/?q=${nasty}'`)]) {
    const page = response.status === 303
      ? await (await app.visit(response.headers.get("Location") ?? "", { headers: owner })).text()
      : await response.text();
    assert.ok(!page.includes("<script"), page);
  }
});

test("the longest destination fits in the form, whatever it is made of", async () => {
  const start = "https://example.org/?";
  const destination = start + "/".repeat(8192 - start.length); // each slash becomes three bytes
  assert.equal((await create(destination, "a".repeat(64))).status, 303);
  assert.equal((await saved())[0]?.destination, destination);
});

test("a random slug that is taken is tried again, five times at most", async () => {
  await createLink(app.DB, "taken", "https://example.org/first");
  const slugs = ["taken", "taken", "free"];
  await createRandomLink(app.DB, "https://example.org/second", () => slugs.shift() ?? "");
  assert.deepEqual(await saved(), [
    { slug: "taken", destination: "https://example.org/first" },
    { slug: "free", destination: "https://example.org/second" },
  ]);

  let tries = 0;
  await assert.rejects(createRandomLink(app.DB, "https://example.org/", () => (tries++, "taken")));
  assert.equal(tries, 5);
});

test("the number of the new link has to be a number, but the link may be gone", async () => {
  for (const id of ["", "0", "-1", "1.5", "x", "1 OR 1=1", "9".repeat(16)]) {
    assert.equal((await app.visit(`/admin?new=${encodeURIComponent(id)}`, { headers: owner })).status, 400, id);
  }
  assert.equal((await app.visit("/admin?new=999999", { headers: owner })).status, 200);
});
