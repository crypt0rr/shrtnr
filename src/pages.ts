// Every page and redirect the app can send. The headers they share are in index.ts.
import { type Day, type Link, type List, status as statusOf } from "./links.ts";
import { utcDay } from "./validate.ts";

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

/**
 * A labelled input. Its error and hint are tied to it, so screen readers read them too.
 * `focus` is the name of the input that gets the focus, which may be another one.
 */
function input(label: string, name: string, attributes: Html, { value, error }: Field = {}, focus = "", hint = ""): Html {
  const notes = [error && `${name}-error`, hint && `${name}-hint`].filter(Boolean).join(" ");
  return html`<label for="${name}">${label}</label>
<input id="${name}" name="${name}" value="${value}" ${attributes} ${name === focus && AUTOFOCUS} ${
    error && html`aria-invalid="true"`} ${notes && html`aria-describedby="${notes}"`}>
${error && html`<p id="${name}-error" class="error">${error}</p>`}
${hint && html`<p id="${name}-hint" class="hint">${hint}</p>`}`;
}

/** The name of the first field with a mistake. */
function firstWrong(fields: { [name: string]: Field | undefined }): string | undefined {
  return Object.keys(fields).find((name) => fields[name]?.error);
}

const AUTOFOCUS = html`autofocus`;
/** For text that isn't prose. It stops a phone's keyboard from changing what is typed. */
const VERBATIM = html`autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false"`;
/** For a form that changes links. Without it, going back in the browser can put old values into a newer page. */
const NO_OLD_VALUES = html`autocomplete="off"`;
const RETRY = { "Retry-After": "60" };
const BACK = html`<a href="/admin" class="tap">Back to your links</a>`;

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
${input("Owner key", "key", html`type="password" autocomplete="current-password" required`, { error }, "key")}
<button>Sign in</button>
</form>
</main>`);
}

/** A page for the signed-in owner. The script comes first, so that no click on a Copy button is lost. */
function dashboard(status: number, title: string, body: Html): Response {
  return page(status, title, html`<script src="/admin/app.js"></script>
<header>
<a href="/admin" class="logo"><img src="/admin/icon.svg" alt="" width="24" height="24">shrtnr</a>
<form method="post" action="/admin/sign-out"><button class="quiet">Sign out</button></form>
</header>
<main>
${body}
</main>`);
}

/** Not type="url", because browsers would then show a message of their own that doesn't say what is missing. */
function destinationInput(field: Field | undefined, focus: string | undefined): Html {
  return input("Destination", "destination", html`inputmode="url" placeholder="https://" ${VERBATIM}`, field, focus);
}

/** The earliest day is there because Chrome takes a year typed as 27 for the year 27. */
function expiryInput(field: Field | undefined, focus: string | undefined): Html {
  const hint = "Optional. The link works through this day, until midnight UTC.";
  return input("Expiry date", "expires", html`type="date" min="2026-01-01"`, field, focus, hint);
}

/** The form for a new link, as it was sent, if something was wrong with it. */
export interface NewLinkForm {
  destination: Field;
  slug: Field;
  expires: Field;
}

interface LinksView extends List, Partial<NewLinkForm> {
  /** Where short links live: the address the dashboard is open on. */
  origin: string;
  /** Whether new clicks are counted. */
  counting: boolean;
  search: string;
  /** The links listed are older than this one. */
  before?: number;
  /** The link that was just made. */
  created?: number;
  /** Whether a link was just deleted. */
  deleted: boolean;
}

export function links(view: LinksView, status: 200 | 400 | 409 = 200): Response {
  const { origin, created, deleted, destination, slug, expires } = view;
  const fresh = view.links.find((link) => link.id === created);
  const focus = firstWrong({ destination, slug, expires }) ?? (fresh ? "" : "destination");
  return dashboard(status, deleted ? "Deleted" : "Links", html`${deleted && html`<p class="card">Deleted.</p>`}
