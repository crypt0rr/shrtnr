import { admin } from "./admin.ts";
import * as pages from "./pages.ts";
import { follow } from "./redirect.ts";

export interface Env {
  DB: D1Database;
  /** Set by `npm run key`. Without it, nobody can sign in. */
  OWNER_KEY?: string;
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
  async fetch(request, env): Promise<Response> {
    const response = await respond(request, env);
    response.headers.set("Cache-Control", "no-store");
    // Only pages have a body. Everything else is a redirect.
    if (response.body) {
      for (const [name, value] of Object.entries(PAGE_HEADERS)) response.headers.set(name, value);
    }
    return response;
  },
} satisfies ExportedHandler<Env>;

async function respond(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const secure = httpsAddress(url);
  if (secure) return pages.redirect(secure, 308);

  const path = url.pathname.replace(/(.)\/$/, "$1"); // "/guide/" is the same as "/guide"
  const isAdmin = path === "/admin" || path.startsWith("/admin/");
  try {
    if (isAdmin) return await admin(request, env, url, path);
    if (path !== "/" && path.toLowerCase() !== "/admin") return await follow(request, env.DB, url.hostname, path);
    if (request.method !== "GET" && request.method !== "HEAD") return pages.wrongMethod();
    return pages.redirect("/admin", 302);
  } catch (error) {
    console.error("shrtnr-error", describeError(error));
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

/** What may be logged about an error. It must never contain a slug, a destination or visitor data. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  // D1's own messages name tables and limits. Any other message could quote what somebody sent.
  if (error.message.startsWith("D1_ERROR")) return error.message;
  return `${error.name} ${error.stack?.match(/^\s+at .*$/m)?.[0].trim() ?? ""}`.trim();
}
