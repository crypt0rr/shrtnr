# shrtnr

A URL shortener you run in your own Cloudflare account. It has one owner, and the data stays with you.

Paste a long address and copy a short one. You can choose its last part, the slug. You can also set an expiry date, change where a link goes, and see how often it is used.

![The dashboard. A new short link is on top, with the form and the list of links below it.](docs/dashboard.png)

**Status:** an early version.

## What you need

- A [Cloudflare account](https://dash.cloudflare.com/sign-up). The free plan is enough to start.
- [Git](https://git-scm.com/downloads) 2.30 or later, and [Node](https://nodejs.org/) 24 or later.

## Deploy it

To keep the database in the EU, use `npm run db:create -- --jurisdiction eu` instead of `npm run db:create`. You can't change that later.

```sh
git clone https://github.com/crypt0rr/shrtnr.git
cd shrtnr
npm ci
npm run login
npm run db:create
npm run deploy
npm run key
```

- `npm run login` opens your browser to sign in to Cloudflare. It asks only for what this app needs: access to Workers and D1, Cloudflare's database. If you already use Wrangler, Cloudflare's command-line tool, skip this step. It would replace the sign-in you have.
- `npm run db:create` creates the database.
- `npm run deploy` creates the tables, uploads the app and prints its address. A new Cloudflare account first asks you to choose a `workers.dev` name, which becomes part of your short links. You can use your own domain later, and links that you shared before keep working.
- `npm run key` creates your owner key and shows it once. Save it in your password manager. You sign in with it.
- Wrangler prints some advice that you can ignore: to install `cf`, to remove `--remote`, and to add a configuration.

## Your first short link

1. Open the address that `npm run deploy` printed. It ends in `workers.dev`, and can take a few minutes to work. Sign in with the key.
2. Paste a long URL and press Enter.
3. Your short link is at the top of the page. Press Enter again to copy it.

To check a deployment, run `npm run smoke -- https://your-address`.

## Before you share links

- Anyone who has a short link can open it, and a slug you choose yourself may be guessed. Don't shorten anything secret.
- The app only counts visits, and saves nothing about who made them. Cloudflare runs the app and sees every visit, as any web host does.

## Upgrade

The [releases page](https://github.com/crypt0rr/shrtnr/releases) lists new versions. [Upgrade](docs/operations.md#upgrade) shows the commands, starting with a copy of your links.

## More

- [Use your own domain](docs/custom-domain.md)
- [Operations](docs/operations.md): back up and restore, change the owner key, clicks, costs, and removing the app
- [Troubleshooting](docs/troubleshooting.md)
- [Development](docs/development.md): run it on your own computer, run the tests, and see how it fits together

## Security

Please [report security problems in private](https://github.com/crypt0rr/shrtnr/security/advisories/new), not in a public issue.

## Licence

[MIT](LICENSE)
