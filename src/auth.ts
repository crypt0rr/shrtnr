// Sign-in with the owner key, and the sessions that follow from it.

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const encoder = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);

/** Whether a key has the shape that `npm run key` gives it: at least 256 bits, URL-safe. */
export function isKey(key: string | undefined): key is string {
  return key !== undefined && /^[\w-]{43,}$/.test(key);
}

/** Compares hashes, so the time it takes says nothing about the key. */
export async function matchesKey(entered: string, key: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(entered)),
    crypto.subtle.digest("SHA-256", encoder.encode(key)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Starts a session and returns the cookie for it. */
export async function startSession(db: D1Database, key: string): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.batch([
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now()),
    db
      .prepare("INSERT INTO sessions (id, expires_at) VALUES (?, ?)")
      .bind(await sessionId(token, key), now() + SESSION_SECONDS),
  ]);
  return cookie(token, SESSION_SECONDS);
}

/** The id of the session a request belongs to, or null. Without a cookie it needs no database. */
export async function findSession(request: Request, db: D1Database, key: string): Promise<string | null> {
  const token = request.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-session=([\w-]{43})(?:;|$)/)?.[1];
  if (!token) return null;
  const id = await sessionId(token, key);
  const found = await db.prepare("SELECT 1 FROM sessions WHERE id = ? AND expires_at > ?").bind(id, now()).first();
  return found ? id : null;
}

/** Ends a session for good, also for a copied cookie, and returns the cookie that clears the browser's. */
export async function endSession(db: D1Database, id: string): Promise<string> {
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  return cookie("", 0);
}

/**
 * The database only gets this keyed hash. A leaked copy of it can't be used to sign in,
 * and a new owner key ends every session at once.
 */
async function sessionId(token: string, key: string): Promise<string> {
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const secret = await crypto.subtle.importKey("raw", encoder.encode(key), hmac, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", secret, encoder.encode(token))));
}

function cookie(value: string, seconds: number): string {
  return `__Host-session=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
