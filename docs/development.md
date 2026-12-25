# Development

## Run it on your computer

You need Git and Node 24 or later. You don't need a Cloudflare account.

```sh
git clone https://github.com/crypt0rr/shrtnr.git && cd shrtnr
npm ci
npm run key -- --local
npm run dev
```

The third command creates your local owner key and prints it. The last one creates the local tables and starts the app. Open the address it prints, normally <http://localhost:8787>, and sign in with the key.

- The key is saved in `.dev.vars`, and local data in `.wrangler/`. Git ignores both. To start with an empty database, stop the app and delete `.wrangler/`.
- Safari before version 27 refuses the sign-in cookie on `http://localhost`. Use another browser there.

## Checks

| Command | What it checks |
|---|---|
| `npm run check` | Types, and that Wrangler can build the Worker |
| `npm test` | Unit tests, and tests against the real Worker with a temporary database |

Both run on every pull request, without Cloudflare credentials. To run one file, use `node --test test/worker/gate.test.ts`.

A new dashboard address belongs in the route table in `src/admin.ts`. `test/worker/gate.test.ts` reads that table, so it checks at once that nobody can use the new address without signing in.
