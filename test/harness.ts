import { createTestHarness } from "wrangler";
import type { Env } from "../src/index.ts";

export const OWNER_KEY = "only-for-tests-0123456789-0123456789-0123456";

interface Visit {
  method?: string;
  /** Sent with POST, and with the Origin header that a browser adds. */
  form?: Record<string, string>;
  headers?: Record<string, string>;
}

/** What differs from the usual test app. That one has OWNER_KEY and counts clicks, whatever your own .dev.vars says. */
type Secrets = { OWNER_KEY?: string; COUNT_CLICKS?: string };

/** The real Worker with its real static files, on a local port and with an empty database of its own. */
export async function startApp() {
  const options = (secrets: Secrets) => ({ workers: [{ configPath: "./wrangler.jsonc", secrets: { OWNER_KEY, COUNT_CLICKS: "on", ...secrets } }] });
  const server = createTestHarness(options({}));
  const { origin } = (await server.listen()).url;
  const worker = server.getWorker<Env>();
  await worker.applyD1Migrations("DB");
  const { DB } = await worker.getEnv();

  /** Sends one request and doesn't follow redirects. */
  function visit(path: string, { method, form, headers }: Visit = {}): Promise<Response> {
    return fetch(origin + path, {
      method: method ?? (form ? "POST" : "GET"),
      redirect: "manual",
      headers: { ...(form && { Origin: origin }), ...headers },
      body: form && new URLSearchParams(form),
    });
  }

  /** Signs in and returns the headers that keep further visits signed in. */
  async function signIn(): Promise<{ Cookie: string }> {
    const response = await visit("/admin/sign-in", { form: { key: OWNER_KEY } });
    return { Cookie: cookieOf(response) };
  }

  /** Restarts the Worker with other secrets. The database stays, but needs a new handle. */
  async function setSecrets(secrets: Secrets): Promise<void> {
    await server.update(options(secrets));
    app.DB = (await worker.getEnv()).DB;
  }

  const app = { server, origin, DB, visit, signIn, setSecrets, close: () => server.close() };
  return app;
}

export type App = Awaited<ReturnType<typeof startApp>>;

/** What a browser would send back for the cookie in a response. */
export function cookieOf(response: Response): string {
  return response.headers.get("Set-Cookie")?.split(";")[0] ?? "";
}
