import { endSession, findSession, isKey, matchesKey, startSession } from "./auth.ts";
import type { Env } from "./index.ts";
import { createLink, createRandomLink, deleteLink, findId, getLink, listLinks, recentClicks, updateLink } from "./links.ts";
import * as pages from "./pages.ts";
import { isCounting } from "./redirect.ts";
import { checkDestination, checkExpiry, checkSlug, utcDay } from "./validate.ts";

interface Context {
  request: Request;
  env: Env;
  url: URL;
  key: string;
  /** The id of the owner's session. Empty only while signing in. */
  session: string;
  /** The number of the link in the address. 0 if there is none, and no link has that number. */
  id: number;
}

interface Route {
  method: "GET" | "POST";
  /** {id} stands for the number of a link. */
  path: string;
  run: (context: Context) => Response | Promise<Response>;
}

/** Everything under /admin except the static files. */
export const routes: Route[] = [
  { method: "POST", path: "/admin/sign-in", run: signIn },
  { method: "POST", path: "/admin/sign-out", run: signOut },
  { method: "GET", path: "/admin", run: showLinks },
  { method: "POST", path: "/admin/links", run: addLink },
  { method: "GET", path: "/admin/links/{id}", run: showLink },
  { method: "POST", path: "/admin/links/{id}", run: editLink },
  { method: "POST", path: "/admin/links/{id}/delete", run: removeLink },
];

/** The number of a link, in an address. */
const ID = /^[1-9]\d{0,14}$/;

export async function admin(request: Request, env: Env, url: URL, path: string): Promise<Response> {
  const key = env.OWNER_KEY;
  if (!isKey(key)) return pages.keyMissing();

  const method = request.method === "HEAD" ? "GET" : request.method;
  const id = path.split("/").find((part) => ID.test(part)) ?? "0";
  const known = routes.filter((route) => route.path.replace("{id}", id) === path);
  const run = known.find((route) => route.method === method)?.run;

  // The gate. Everything needs a session, also unknown paths. The only exception is sending the sign-in form.
  const session = run === signIn ? "" : await findSession(request, env.DB, key);
  if (session === null) {
    return pages.signIn(401, method === "POST" ? "You were signed out, so nothing was saved. Sign in and try again." : undefined);
  }

  // Cookies alone don't stop forms from other sites: all Workers under one workers.dev name are the same site.
  if (method === "POST" && request.headers.get("Origin") !== url.origin) return pages.foreignForm();

  if (run) return run({ request, env, url, key, session, id: Number(id) });
  if (known.length === 0) return pages.notFound();
  // The address of a form, reloaded or typed.
  if (method === "GET") return pages.redirect("/admin", 302);
  return pages.wrongMethod(known.some((route) => route.method === "POST") ? "POST" : undefined);
}

async function signIn({ request, env, key }: Context): Promise<Response> {
  const form = await readForm(request);
  if (!form) return pages.formTooLarge();
  const entered = form.get("key")?.trim();
  if (!entered) return pages.signIn(400, "Enter the owner key.");
  if (!(await matchesKey(entered, key))) return pages.signIn(401, "That is not the owner key.");
  return pages.redirect("/admin", 303, await startSession(env.DB, key));
}

async function signOut({ env, session }: Context): Promise<Response> {
  return pages.redirect("/admin", 303, await endSession(env.DB, session));
}

/** The dashboard. `?q=` searches, `?before=12` lists what is older than link 12, `?new=12` shows link 12 on top, and `?deleted` confirms that. */
async function showLinks({ env, url }: Context, form?: pages.NewLinkForm, status?: 400 | 409): Promise<Response> {
  const search = url.searchParams.get("q")?.trim() ?? "";
  const ids = ["before", "new"].map((name) => url.searchParams.get(name));
  if (ids.some((id) => id !== null && !ID.test(id))) return pages.badAddress();
  const [before, created] = ids.map((id) => (id ? Number(id) : undefined));

  const list = await listLinks(env.DB, search, before);
  const deleted = url.searchParams.has("deleted");
  return pages.links({ origin: url.origin, counting: isCounting(env), search, before, created, deleted, ...list, ...form }, status);
}

async function addLink(context: Context): Promise<Response> {
  const { request, env, url } = context;
  const form = await readForm(request);
  if (!form) return pages.formTooLarge();
  const destination = checkDestination(form.get("destination") ?? "", url.hostname);
  const slug = checkSlug(form.get("slug") ?? "");
  const expires = checkExpiry(form.get("expires") ?? "", utcDay());
  if (destination.error || slug.error || expires.error) return showLinks(context, { destination, slug, expires }, 400);

  const link = { slug: slug.value, destination: destination.value, expires_on: expires.value || null };
  const id = link.slug ? await createLink(env.DB, link) : await createRandomLink(env.DB, link);
  if (id !== null) return pages.redirect(`/admin?new=${id}`, 303);
  const taken = { value: link.slug, error: pages.slugTaken(link.slug, await findId(env.DB, link.slug)) };
  return showLinks(context, { destination, slug: taken, expires }, 409);
}

/** What the page of a link shows, or null if there is no such link. */
async function readLink({ env, url, id }: Context) {
  const link = await getLink(env.DB, id);
  return link && { origin: url.origin, counting: isCounting(env), link, days: await recentClicks(env.DB, id) };
}

/** The page of one link. `?saved` confirms an edit. */
async function showLink(context: Context): Promise<Response> {
  const view = await readLink(context);
  return view ? pages.link({ ...view, saved: context.url.searchParams.has("saved") }) : pages.notFound();
}

async function editLink(context: Context): Promise<Response> {
  const { request, env, url, id } = context;
  const form = await readForm(request);
  if (!form) return pages.formTooLarge();
  const version = Number(form.get("version"));
  const destination = checkDestination(form.get("destination") ?? "", url.hostname);
  const expires = checkExpiry(form.get("expires") ?? "");
  const enabled = form.has("enabled");

  const edit = { id, version, destination: destination.value, expires_on: expires.value || null, enabled };
  const isRight = !destination.error && !expires.error;
  if (isRight && (await updateLink(env.DB, edit))) return pages.redirect(`/admin/links/${id}?saved`, 303);

  const view = await readLink(context);
  if (!view) return pages.notFound();
  // An old tab. It shows the link as it is now, so it can't bring back something that was changed since.
  if (view.link.version !== version) return pages.link({ ...view, changed: true }, 409);
  return pages.link({ ...view, form: { destination, expires, enabled } }, 400);
}

async function removeLink({ env, id }: Context): Promise<Response> {
  return (await deleteLink(env.DB, id)) ? pages.redirect("/admin?deleted", 303) : pages.notFound();
}

const MAX_FORM_BYTES = 32 * 1024;

/** The fields of a form, or null if it is larger than any of ours can be. */
async function readForm(request: Request): Promise<URLSearchParams | null> {
  const body: AsyncIterable<Uint8Array> | null = request.body;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  if (body === null) return new URLSearchParams();
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > MAX_FORM_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return new URLSearchParams(text);
}