${fresh && html`<section class="card" aria-label="Your new short link">
${shortLink(origin, fresh, AUTOFOCUS)}
<p class="hint">Opens ${fresh.destination}</p>
</section>`}
<h1>Shorten a link</h1>
<form method="post" action="/admin/links" ${NO_OLD_VALUES}>
${destinationInput(destination, focus)}
<details ${(slug?.value || expires?.value) && html`open`}>
<summary>Options</summary>
${input("Custom slug", "slug", VERBATIM, slug, focus, `The part after ${origin}/. Leave it empty for a random one.`)}
${expiryInput(expires, focus)}
</details>
<button>Shorten</button>
</form>
${list(view)}`);
}

/** The list, with the search and the way to older links. The links to it end in #links, to skip the form above it. */
function list({ origin, counting, links, more, search, before }: LinksView): Html {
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
${input("Search", "q", html`type="search" ${VERBATIM}`, { value: search }, "", "Part of a slug or a destination, or a whole short link.")}
<button class="quiet">Search</button>
</form>`}
${links.length === 0 ? html`<p>${none}</p>` : html`<table>
<thead><tr><th>Short link</th><th>Destination</th><th>Status</th><th class="number">Clicks</th><th><span class="unseen">Manage</span></th></tr></thead>
<tbody>
${links.map((link) => html`<tr>
<td>${shortLink(origin, link)}</td>
<td><div class="destination">${link.destination}</div></td>
<td>${statusOf(link)}</td>
<td class="number">${number(link.clicks)}</td>
<td><a href="/admin/links/${link.id}" class="tap">Manage<span class="unseen"> ${link.slug}</span></a></td>
</tr>
`)}</tbody>
</table>
${aboutClicks(counting)}`}
${(before || more) && html`<nav aria-label="Pages of links">
${before && html`<a href="${address()}" class="tap">Newest links</a>`}
${more && html`<a href="${address(links.at(-1)?.id)}" class="tap">Older links</a>`}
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

/** What the numbers mean. */
function aboutClicks(counting: boolean): Html {
  return html`<p class="hint">A click is a visit in a browser. Most bots and link previews don’t count.
${!counting && "Counting is switched off, so new visits aren’t added."}</p>`;
}

function number(value: number): string {
  return value.toLocaleString("en");
}

/** The error for a slug that already belongs to another link. */
export function slugTaken(slug: string, id: number | null): Html {
  return html`${id ? html`<a href="/admin/links/${id}">${slug}</a>` : slug} already exists. Choose another slug.`;
}

interface LinkView {
  origin: string;
  counting: boolean;
  link: Link;
  /** Its latest clicks, oldest day first. */
  days: Day[];
  /** The form as it was sent, if something was wrong with it. */
  form?: { destination: Field; expires: Field; enabled: boolean };
  /** An edit was just saved. */
  saved?: boolean;
  /** An edit was refused, because the link had changed since its page was opened. */
  changed?: boolean;
}

/** The page where the owner manages one link. */
export function link(view: LinkView, status: 200 | 400 | 409 = 200): Response {
  const { origin, link, form, saved, changed } = view;
  const { destination, expires, enabled } = form ?? {
    destination: { value: link.destination },
    expires: { value: link.expires_on ?? "" },
    enabled: link.enabled === 1,
  };
  const focus = firstWrong({ destination, expires });
  // The title is the first thing that a screen reader says after saving.
  const title = form || changed ? "Not saved:" : saved ? "Saved:" : "Manage";
  // In words too, because Safari shows today's date in an empty date field.
  const lastDay = link.expires_on ? `Last day: ${link.expires_on}` : "No expiry date";
  return dashboard(status, `${title} ${link.slug}`, html`${saved && html`<p class="card">Saved.</p>`}
${changed && html`<p class="card error">Nothing was saved, because this link has changed since you opened this page. Below is how it is now.</p>`}
<h1>Manage a link</h1>
<section class="card" aria-label="The short link">
${shortLink(origin, link)}
<p class="hint">${statusOf(link)}. ${lastDay}. Created on ${utcDay(new Date(link.created_at * 1000))}.</p>
</section>
<form method="post" action="/admin/links/${link.id}" ${NO_OLD_VALUES}>
<input type="hidden" name="version" value="${link.version}">
${destinationInput(destination, focus)}
${expiryInput(expires, focus)}
<label class="check"><input type="checkbox" name="enabled" aria-describedby="enabled-hint" ${enabled && html`checked`}> Active</label>
<p id="enabled-hint" class="hint">Switch this off to stop the link without losing it.</p>
<button>Save</button>
</form>
${clicks(view)}
<details class="remove">
<summary>Delete</summary>
<p>You can’t undo this. If you ever use this slug again, old copies of the link will open the new destination.
To only stop the link, switch off Active instead.</p>
<form method="post" action="/admin/links/${link.id}/delete"><button class="danger">Delete this link</button></form>
</details>
<p>${BACK}</p>`);
}

/** How often a link was used: the numbers, a chart with one column per day, and a list for exact values. */
function clicks({ counting, link, days }: LinkView): Html {
  const counts = days.map((day) => day.count);
  const recent = counts.reduce((sum, count) => sum + count);
  const most = Math.max(...counts);
  const text = ({ day, count }: Day) => `${day}: ${number(count)}`;
  const column = (day: Day, i: number) => {
    const height = Math.ceil((100 * day.count) / most); // rounded up, so that a single click still shows
    // The first rectangle is the whole day, to point at. The second one goes on below the chart, to hide its lower corners.
    return html`<g><title>${text(day)}</title><rect x="${i}" width="1" height="100"/>
<rect x="${i + 0.1}" y="${100 - height}" width="0.8" height="${height + 5}" rx="0.1" ry="3"/></g>
`;
  };
  return html`<section class="clicks">
<h2>Clicks</h2>
<p>${number(link.clicks)} in total, ${number(recent)} in the last ${days.length} days.</p>
${recent > 0 && html`<div class="chart" role="img" aria-label="A chart of the clicks per day. The list below it has the numbers.">
<span>${number(most)}</span>
<svg viewBox="0 0 ${days.length} 100" preserveAspectRatio="none">
${days.map(column)}</svg>
<span>${days[0]?.day}</span><span>${days.at(-1)?.day}</span>
</div>
<details>
<summary>Clicks per day, in UTC</summary>
<ul>${days.filter((day) => day.count > 0).reverse().map((day) => html`<li>${text(day)}</li>`)}</ul>
</details>`}
${aboutClicks(counting)}
</section>`;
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
