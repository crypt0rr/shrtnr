import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { createLink } from "../../src/links.ts";
import { type App, OWNER_KEY, startApp } from "../harness.ts";

let app: App;
let browser: Browser;
let destination: string;
/** The site that the short links open. The app is on 127.0.0.1, so for a browser this is another host. */
const site = createServer((_request, response) => {
  response.setHeader("Content-Type", "text/html").end("<title>Arrived</title>");
}).listen(0, "localhost");

before(async () => {
  app = await startApp();
  if (!site.listening) await once(site, "listening");
  destination = `http://localhost:${(site.address() as AddressInfo).port}/guide?lang=en#install`;
  // Uses the installed Chrome. CHROME_PATH is for a Chrome or Chromium in another place.
  const executablePath = process.env.CHROME_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  site.close();
  await app?.close();
});

const sizes = { "a desktop": { width: 1280, height: 800 }, "a phone": { width: 360, height: 740 } };
for (const [size, viewport] of Object.entries(sizes)) {
  for (const clipboard of ["allowed", "refused"]) {
    test(`paste, copy and visit with only the keyboard, on ${size}, clipboard ${clipboard}`, async () => {
      const context = await browser.newContext({ viewport, baseURL: app.origin });
      // Granting one permission refuses all others.
      await context.grantPermissions([clipboard === "allowed" ? "clipboard-write" : "geolocation"]);
      const { page, problems } = await signIn(context);
      const { keyboard } = page;

      await keyboard.insertText(destination);
      await keyboard.press("Enter");

      await focused(page, ".card .copy");
      await keyboard.press("Enter");
      if (clipboard === "allowed") {
        await page.locator(".card .copy", { hasText: "Copied" }).waitFor();
        await page.locator(".card [role=status]", { hasText: "Copied" }).waitFor(); // for screen readers
      } else {
        await page.locator(".card .hint[role=status]", { hasText: "Press Ctrl+C or Cmd+C" }).waitFor();
        await keyboard.press("ControlOrMeta+C");
      }

      // The search takes the copied link and finds it.
      await tabTo(page, "#q");
      await keyboard.press("ControlOrMeta+V");
      assert.equal(await page.locator("#q").inputValue(), await page.locator(".card a").textContent());
      await keyboard.press("Enter");
      await page.waitForURL(/\?q=/);
      assert.equal(await page.locator("tbody tr").count(), 1);
      assert.equal(await page.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "fits the screen");

      await tabTo(page, "tbody a");
      await keyboard.press("Enter");
      await page.waitForURL(destination);
      await page.goto("/admin");
      assert.equal(await page.locator("tbody tr:first-child .number").textContent(), "1");
      assert.deepEqual(problems, []);
      await context.close();
    });
  }
}

test("Enter pressed twice makes only one link, also on a slow connection", async () => {
  const context = await browser.newContext({ baseURL: app.origin });
  const { page } = await signIn(context);
  const network = await context.newCDPSession(page);
  await network.send("Network.emulateNetworkConditions", { offline: false, latency: 500, downloadThroughput: -1, uploadThroughput: -1 });
  await page.fill("#destination", "https://example.org/once");
  const saved = app.DB.prepare("SELECT count(*) AS n FROM links WHERE destination = 'https://example.org/once'");
  await page.keyboard.press("Enter");
  for (let tries = 0; tries < 100 && (await saved.first("n")) === 0; tries++); // until only the answer is on its way
  await page.keyboard.press("Enter");
  await focused(page, ".card .copy");
  assert.equal(await saved.first("n"), 1);
  await context.close();
});

test("the same search can be repeated and changed", async () => {
  await createLink(app.DB, { slug: "found", destination });
  const context = await browser.newContext({ baseURL: app.origin });
  const { page } = await signIn(context);
  for (const words of ["found", "found", "other"]) {
    await page.fill("#q", words);
    await page.press("#q", "Enter");
    await page.waitForURL(`/admin?q=${words}#links`);
  }
  await context.close();
});

test("a page that Chrome kept for its Back button is loaded again", async () => {
  const context = await browser.newContext({ baseURL: app.origin });
  const { page } = await signIn(context);
  await createLink(app.DB, { slug: "elsewhere", destination }); // on another device
  // Playwright switches these kept pages off, so this only pretends that Chrome shows one.
  await page.evaluate("dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))");
  await page.locator("tbody .short", { hasText: "elsewhere" }).waitFor();
  await context.close();
});

