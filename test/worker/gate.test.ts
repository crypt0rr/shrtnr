import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { routes } from "../../src/admin.ts";
import { findSession, startSession } from "../../src/auth.ts";
import { createLink } from "../../src/links.ts";
import { type App, OWNER_KEY, startApp } from "../harness.ts";

let app: App;
/** Every route that needs a session, with the number of a real link filled in. */
let guarded: { method: string; path: string }[];
before(async () => {
  app = await startApp();
  const id = await createLink(app.DB, { slug: "guide", destination: "https://example.org/" });
  guarded = routes
    .filter((route) => route.path !== "/admin/sign-in")
    .map(({ method, path }) => ({ method, path: path.replace("{id}", String(id)) }));
});
after(() => app.close());

const everything = async () => {
  const tables = await app.DB.batch(["links", "sessions"].map((table) => app.DB.prepare(`SELECT * FROM ${table}`)));
  return tables.map((table) => table.results);
};

/** Cookies that must not open anything. */
async function uselessCookies(): Promise<Record<string, string>> {
  const valid = await app.signIn();
  const signedOut = await app.signIn();
  await app.visit("/admin/sign-out", { form: {}, headers: signedOut });
  const olderKey = await startSession(app.DB, "k".repeat(43));
  const expired = await app.signIn(); // the last one, because signing in deletes sessions that have expired
  const id = await findSession(new Request(app.origin, { headers: expired }), app.DB, OWNER_KEY);
  await app.DB.prepare("UPDATE sessions SET expires_at = unixepoch() WHERE id = ?").bind(id).run();
  return {
    "no cookie": "",
    "an empty cookie": "__Host-session=",
    "a forged cookie": `__Host-session=${"A".repeat(43)}`,
    "an expired session": expired.Cookie,
    "a session that was signed out": signedOut.Cookie,
    "a session from before a key change": olderKey.split(";")[0] ?? "",
    // U+2000 is a kind of space. Browsers let any site next to ours set a cookie with this name.
    "a valid session under a look-alike name": `a=1; \xe2\x80\x80${valid.Cookie}`,
  };
}

test("without a valid session, every route answers with the sign-in form and changes nothing", async () => {
  assert.equal(guarded.length, routes.length - 1);
  const cookies = await uselessCookies();
  const before = await everything();
  const others = ["/admin/sign-in", "/admin/nope", "/admin/links/1/nope", "/admin/_headers"].map((path) => ({ method: "GET", path }));
  for (const [name, Cookie] of Object.entries(cookies)) {
    for (const { method, path } of [...guarded, ...others, { method: "PUT", path: "/admin" }]) {
      const form = method === "POST" ? {} : undefined;
      const response = await app.visit(path, { method, form, headers: { Cookie } });
      assert.equal(response.status, 401, `${method} ${path} with ${name}`);
      const page = await response.text();
      assert.match(page, /action="\/admin\/sign-in"/);
      assert.equal(page.includes("so nothing was saved"), method === "POST", `${method} ${path} with ${name}`);
    }
  }
  assert.deepEqual(await everything(), before);
});

test("with a valid session, a form from another site changes nothing", async () => {
  const { Cookie } = await app.signIn();
  const before = await everything();
  for (const { path } of guarded.filter((route) => route.method === "POST")) {
    for (const Origin of ["https://evil.example", "null", ""]) {
      const response = await app.visit(path, { form: {}, headers: { Cookie, Origin } });
      assert.equal(response.status, 403, `${path} from ${Origin}`);
    }
    const response = await app.visit(path, { method: "POST", headers: { Cookie } });
    assert.equal(response.status, 403, `${path} without an origin`);
  }
  assert.deepEqual(await everything(), before);
});
