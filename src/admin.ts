import { endSession, findSession, isKey, matchesKey, startSession } from "./auth.ts";
import type { Env } from "./index.ts";
import { createLink, createRandomLink, getLink } from "./links.ts";
import * as pages from "./pages.ts";
import { checkDestination, checkSlug } from "./validate.ts";

interface Context {
  request: Request;
  env: Env;
  url: URL;
  key: string;
  /** The id of the owner's session. Empty only while signing in. */
  session: string;
}

interface Route {
  method: "GET" | "POST";
  path: string;
  run: (context: Context) => Response | Promise<Response>;
}

/** Everything under /admin except the static files. */
export const routes: Route[] = [
  { method: "POST", path: "/admin/sign-in", run: signIn },
  { method: "POST", path: "/admin/sign-out", run: signOut },
  { method: "GET", path: "/admin", run: showLinks },
  { method: "POST", path: "/admin/links", run: addLink },
];

export async function admin(request: Request, env: Env, url: URL, path: string): Promise<Response> {
  const key = env.OWNER_KEY;
  if (!isKey(key)) return pages.keyMissing();

  const method = request.method === "HEAD" ? "GET" : request.method;
  const known = routes.filter((route) => route.path === path);
  const run = known.find((route) => route.method === method)?.run;

  // The gate. Everything needs a session, also unknown paths. The only exception is sending the sign-in form.
  const session = run === signIn ? "" : await findSession(request, env.DB, key);
  if (session === null) {
    return pages.signIn(401, method === "POST" ? "You were signed out, so nothing was saved. Sign in and try again." : undefined);
  }

  // Cookies alone don't stop forms from other sites: all Workers under one workers.dev name are the same site.
  if (method === "POST" && request.headers.get("Origin") !== url.origin) return pages.foreignForm();

  if (run) return run({ request, env, url, key, session });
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

/** The dashboard. `?new=12` shows link 12 at the top, right after it was made. */
async function showLinks({ env, url }: Context): Promise<Response> {
  const id = url.searchParams.get("new");
  if (id === null) return pages.links({ origin: url.origin });
  if (!/^[1-9]\d{0,14}$/.test(id)) return pages.badAddress();
  return pages.links({ origin: url.origin, created: await getLink(env.DB, Number(id)) });
}

async function addLink({ request, env, url }: Context): Promise<Response> {
  const form = await readForm(request);
  if (!form) return pages.formTooLarge();
  const destination = checkDestination(form.get("destination") ?? "", url.hostname);
  const slug = checkSlug(form.get("slug") ?? "");
  if (destination.error || slug.error) return pages.links({ origin: url.origin, destination, slug }, 400);

  const id = slug.value
    ? await createLink(env.DB, slug.value, destination.value)
    : await createRandomLink(env.DB, destination.value);
  if (id !== null) return pages.redirect(`/admin?new=${id}`, 303);
  const taken = { value: slug.value, error: pages.slugTaken(url.origin, slug.value) };
  return pages.links({ origin: url.origin, destination, slug: taken }, 409);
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