test("change, stop and delete a link with only the keyboard", async () => {
  const id = await createLink(app.DB, { slug: "flyer", destination: "https://example.org/old" });
  const context = await browser.newContext({ viewport: sizes["a phone"], baseURL: app.origin });
  const { page, problems } = await signIn(context);
  const { keyboard } = page;

  await tabTo(page, `[href="/admin/links/${id}"]`);
  await keyboard.press("Enter");
  await page.waitForURL(`/admin/links/${id}`);
  const remove = page.locator("button.danger");
  assert.equal(await remove.isVisible(), false);

  await tabTo(page, "#destination");
  await keyboard.press("ControlOrMeta+A");
  await keyboard.insertText(destination);
  await tabTo(page, "[name=enabled]");
  await keyboard.press("Space");
  await keyboard.press("Enter");
  await page.waitForURL(`/admin/links/${id}?saved`);
  assert.equal(await page.locator("#destination").inputValue(), destination);
  assert.equal(await page.locator("[name=enabled]").isChecked(), false);

  await tabTo(page, ".remove summary");
  await keyboard.press("Enter");
  await remove.waitFor();
  await tabTo(page, "button.danger");
  await keyboard.press("Enter");
  await page.waitForURL("/admin?deleted");
  assert.equal(await page.locator(`[href="/admin/links/${id}"]`).count(), 0);
  assert.deepEqual(problems, []);
  await context.close();
});

test("going back never puts old values into a form", async () => {
  const id = await createLink(app.DB, { slug: "old-tab", destination });
  const context = await browser.newContext({ baseURL: app.origin });
  const { page } = await signIn(context);
  await page.goto(`/admin/links/${id}`);
  await page.click("text=Back to your links");
  await app.DB.prepare("UPDATE links SET enabled = 0, version = 2 WHERE id = ?").bind(id).run(); // on another device
  await page.goBack();
  assert.equal(await page.locator("[name=version]").getAttribute("value"), "2");
  assert.equal(await page.locator("[name=enabled]").isChecked(), false);

  await page.goto("/admin");
  await page.fill("#destination", destination);
  await page.click("summary");
  await page.fill("#expires", "2099-12-31");
  await page.click("button:text-is('Shorten')");
  await focused(page, ".card .copy");
  await page.goBack();
  assert.equal(await page.locator("#expires").inputValue(), "");
  await context.close();
});

test("a half-typed or impossible expiry date is not mistaken for no date", async () => {
  const id = await createLink(app.DB, { slug: "last-day", destination, expires_on: "2099-12-31" });
  const context = await browser.newContext({ baseURL: app.origin });
  const { page } = await signIn(context);
  await page.fill("#destination", "https://example.org/half");
  await page.click("summary");
  await page.locator("#expires").press("1");
  await page.click("summary"); // closes the section again
  await page.click("button:text-is('Shorten')");
  await focused(page, "#expires");
  assert.equal(await app.DB.prepare("SELECT id FROM links WHERE destination LIKE '%/half'").first(), null);

  await page.goto(`/admin/links/${id}`);
  await page.locator("#expires").press("2"); // makes it February 31st
  await page.click("button:text-is('Save')");
  await focused(page, "#expires");
  await page.fill("#expires", "0027-12-31"); // what Chrome makes of a year typed as 27
  await page.click("button:text-is('Save')");
  await focused(page, "#expires");
  assert.equal(await app.DB.prepare("SELECT version FROM links WHERE id = ?").bind(id).first("version"), 1);
  await context.close();
});

test("Chrome counts as one click, whatever else a page loads from a short link", async () => {
  const arrived = new URL("/arrived", destination).href;
  await createLink(app.DB, { slug: "shared", destination: arrived });
  const link = `${app.origin}/shared`;
  const page = await browser.newPage();
  const loaded = new Set<string | undefined>();
  page.on("response", async (response) => {
    if (response.url() === link) loaded.add((await response.request().allHeaders())["sec-fetch-dest"]);
  });
  await page.goto(destination);
  await page.setContent(`<link rel="prefetch" href="${link}"><img src="${link}"><script src="${link}"></script>
    <iframe src="${link}"></iframe><a href="${link}">Open</a>`, { waitUntil: "networkidle" });
  assert.deepEqual([...loaded].sort(), ["empty", "iframe", "image", "script"]);

  await page.click("a");
  await page.waitForURL(arrived);
  const { results } = await app.DB.prepare("SELECT count FROM clicks JOIN links ON id = link_id WHERE slug = 'shared'").all();
  assert.deepEqual(results, [{ count: 1 }]);
  await page.close();
});

/** Signs in on a new page. Collects script errors and everything that the Content-Security-Policy blocks. */
async function signIn(context: BrowserContext): Promise<{ page: Page; problems: string[] }> {
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    // Chrome also reports the 401 of the sign-in page here.
    if (message.type() === "error" && !message.text().includes("status of 401")) problems.push(message.text());
  });
  await page.goto("/admin");
  await focused(page, "#key");
  await page.keyboard.insertText(OWNER_KEY);
  await page.keyboard.press("Enter");
  await focused(page, "#destination");
  return { page, problems };
}

async function focused(page: Page, selector: string): Promise<void> {
  await page.locator(`${selector}:focus`).waitFor();
}

/** Presses Tab until an element has the focus. */
async function tabTo(page: Page, selector: string): Promise<void> {
  for (let presses = 0; presses < 20; presses++) {
    await page.keyboard.press("Tab");
    if (await page.locator(`${selector}:focus`).count()) return;
  }
  assert.fail(`20 times Tab doesn't reach ${selector}`);
}
