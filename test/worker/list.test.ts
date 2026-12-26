import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { createLink } from "../../src/links.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
let owner: { Cookie: string };
before(async () => {
  app = await startApp();
  owner = await app.signIn();
});
beforeEach(async () => void (await app.DB.prepare("DELETE FROM links").run()));
after(() => app.close());

/** Adds links named old-1, old-2 and so on. */
const add = (count: number, prefix: string) =>
  app.DB.prepare(
    `WITH RECURSIVE numbers (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers WHERE n < ?1)
     INSERT INTO links (slug, destination, created_at) SELECT ?2 || n, 'https://example.org/' || n, 0 FROM numbers`,
  ).bind(count, prefix).run();

/** The dashboard at an address such as "?q=guide": the page, the slugs in its list, and where its links lead. */
async function open(query = "") {
  const response = await app.visit(`/admin${query}`, { headers: owner });
  const page = await response.text();
  const linkTo = (text: string) => page.match(`<a href="/admin([^"]*)"[^>]*>${text}</a>`)?.[1]?.replaceAll("&amp;", "&");
  return {
    status: response.status,
    page,
    slugs: [...page.matchAll(/<wbr>([\w-]+)<\/a>/g)].map((match) => match[1]),
    newest: linkTo("Newest links"),
    older: linkTo("Older links"),
  };
}
const search = (text: string) => open(`?q=${encodeURIComponent(text)}`);

test("1,000 links can be paged through without gaps or repeats, also while new ones are added", async () => {
  await add(1000, "old-");
  const seen = [];
  for (let query: string | undefined = ""; query !== undefined && seen.length <= 1000; ) {
    const { slugs, older } = await open(query);
    assert.equal(slugs.length, 25);
    seen.push(...slugs);
    query = older;
    await add(1, `new-${seen.length}-`);
  }
  assert.deepEqual(seen, Array.from({ length: 1000 }, (_, i) => `old-${1000 - i}`));
});

test("a search finds slugs, parts of destinations and whole short links", async () => {
  const saved = {
    guide: "https://example.org/Guide?lang=en#install",
    menu: "https://xn--caf-dma.example/men%C3%BC/our%20food.pdf",
    sale_1: "https://shop.example/100%?who=it",
    "sale-2": "https://shop.example/it's?a_b",
    gift: "https://shop.example/father's%20day?q=mother%27s%20day",
  };
  for (const [slug, destination] of Object.entries(saved)) await createLink(app.DB, { slug, destination });

  const cases: [string, string[]][] = [
    ["uid", ["guide"]],
    ["GUIDE", ["guide"]],
    ["  guide ", ["guide"]],
    ["example.org/gui", ["guide"]],
    ["lang=EN#inst", ["guide"]],
    ["https://example.org/Guide?lang=en#install", ["guide"]],
    [`${app.origin}/guide`, ["guide"]],
    ["https://old-name.workers.dev/Guide/?from=mail", ["guide"]],
    ["go.example.com/guide", ["guide"]],
    ["https://go.example.com/guid", []],
    ["https://go.example.com/", []],
    // Saved addresses are in the URL standard's spelling, but nobody types that.
    ["https://café.example/menü", ["menu"]],
    ["menü", ["menu"]],
    ["men%C3%BC", ["menu"]],
    ["our food", ["menu"]],
    // Characters that mean something to a database
    ["100%", ["sale_1"]],
    ["_", ["sale-2", "sale_1"]],
    ["it's", ["sale-2"]],
    ["father's day", ["gift"]],
    ["mother's day", ["gift"]],
    ["https://shop.example/father's day?q=mother's day", ["gift"]],
    ['"', []],
    ["' OR 1=1 --", []],
    ["*", []],
  ];
  for (const [text, slugs] of cases) assert.deepEqual((await search(text)).slugs, slugs, text);

  const row = /<wbr>guide<\/a>\s*<button[^>]*>Copy.*<div class="destination">https:\/\/example\.org\/Guide\?lang=en#install<\/div>/s;
  assert.match((await search("guide")).page, row);
});

test("a search with many results has pages too", async () => {
  await add(30, "old-");
  await add(30, "other-");
  const first = await search("old-");
  assert.equal(first.slugs.length, 25);
  assert.equal(first.newest, undefined);
  const second = await open(first.older);
  assert.deepEqual(second.slugs, ["old-5", "old-4", "old-3", "old-2", "old-1"]);
  assert.match(second.page, /<input id="q" name="q" value="old-"/);
  assert.equal(second.older, undefined);
  assert.deepEqual((await open(second.newest)).slugs, first.slugs);
});

test("an empty list says why it is empty", async () => {
  const empty = await open();
  assert.match(empty.page, /No links yet\. Paste a URL above to make your first one\./);
  assert.doesNotMatch(empty.page, /role="search"/);

  await add(1, "old-");
  assert.match((await search("nothing")).page, /No links match your search\. <a href="\/admin#links">/);
  const { page, newest } = await open("?before=1");
  assert.match(page, /There are no older links\./);
  assert.equal(newest, "#links");
});

test("a mistake in the form doesn't hide the list", async () => {
  await add(1, "old-");
  const response = await app.visit("/admin/links", { form: { destination: "", slug: "" }, headers: owner });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /<wbr>old-1<\/a>/);
});

test("numbers in the address have to be numbers", async () => {
  for (const name of ["before", "new"]) {
    for (const id of ["", "0", "-1", "1.5", "x", "1 OR 1=1", "9".repeat(16)]) {
      assert.equal((await open(`?${name}=${encodeURIComponent(id)}`)).status, 400, `${name}=${id}`);
    }
    assert.equal((await open(`?${name}=999999`)).status, 200);
  }
});

test("a search can't become part of the page", async () => {
  await add(30, "old-");
  const nasty = `"><script>alert(1)</script>`;
  for (const { page } of [await search(nasty), await open(`?before=5&q=${encodeURIComponent(nasty)}`)]) {
    assert.ok(page.includes("&quot;&gt;&lt;script&gt;alert(1)") && !page.includes("<script>"), page);
  }
});
