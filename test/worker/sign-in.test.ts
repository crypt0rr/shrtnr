import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { type App, cookieOf, OWNER_KEY, startApp } from "../harness.ts";

let app: App;
before(async () => void (app = await startApp()));
after(() => app.close());

const sessions = async () => (await app.DB.prepare("SELECT id, expires_at FROM sessions").all()).results;
const signIn = (key: string, headers?: Record<string, string>) =>
  app.visit("/admin/sign-in", { form: { username: "owner", key }, headers });

test("the owner key opens the dashboard for seven days", async () => {
  const response = await signIn(` ${OWNER_KEY}\n`); // pasted with stray spaces
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/admin");
  assert.match(
    response.headers.get("Set-Cookie") ?? "",
    /^__Host-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800$/,
  );

  const hoursLeft = (Number((await sessions())[0]?.expires_at) - Date.now() / 1000) / 3600;
  assert.ok(hoursLeft > 167 && hoursLeft <= 168, `${hoursLeft} hours`);

  const dashboard = await app.visit("/admin", { headers: { Cookie: cookieOf(response) } });
  assert.equal(dashboard.status, 200);
  assert.match(await dashboard.text(), /<h1>Shorten a link<\/h1>/);
});

test("the database never holds the cookie's value", async () => {
  const { Cookie } = await app.signIn();
  const token = Cookie.replace("__Host-session=", "");
  assert.ok(token.length === 43 && !JSON.stringify(await sessions()).includes(token));
});

test("a wrong or missing key is refused, and what was typed is not repeated", async () => {
  const before = await sessions();
  for (const [key, status] of [["wrong-key", 401], [OWNER_KEY + "x", 401], ["", 400], ["  ", 400]] as const) {
    const response = await signIn(key);
    const page = await response.text();
    assert.equal(response.status, status, key);
    assert.equal(response.headers.get("Set-Cookie"), null);
    assert.match(page, /id="key-error"/);
    assert.ok(!page.includes("wrong-key") && !page.includes(OWNER_KEY));
  }
  assert.equal((await app.visit("/admin/sign-in", { form: {} })).status, 400);
  assert.deepEqual(await sessions(), before);
});

test("a sign-in form from another site, or without an origin, is refused", async () => {
  const before = await sessions();
  for (const Origin of ["https://evil.example", "null", app.origin + ".evil.example", ""]) {
    assert.equal((await signIn(OWNER_KEY, { Origin })).status, 403, Origin);
  }
  const body = new URLSearchParams({ key: OWNER_KEY });
  const response = await fetch(`${app.origin}/admin/sign-in`, { method: "POST", body, redirect: "manual" });
  assert.equal(response.status, 403);
  assert.deepEqual(await sessions(), before);
});

test("a form over 32 KB is refused", async () => {
  assert.equal((await signIn("x".repeat(32 * 1024 - 100))).status, 401);
  assert.equal((await signIn("x".repeat(32 * 1024))).status, 413);

  // In pieces, so without a header that tells the size
  const body = new Blob(["x".repeat(33 * 1024)]).stream();
  const options = { method: "POST", body, duplex: "half", headers: { Origin: app.origin } };
  assert.equal((await fetch(`${app.origin}/admin/sign-in`, options as RequestInit)).status, 413);
});

test("signing out ends the session, also for a copied cookie, but no other one", async () => {
  const headers = await app.signIn();
  const otherBrowser = await app.signIn();
  const response = await app.visit("/admin/sign-out", { form: {}, headers });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/admin");
  assert.match(response.headers.get("Set-Cookie") ?? "", /^__Host-session=; .*Max-Age=0$/);
  assert.equal((await app.visit("/admin", { headers })).status, 401);
  assert.equal((await app.visit("/admin", { headers: otherBrowser })).status, 200);
});

test("signing in removes sessions that have expired, and only those", async () => {
  await app.DB.prepare("DELETE FROM sessions").run();
  const old = await app.signIn();
  await app.DB.prepare("UPDATE sessions SET expires_at = unixepoch() - 1").run();
  const current = await app.signIn();
  await app.signIn();
  assert.equal((await sessions()).length, 2);
  assert.equal((await app.visit("/admin", { headers: old })).status, 401);
  assert.equal((await app.visit("/admin", { headers: current })).status, 200);
});
