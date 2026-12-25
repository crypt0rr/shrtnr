import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createLink } from "../../src/links.ts";
import { type App, startApp } from "../harness.ts";

let app: App;
before(async () => void (app = await startApp()));
after(() => app.close());

test("addresses outside the dashboard", async () => {
  const cases: [string, string, number, string | null][] = [
    ["GET", "/", 302, "/admin"],
    ["HEAD", "/", 302, "/admin"],
    ["POST", "/", 405, null],
    ["GET", "/Admin", 302, "/admin"],
    ["GET", "/ADMIN/", 302, "/admin"],
    ["POST", "/Admin", 405, null],
    ["GET", "/no-such-link", 404, null],
    ["GET", "/adminx", 404, null],
    ["GET", "/favicon.ico", 404, null],
    ["GET", "/style.css", 404, null],
  ];
  for (const [method, path, status, location] of cases) {
    const response = await app.visit(path, { method });
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get("Location"), location, `${method} ${path}`);
    assert.equal(response.headers.get("Allow"), status === 405 ? "GET, HEAD" : null, `${method} ${path}`);
  }
});

test("addresses in the dashboard", async () => {
  const headers = await app.signIn();
  assert.equal(await createLink(app.DB, { slug: "guide", destination: "https://example.org/" }), 1);
  const cases: [string, string, number, string | null][] = [
    ["GET", "/admin", 200, null],
    ["GET", "/admin/", 200, null],
    ["HEAD", "/admin", 200, null],
    ["GET", "/admin/sign-in", 302, "/admin"],
    ["GET", "/admin/sign-out", 302, "/admin"],
    ["GET", "/admin/links", 302, "/admin"],
    ["GET", "/admin/links/1", 200, null],
    ["GET", "/admin/links/1/", 200, null],
    ["GET", "/admin/links/1/delete", 302, "/admin"],
    ["GET", "/admin/links/1/nope", 404, null],
    ["GET", "/admin/links/01", 404, null],
    ["GET", "/admin/links/0", 404, null],
    ["GET", "/admin/links/2", 404, null],
    ["GET", "/admin/links/guide", 404, null],
    ["GET", "/admin/nope", 404, null],
    ["PUT", "/admin/nope", 404, null],
  ];
  for (const [method, path, status, location] of cases) {
    const response = await app.visit(path, { method, headers });
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get("Location"), location, `${method} ${path}`);
  }
  const allowed = { "/admin": "GET, HEAD", "/admin/links": "GET, HEAD, POST", "/admin/links/1": "GET, HEAD, POST" };
  for (const [path, allow] of Object.entries(allowed)) {
    const response = await app.visit(path, { method: "DELETE", headers });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("Allow"), allow);
  }
});

test("HEAD gives the headers of GET without the page", async () => {
  for (const path of ["/", "/admin", "/no-such-link"]) {
    const [get, head] = [await app.visit(path), await app.visit(path, { method: "HEAD" })];
    const transport = ["connection", "content-length", "date", "keep-alive", "transfer-encoding"];
    const shown = (response: Response) => [...response.headers].filter(([name]) => !transport.includes(name));
    assert.equal(head.status, get.status, path);
    assert.deepEqual(shown(head), shown(get), path);
    assert.equal(await head.text(), "");
  }
});

test("no response may be stored, and every page is locked down", async () => {
  const headers = await app.signIn();
  for (const [path, signedIn] of [["/", false], ["/no-such-link", false], ["/admin", false], ["/admin", true]] as const) {
    const response = await app.visit(path, signedIn ? { headers } : {});
    assert.equal(response.headers.get("Cache-Control"), "no-store", path);
    if (response.status === 302) continue;
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff", path);
    assert.equal(response.headers.get("Referrer-Policy"), "same-origin", path);
    assert.equal(response.headers.get("Strict-Transport-Security"), "max-age=31536000", path);
    const policy = response.headers.get("Content-Security-Policy") ?? "";
    for (const rule of ["default-src 'none'", "script-src 'self'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"]) {
      assert.ok(policy.includes(rule), `${path}: ${rule}`);
    }
    assert.ok(!policy.includes("unsafe"), path);
  }
});

test("static files are served without the Worker, and only under /admin", async () => {
  const files = { "/admin/app.js": "text/javascript", "/admin/style.css": "text/css", "/admin/icon.svg": "image/svg+xml" };
  for (const [path, type] of Object.entries(files)) {
    const response = await app.visit(path);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get("Content-Type")?.startsWith(type), path);
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.match(response.headers.get("Cache-Control") ?? "", /must-revalidate/);
  }
});

test("plain http on a real address goes to https before anything else", async () => {
  // Straight to the Worker, because the local server in front of it rewrites this redirect.
  const url = "http://go.example.com/admin?q=a%20b";
  const response = await app.server.getWorker().fetch(url, { method: "POST", redirect: "manual" });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("Location"), "https://go.example.com/admin?q=a%20b");
});
