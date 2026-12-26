import { logError } from "./errors.ts";
import type { Env } from "./index.ts";
import { countClick, findWorkingLink } from "./links.ts";
import * as pages from "./pages.ts";
import { isSlug, sameHost } from "./validate.ts";

/** Answers a short link. `path` has no trailing slash. The query is ignored, so it can't change the destination. */
export async function follow(request: Request, env: Env, ctx: ExecutionContext, host: string, path: string): Promise<Response> {
  const slug = path.slice(1).toLowerCase();
  if (!isSlug(slug)) return pages.deadLink();
  if (request.method !== "GET" && request.method !== "HEAD") return pages.wrongMethod();

  const link = await findWorkingLink(env.DB, slug);
  if (link === null) return pages.deadLink();
  // Checked again here, because after a move to another domain the app answers on two hosts.
  if (sameHost(new URL(link.destination).hostname, host)) return pages.deadLink();

  // The visitor doesn't wait for this. If it fails, one click is missing and the link still works.
  if (isCounting(env) && isVisit(request)) ctx.waitUntil(countClick(env.DB, link.id).catch(logError));
  return pages.redirect(link.destination, 302);
}

/** Whether clicks are counted. The owner can switch it off with the secret COUNT_CLICKS. */
export function isCounting(env: Env): boolean {
  return (env.COUNT_CLICKS ?? "on") === "on";
}

/**
 * Whether a browser is opening a page. Browsers say so in Sec-Fetch-Dest. Most bots and link previews don't send it.
 * Sec-Purpose marks a page that is only loaded in advance.
 */
function isVisit({ method, headers }: Request): boolean {
  return method === "GET" && headers.get("Sec-Fetch-Dest") === "document" && !headers.has("Sec-Purpose");
}
