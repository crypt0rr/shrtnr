import { admin } from "./admin.ts";
import { logError } from "./errors.ts";
import * as pages from "./pages.ts";
import { follow } from "./redirect.ts";

export interface Env {
  DB: D1Database;
  /** Set by `npm run key`. Without it, nobody can sign in. */
  OWNER_KEY?: string;
  /** Clicks are counted if this is missing or "on". */
  COUNT_CLICKS?: string;
}

const PAGE_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; " +
    "form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  // Not "no-referrer": browsers would then send "Origin: null" with every form.
  "Referrer-Policy": "same-origin",
  // Without includeSubDomains, so other sites on the owner's domain are not affected.
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
};

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const response = await respond(request, env, ctx);
    response.headers.set("Cache-Control", "no-store");
    // Only pages have a body. Everything else is a redirect.
    if (response.body) {
      for (const [name, value] of Object.entries(PAGE_HEADERS)) response.headers.set(name, value);
    }
    return response;
  },
} satisfies ExportedHandler<Env>;

async function respond(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const secure = httpsAddress(url);
  if (secure) return pages.redirect(secure, 308);

  const path = url.pathname.replace(/(.)\/$/, "$1"); // "/guide/" is the same as "/guide"
  const isAdmin = path === "/admin" || path.startsWith("/admin/");
  try {
    if (isAdmin) return await admin(request, env, url, path);
    if (path !== "/" && path.toLowerCase() !== "/admin") return await follow(request, env, ctx, url.hostname, path);
    if (request.method !== "GET" && request.method !== "HEAD") return pages.wrongMethod();
    return pages.redirect("/admin", 302);
  } catch (error) {
    logError(error);
    return isAdmin ? pages.storageDown(error) : pages.linkUnavailable();
  }
}

/** Where a plain http request has to go instead, or null if it may stay. */
export function httpsAddress(url: URL): string | null {
  if (url.protocol === "https:" || url.hostname === "localhost" || url.hostname === "127.0.0.1") return null;
  const secure = new URL(url);
  secure.protocol = "https:";
  secure.port = "";
  return secure.href;
}
