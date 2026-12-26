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
  await createLink(app.DB, "found", destination);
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
  await createLink(app.DB, "elsewhere", destination); // on another device
  // Playwright switches these kept pages off, so this only pretends that Chrome shows one.
  await page.evaluate("dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))");
  await page.locator("tbody .short", { hasText: "elsewhere" }).waitFor();
  await context.close();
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
