import { findDestination } from "./links.ts";
import * as pages from "./pages.ts";
import { isSlug, sameHost } from "./validate.ts";

/** Answers a short link. `path` has no trailing slash. The query is ignored, so it can't change the destination. */
export async function follow(request: Request, db: D1Database, host: string, path: string): Promise<Response> {
  const slug = path.slice(1).toLowerCase();
  if (!isSlug(slug)) return pages.deadLink();
  if (request.method !== "GET" && request.method !== "HEAD") return pages.wrongMethod();

  const destination = await findDestination(db, slug);
  if (destination === null) return pages.deadLink();
  // Checked again here, because after a move to another domain the app answers on two hosts.
  if (sameHost(new URL(destination).hostname, host)) return pages.deadLink();
  return pages.redirect(destination, 302);
}
