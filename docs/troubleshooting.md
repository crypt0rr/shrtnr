# Troubleshooting

`npm run smoke -- https://your-address` often shows what is wrong. Run every command here in the project folder. If you can't solve a problem, [open an issue](https://github.com/crypt0rr/shrtnr/issues), and leave out your owner key and your links.

## Installing

**`npm ci` warns about an unsupported engine, or a command fails with a strange error.** Install [Node](https://nodejs.org/) 24 or later.

**"… running scripts is disabled on this system".** This is Windows PowerShell. Use the Command Prompt instead.

**Cloudflare asks for a long list of permissions.** You weren't signed in, so another command started the sign-in and asks for everything that Wrangler can do. Choose **Cancel**, and run `npm run login` first. It asks only for what this app needs.

**"Timed out waiting for authorization code".** You have two minutes to sign in to Cloudflare, and the browser must run on the same computer as the command. If it doesn't, for example because you work over SSH, run `npm run login -- --device`. It shows an address and a code that you can use in any browser. Then try again.

**"Couldn't find a D1 DB named 'shrtnr'".** On a new installation, run `npm run db:create` first. If you did, or if your short links still work, Wrangler is using another Cloudflare account. Run `npx wrangler logout` and `npm run login`. Then try again and choose the right one. If your short links have stopped working, the database is gone. See [If the database was deleted](operations.md#if-the-database-was-deleted), and don't create a new one.

**"A database with that name already exists".** You have already created it. Go on with `npm run deploy`.

**The new address doesn't open.** Wait a few minutes. A new `workers.dev` name or domain needs some time. If you opened the address too early, your network can remember for up to 30 minutes that it doesn't exist.

**"The database … could not be found".** You created a new database after the old one was lost. See [If the database was deleted](operations.md#if-the-database-was-deleted).

**"The latest version of your Worker isn't currently deployed".** This happens after `wrangler rollback`. Run `npm run deploy`, and then `npm run key` again.

## Signing in

**"That is not the owner key".** Copy the whole key, without quotes. Only the newest key works, so check that your browser didn't fill in an older one. If you lost the key, `npm run key` makes a new one. Your links stay as they are.

**The sign-in form comes back.** After seven days, or after `npm run key`, you have to sign in again. If the form comes back at once, your browser doesn't keep the cookie of the app. Allow cookies for this address. On `http://localhost`, use Chrome or Firefox, because Safari before version 27 refuses the cookie.

**"That form came from another site".** Reload the page and try again. If it stays, a browser extension or a proxy removes the `Origin` header from your request.

## Short links

**"This link doesn't work".** Search for the link in the dashboard. It is missing, disabled or expired. If you deleted it by mistake, see [Restore](operations.md#restore). A link stops at midnight UTC after its last day, which can be earlier or later than midnight where you are. Links to the shortener itself don't work either.

**"Try again in a minute", or "Storage is unavailable" in the dashboard.** The app can't use its database. If this lasts, run `npx wrangler tail --search shrtnr-error` and open a short link. The error says why:

- **"… exceeded D1's free tier daily … limit".** It works again at midnight UTC. See [Costs and limits](operations.md#costs-and-limits).
- **"D1 database … has been deleted".** You can bring it back within 7 days. See [If the database was deleted](operations.md#if-the-database-was-deleted).
- **Anything else.** Look at [Cloudflare's status page](https://www.cloudflarestatus.com/).

**Visitors see "Error 1027".** The app used up the free plan's requests for today. It works again at midnight UTC. See [Costs and limits](operations.md#costs-and-limits).

**A link shows no clicks.** Only visits in a browser count. See [What counts](operations.md#what-counts). If the dashboard says that counting is switched off, `npx wrangler secret delete COUNT_CLICKS` switches it on.

**A monitoring service or the smoke test reports a problem, but a browser opens your short links.** On your own domain, Cloudflare's Bot Fight Mode may be on. It can stop programs that aren't browsers. Open the domain in the Cloudflare dashboard and switch it off under **Security** > **Settings**.
