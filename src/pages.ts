// Every page and redirect the app can send. The headers they share are in index.ts.
import type { Link, List } from "./links.ts";

// Building blocks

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

/** What is in a field, and what is wrong with it. */
interface Field {
  value?: string;
  error?: Value;
}

/** A labelled input. Its error and hint are tied to it, so screen readers read them too. */
function input(label: string, name: string, attributes: Html, { value, error }: Field = {}, hint?: string): Html {
  const notes = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(" ");
  return html`<label for="${name}">${label}</label>
<input id="${name}" name="${name}" value="${value}" ${attributes} ${
    error && html`aria-invalid="true"`} ${notes && html`aria-describedby="${notes}"`}>
${error && html`<p id="${name}-error" class="error">${error}</p>`}
${hint && html`<p id="${name}-hint" class="hint">${hint}</p>`}`;
}

/** For text that isn't prose. It stops a phone's keyboard from changing what is typed. */
const VERBATIM = html`autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false"`;
const RETRY = { "Retry-After": "60" };
const BACK = html`<a href="/admin">Back to your links</a>`;

export function redirect(location: string, status: 302 | 303 | 308, cookie?: string): Response {
  const headers = new Headers({ Location: location });
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}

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
${input("Owner key", "key", html`type="password" autocomplete="current-password" required autofocus`, { error })}
<button>Sign in</button>
</form>
</main>`);
}

/** The form for a new link, as it was sent, if something was wrong with it. */
export interface LinkForm {
  destination: Field;
  slug: Field;
}

interface LinksView extends List, Partial<LinkForm> {
  /** Where short links live: the address the dashboard is open on. */
  origin: string;
  search: string;
  /** The links listed are older than this one. */
  before?: number;
  /** The link that was just made. */
  created?: number;
}

export function links(view: LinksView, status: 200 | 400 | 409 = 200): Response {
  const { origin, created, destination, slug } = view;
  const fresh = view.links.find((link) => link.id === created);
  const autofocus = html`autofocus`;
  const focusSlug = slug?.error && !destination?.error;
  return page(status, "Links", html`<script src="/admin/app.js"></script>
<header>
<a href="/admin" class="logo"><img src="/admin/icon.svg" alt="" width="24" height="24">shrtnr</a>
<form method="post" action="/admin/sign-out"><button class="quiet">Sign out</button></form>
</header>
<main>
${fresh && html`<section class="card" aria-label="Your new short link">
${shortLink(origin, fresh, autofocus)}
<p class="hint">Opens ${fresh.destination}</p>
</section>`}
<h1>Shorten a link</h1>
<form method="post" action="/admin/links" novalidate>
${input("Destination", "destination", html`type="url" placeholder="https://" ${VERBATIM} ${!fresh && !focusSlug && autofocus}`, destination)}
<details ${slug?.value && html`open`}>
<summary>Options</summary>
${input("Custom slug", "slug", html`${VERBATIM} ${focusSlug && autofocus}`, slug, `The part after ${origin}/. Leave it empty for a random one.`)}
</details>
<button>Shorten</button>
</form>
${list(view)}
</main>`);
}

/** The list, with the search and the way to older links. The links to it end in #links, to skip the form above it. */
function list({ origin, links, more, search, before }: LinksView): Html {
  const address = (last?: number) => {
    const query = new URLSearchParams();
    if (search) query.set("q", search);
    if (last) query.set("before", String(last));
    return `/admin${query.size ? "?" : ""}${query}#links`;
  };
  const none = before ? "There are no older links."
    : search ? html`No links match your search. <a href="/admin#links">Show all links</a>`
    : "No links yet. Paste a URL above to make your first one.";
  return html`<section id="links">
<h2>Your links</h2>
${(links.length > 0 || search || before) && html`<form action="/admin#links" role="search">
${input("Search", "q", html`type="search" ${VERBATIM}`, { value: search }, "Part of a slug or a destination, or a whole short link.")}
<button class="quiet">Search</button>
</form>`}
${links.length === 0 ? html`<p>${none}</p>` : html`<table>
<thead><tr><th>Short link</th><th>Destination</th></tr></thead>
<tbody>
${links.map((link) => html`<tr>
<td>${shortLink(origin, link)}</td>
<td><div class="destination">${link.destination}</div></td>
</tr>
`)}</tbody>
</table>`}
${(before || more) && html`<nav aria-label="Pages of links">
${before && html`<a href="${address()}">Newest links</a>`}
${more && html`<a href="${address(links.at(-1)?.id)}">Older links</a>`}
</nav>`}
</section>`;
}

/** A short link, the button that copies it, and room for a message. public/app.js needs them in this order. */
function shortLink(origin: string, { slug }: Link, focus?: Html): Html {
  return html`<div class="short">
<a href="${origin}/${slug}"><span>${origin}/</span><wbr>${slug}</a>
<button type="button" class="quiet copy" ${focus}>Copy<span class="unseen"> ${slug}</span></button>
<p role="status" class="unseen"></p>
</div>`;
}

/** The error for a slug that already belongs to another link. */
export function slugTaken(origin: string, slug: string): Html {
  return html`<a href="${origin}/${slug}">${slug}</a> already exists. Choose another slug.`;
}

export function notFound(): Response {
  return message(404, "Page not found", BACK);
}

export function badAddress(): Response {
  return message(400, "This address isn’t right", BACK);
}

export function foreignForm(): Response {
  return message(403, "Nothing was changed", html`That form came from another site. ${BACK}`);
}

export function formTooLarge(): Response {
  return message(413, "Too much text", html`Nothing was saved. ${BACK}`);
}

export function keyMissing(): Response {
  return message(503, "Create your owner key", html`Run <code>npm run key</code> in the project folder, then reload this page.
If you started the app with <code>npm run dev</code>, run <code>npm run key:local</code> instead and start it again.`, RETRY);
}

export function storageDown(error: unknown): Response {
  if (error instanceof Error && error.message.includes("no such table")) {
    return message(503, "The database has no tables yet", html`Run <code>npm run deploy</code>, then reload this page.
If you started the app with <code>npm run dev</code>, start it again instead.`, RETRY);
  }
  return message(503, "Storage is unavailable", `Your links are safe. Try again in a minute. If it lasts,
Cloudflare’s daily limit may be used up. It resets at midnight UTC.`, RETRY);
}
