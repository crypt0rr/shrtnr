// Checks a running app from the outside: npm run smoke -- https://go.example.com
import assert from "node:assert/strict";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { text } from "node:stream/consumers";
import { routes } from "../src/admin.ts";

const address = URL.parse(process.argv[2] ?? "");
const isLocal = address?.hostname === "localhost" || address?.hostname === "127.0.0.1";
if (!address || (address.protocol !== "https:" && !isLocal)) {
  console.error("Use: npm run smoke -- https://your-address");
  process.exit(1);
}
const { origin, host } = address;

console.log(`Checking ${origin}\n`);
if (!isLocal) {
  await check("plain http goes to https", async () => {
    const response = await fetch(`http://${host}/smoke?test`, { redirect: "manual" });
    // Any status will do: with "Always Use HTTPS" switched on, Cloudflare answers before the app can.
    assert.equal(response.headers.get("Location"), `${origin}/smoke?test`);
  });
}
const isApp = await check("the dashboard asks to sign in", async () => {
  const response = await visit("/admin");
  assert.equal(response.status, 401);
  assert.match(await response.text(), /action="\/admin\/sign-in"/);
});
await check("static files load", async () => {
  const response = await visit("/admin/style.css");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /^text\/css/);
});
await check("an unknown link gives a 404 page with safe headers", async () => {
  const response = await visit(`/smoke-${Date.now()}`);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.match(response.headers.get("Strict-Transport-Security"), /max-age=/);
});
await check("nobody gets in without signing in", async () => {
  for (const { method, path } of routes.filter((route) => route.path !== "/admin/sign-in")) {
    const response = await visit(path, method === "POST" ? { form: {} } : {});
    assert.equal(response.status, 401, `${method} ${path} answered ${response.status}`);
  }
});

// Another site at this address must not get the key.
const key = isApp ? await askForKey() : "";
if (key) {
  let Cookie = "";
  const signedIn = await check("the owner key signs in", async () => {
    const response = await visit("/admin/sign-in", { form: { key } });
    assert.notEqual(response.status, 401, "the app has another owner key");
    assert.equal(response.status, 303);
    Cookie = response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
    assert.equal((await visit("/admin", { headers: { Cookie } })).status, 200);
  });
  if (signedIn) {
    await check("a link leads to its destination", async () => {
      const destination = "https://example.com/smoke?test=1#ok";
      const saved = await visit("/admin/links", { form: { destination, slug: "smoke-test" }, headers: { Cookie } });
      assert.ok(saved.status === 303 || saved.status === 409, `saving it answered ${saved.status}`); // 409: from an earlier run
      const response = await visit("/smoke-test?test=2");
      assert.equal(response.status, 302);
      assert.equal(response.headers.get("Location"), destination);
    });
    await check("signing out ends the session", async () => {
      assert.equal((await visit("/admin/sign-out", { form: {}, headers: { Cookie } })).status, 303);
      assert.equal((await visit("/admin", { headers: { Cookie } })).status, 401);
    });
  }
} else {
  console.log("skip  everything that needs the owner key");
}

/** Runs one check, prints the result, and makes the script fail in the end if it didn't pass. */
async function check(name, run) {
  try {
    await run();
    console.log(`ok    ${name}`);
    return true;
  } catch (error) {
    const code = error.cause?.code; // why there was no answer, such as ENOTFOUND
    console.log(`FAIL  ${name}: ${error.message}${code ? ` (${code})` : ""}`);
    process.exitCode = 1;
    return false;
  }
}

/** One request, without following redirects. A form gets the Origin header that a browser adds. */
async function visit(path, { form, headers } = {}) {
  const response = await fetch(origin + path, {
    method: form ? "POST" : "GET",
    redirect: "manual",
    headers: { ...(form && { Origin: origin }), ...headers },
    body: form && new URLSearchParams(form),
    signal: AbortSignal.timeout(30_000),
  });
  assert.notEqual(response.status, 503, "the app isn't ready. Open the dashboard in your browser to see what is missing");
  return response;
}

/** Asks for the key without showing it. In CI it comes from standard input. */
async function askForKey() {
  if (!process.stdin.isTTY) return (await text(process.stdin)).trim();
  process.stdout.write("\nOwner key, for the remaining checks. Press Enter to skip them: ");
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const terminal = createInterface({ input: process.stdin, output: silent, terminal: true });
  const answer = await terminal.question("").catch(() => process.exit(1)); // Ctrl+C
  terminal.close();
  console.log("\n");
  return answer.trim();
}
