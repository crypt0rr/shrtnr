# Development

## Run it on your computer

You need Git 2.30 or later and Node 24 or later. You don't need a Cloudflare account.

```sh
git clone https://github.com/crypt0rr/shrtnr.git
cd shrtnr
npm ci
npm run key:local
npm run dev
```

`npm run key:local` creates your local owner key and prints it. `npm run dev` creates the local tables and starts the app. Open the address it prints, normally <http://localhost:8787>, sign in with the key, paste a URL and copy your short link.

- The key is saved in `.dev.vars`, and local data in `.wrangler/`. Git ignores both. To start with an empty database, stop the app and delete `.wrangler/`.
- Safari before version 27 refuses the sign-in cookie on `http://localhost`. Use another browser there.

## Checks

| Command | What it checks |
|---|---|
| `npm run check` | Types, and that Wrangler can build the Worker |
| `npm test` | Unit tests, and tests against the real Worker with a temporary database |
| `npm run test:browser` | The main tasks in Chrome with only the keyboard: paste, copy, visit, change and delete a link |

All of them run on every pull request, without Cloudflare credentials. To run one file, use `node --test test/worker/gate.test.ts`.

A pull request can only be merged when the jobs `check`, `test` and `browser` have passed. If you rename one of them in `.github/workflows/ci.yml`, change the branch protection of `main` as well. Otherwise GitHub keeps waiting for the old name.

The browser test uses your installed Chrome. If it can't find it, or you want to use Chromium, set `CHROME_PATH` to the program.

`npm run smoke -- http://localhost:8787` checks a running app from the outside. It works the same for a deployed one. If you give it the owner key, it also makes a link called `smoke-test`, visits it, changes it and deletes it.

A new dashboard address belongs in the route table in `src/admin.ts`. `test/worker/gate.test.ts` reads that table, so it checks at once that nobody can use the new address without signing in.

## Updates

[Renovate](https://docs.renovatebot.com/) opens pull requests for new versions, following the rules in `renovate.json`. The [Dependency Dashboard](https://github.com/crypt0rr/shrtnr/issues/3) shows what is waiting. These packages are only tools. None of them is part of the deployed app.

- **Small updates** come in one pull request a month. npm releases have to be three days old first.
- **A major update** gets a pull request of its own, at any time. Node is the exception. Raise it by hand, together with `engines` in `package.json`.
- **A security fix** for a package in `package.json` gets a pull request of its own the next time Renovate runs. If a package is only in `package-lock.json`, GitHub just shows an alert. A newer Wrangler usually solves it. To get it before the next month, tick the line that names `wrangler` under **Awaiting Schedule** in the dashboard.

## Deploy a test copy

Use a second clone, and change **both** `name` and `database_name` in its `wrangler.jsonc` before anything else. With only a new `name`, the copy would use the database of your real app.

```sh
npm ci
npm run login
npx wrangler d1 create shrtnr-test --update-config=false
npm run deploy
npm run key
```

Create the database with the new `database_name`, here `shrtnr-test`. Don't use `npm run db:create` here, because it always creates a database called `shrtnr`.

## How it fits together

Cloudflare first looks for a matching file in `public/`. The setting `assets.base_path` keeps those files under `/admin`, so a file can never hide a short link. Every other request runs the Worker, starting in `src/index.ts`:

| Address | Handled by |
|---|---|
| `/` | Goes to `/admin` |
| `/admin…` | `src/admin.ts`, which checks the session first and then looks in its route table |
| `/{slug}` | `src/redirect.ts` |

- **One store.** Everything is in the D1 database, and every visit to a short link looks there. A change applies to the very next visit, because there is no cache to wait for.
- **Temporary redirects.** Short links answer with 302 and `no-store`. Browsers may keep a permanent redirect for good, and would then miss a changed destination.
- **Counting never gets in the way.** A click is counted after the visitor has been sent on, with a single write and without a second try. If that fails, the link still works, and the error is in the log.
- **Plain pages.** `src/pages.ts` renders HTML with ordinary forms. Its `html` template escapes every value. After a form is saved, the Worker redirects, so a reload never sends it twice. The only script in the browser is `public/app.js`, and everything except copying also works without it.
- **Two reserved slugs.** Only `admin` and `cdn-cgi` can't be used. Put new addresses under `/admin/`, so this list never has to grow.
