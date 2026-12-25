// Every page and redirect the app can send. The headers they share are in index.ts.

/** Text that is safe to put in a page as it is. Only the `html` template makes it. */
class Html {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

type Value = Html | string | number | false | null | undefined | readonly Value[];

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** A template that escapes every value, unless the value is itself made with `html`. */
export function html(parts: TemplateStringsArray, ...values: Value[]): Html {
  return new Html(parts.map((part, i) => part + (i < values.length ? render(values[i]) : "")).join(""));
}

function render(value: Value): string {
  if (value instanceof Html) return value.text;
  if (value === undefined || value === null || value === false) return "";
  if (typeof value === "object") return value.map(render).join("");
  return String(value).replace(/[&<>"']/g, (character) => ESCAPES[character] ?? "");
}

function page(status: number, title: string, body: Html, headers: Record<string, string> = {}): Response {
  const { text } = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · shrtnr</title>
<link rel="icon" href="/admin/icon.svg">
<link rel="stylesheet" href="/admin/style.css">
</head>
<body>
${body}
</body>
</html>
`;
  return new Response(text, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...headers } });
}

/** A page that only says something. */
function message(status: number, title: string, text: Value, headers?: Record<string, string>): Response {
  return page(status, title, html`<main class="small">
<h1>${title}</h1>
<p>${text}</p>
</main>`, headers);
}

export function redirect(location: string, status: 302 | 303 | 308, cookie?: string): Response {
  const headers = new Headers({ Location: location });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}

const RETRY = { "Retry-After": "60" };
const BACK = html`<a href="/admin">Back to your links</a>`;

// For everyone

/** One page for every link that doesn't work, so it never says why. */
export function deadLink(): Response {
  return message(404, "This link doesn’t work", "Check the address for typos, or ask whoever gave it to you for a new one.");
}

/** Not a 404: the link may well exist. */
export function linkUnavailable(): Response {
  return message(503, "Try again in a minute", "This link can’t be opened right now. It may still work.", RETRY);
}

/** Every known address takes GET and HEAD. Pass POST for one that also takes a form. */
export function wrongMethod(alsoAllowed?: "POST"): Response {
  const allow = ["GET", "HEAD", alsoAllowed].filter(Boolean).join(", ");
  return message(405, "Not allowed", "This address doesn’t accept that kind of request.", { Allow: allow });
}

// For the owner

/** The hidden user name is for password managers. The Worker ignores it. */
export function signIn(status: 400 | 401, error?: string): Response {
  return page(status, "Sign in", html`<main class="small">
<h1>Sign in</h1>
<form method="post" action="/admin/sign-in">
<input name="username" value="owner" autocomplete="username" hidden readonly>
<label for="key">Owner key</label>
<input id="key" name="key" type="password" autocomplete="current-password" required autofocus
  ${error && html`aria-invalid="true" aria-describedby="error"`}>
${error && html`<p id="error" class="error">${error}</p>`}
<button>Sign in</button>
</form>
</main>`);
}

export function links(): Response {
  return page(200, "Links", html`<header>
<a href="/admin" class="logo"><img src="/admin/icon.svg" alt="" width="24" height="24">shrtnr</a>
<form method="post" action="/admin/sign-out"><button class="quiet">Sign out</button></form>
</header>
<main>
<h1>Links</h1>
<p>No links yet.</p>
</main>`);
}

export function notFound(): Response {
  return message(404, "Page not found", BACK);
}

export function foreignForm(): Response {
  return message(403, "Nothing was changed", html`That form came from another site. ${BACK}`);
}

export function formTooLarge(): Response {
  return message(413, "Too much text", html`Nothing was saved. ${BACK}`);
}

export function keyMissing(): Response {
  return message(503, "Create your owner key", html`Run <code>npm run key</code> in the project folder, then reload this page.
On your own computer, run <code>npm run key -- --local</code> instead and start <code>npm run dev</code> again.`, RETRY);
}

export function storageDown(error: unknown): Response {
  if (error instanceof Error && error.message.includes("no such table")) {
    return message(503, "The database has no tables yet", html`Run <code>npm run deploy</code>, then reload this page.
On your own computer, start <code>npm run dev</code> again instead.`, RETRY);
  }
  return message(503, "Storage is unavailable", `Your links are safe. Try again in a minute. If it lasts,
Cloudflare’s daily limit may be used up. It resets at midnight UTC.`, RETRY);
}
