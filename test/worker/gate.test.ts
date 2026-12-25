import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { routes } from "../../src/admin.ts";
import { startSession } from "../../src/auth.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
before(async () => void (app = await startApp()));
after(() => app.close());

const guarded = routes.filter((route) => route.path !== "/admin/sign-in");
const everything = async () => {
  const tables = await app.DB.batch(["links", "sessions"].map((table) => app.DB.prepare(`SELECT * FROM ${table}`)));
  return tables.map((table) => table.results);
};

/** Cookies that must not open anything. */
async function uselessCookies(): Promise<Record<string, string>> {
  const expired = await app.signIn();
  await app.DB.prepare("UPDATE sessions SET expires_at = unixepoch()").run();
  const signedOut = await app.signIn();
  await app.visit("/admin/sign-out", { form: {}, headers: signedOut });
  return {
    "no cookie": "",
    "an empty cookie": "__Host-session=",
    "a forged cookie": `__Host-session=${"A".repeat(43)}`,
    "an expired session": expired.Cookie,
    "a session that was signed out": signedOut.Cookie,
    "a session from before a key change": (await startSession(app.DB, "k".repeat(43))).split(";")[0] ?? "",
  };
}

test("without a valid session, every route answers with the sign-in form and changes nothing", async () => {
  assert.equal(guarded.length, routes.length - 1);
  const cookies = await uselessCookies();
  const before = await everything();
  const unknown = ["/admin/nope", "/admin/links/1/nope", "/admin/_headers"].map((path) => ({ method: "GET", path }));
  for (const [name, Cookie] of Object.entries(cookies)) {
    for (const { method, path } of [...guarded, ...unknown, { method: "PUT", path: "/admin" }]) {
      const form = method === "POST" ? {} : undefined;
      const response = await app.visit(path, { method, form, headers: { Cookie } });
      assert.equal(response.status, 401, `${method} ${path} with ${name}`);
      assert.match(await response.text(), /action="\/admin\/sign-in"/);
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
