# shrtnr

A URL shortener you run in your own Cloudflare account. It has one owner, and the data stays with you.

**Status:** an early version. You can create, find, copy, change and delete short links, and see how often each one is used.

## What you need

- A [Cloudflare account](https://dash.cloudflare.com/sign-up). The free plan is enough to start.
- Git, and [Node](https://nodejs.org/) 24 or later.

## Deploy it

```sh
git clone https://github.com/crypt0rr/shrtnr.git && cd shrtnr
npm ci
npm run db:create
npm run deploy
npm run key
```

- `npm run db:create` opens your browser to sign in to Cloudflare, and then creates the database. To keep that in the EU, use `npm run db:create -- --jurisdiction eu`. You can't change this later.
- `npm run deploy` creates the tables, uploads the app and prints its address. A new Cloudflare account first asks you to choose a `workers.dev` name. It is part of your short links until you use your own domain.
- `npm run key` creates your owner key and shows it once. Save it in your password manager. You sign in with it.
- You can ignore two messages from Wrangler, Cloudflare's command-line tool: the advice to install `cf`, and the configuration that `db:create` prints.

## Your first short link

1. Open the address that `npm run deploy` printed, and sign in with the key. A new address can take a few minutes to work.
2. Paste a long URL and press Enter.
3. Your short link is at the top of the page. Press Enter again to copy it.

To check a deployment, run `npm run smoke -- https://your-address`.

Anyone who has a short link can open it, and a slug you choose yourself, the part after the last `/`, may be guessed. Don't shorten anything secret.

## More

- [Operations](docs/operations.md): what counts as a click, and how to switch counting off
- [Development](docs/development.md): run it on your own computer, run the tests, and see how it fits together

## Licence

[MIT](LICENSE)
