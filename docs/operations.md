# Operations

[Upgrade](#upgrade) · [Back up](#back-up) · [Restore](#restore) · [Go back to an earlier version](#go-back-to-an-earlier-version) · [Change the owner key](#change-the-owner-key) · [See whether it works](#see-whether-it-works) · [Clicks](#clicks) · [Costs and limits](#costs-and-limits) · [Remove the app](#remove-the-app)

Run every command here in the project folder. In these commands, `DB` stands for the app's database. If a command asks whether to proceed, answer `y`.

## Upgrade

First [save a copy of your links](#your-own-copy). Then take the newest version from the [releases page](https://github.com/crypt0rr/shrtnr/releases), and use it here instead of `v1.0.0`. `git describe --tags` shows the version you have.

```sh
git fetch --tags
git checkout v1.0.0
npm ci
npm run deploy
npm run smoke -- https://your-address
```

Git may say that you are in a "detached HEAD" state. That is fine here. Your short links keep working during the upgrade. `npm run deploy` changes the database first. If that fails, it undoes the change and stops, and the version you had keeps running.

To hear about new versions, open the [project on GitHub](https://github.com/crypt0rr/shrtnr) and choose **Watch** > **Custom** > **Releases**.

## Back up

### Cloudflare's history

Cloudflare keeps the history of your database, for 7 days on the free plan and 30 days on the paid plan. There is nothing to set up.

### Your own copy

```sh
npx wrangler d1 export DB --remote --output=../shrtnr-2026-12-25.sql
```

Do this once a month and before every upgrade. Put the date in the name, so that a new copy doesn't replace an older one. The file ends up next to the project folder. It contains all your links, so keep it private. The command also prints an address where anybody can download that file for an hour, so don't share its output.

Short links stop for a moment while the export runs. For a few links, that is about a second.

## Restore

If you only deleted a link by mistake, make it again with the same slug. Just its clicks are lost. If you don't remember where it went, look for the slug in [your own copy](#your-own-copy).

For everything else, use Cloudflare's history. If that doesn't go back far enough, use your own copy.

### From Cloudflare's history

This puts the whole database back to how it was at a moment that you choose:

```sh
npx wrangler d1 time-travel restore DB --timestamp=2026-12-25T12:00:00Z
```

The `Z` means that the time is in UTC. For the time on your own clock, replace the `Z` with your difference from UTC, such as `+01:00` or `-05:00`.

You lose everything from after that moment: new links, changes and clicks. The last line that the command prints has a bookmark. Keep it, because it undoes the restore:

```sh
npx wrangler d1 time-travel restore DB --bookmark=THE-BOOKMARK
```

### From your own copy

Put the name of your own file in the second command before you start. The first command removes everything that is in the database now, and the second one loads your copy. In between, visitors see "Try again in a minute". If the second command fails, run both again, or go back with [Cloudflare's history](#from-cloudflares-history).

Loading writes three rows for every link, and one more for every day on which it was clicked. The free plan allows 100,000 a day. If your copy is larger, use Cloudflare's history or move to the paid plan first.

```sh
npx wrangler d1 execute DB --remote --command "DROP TABLE IF EXISTS clicks; DROP TABLE IF EXISTS links; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS d1_migrations"
npx wrangler d1 execute DB --remote --file=../shrtnr-2026-12-25.sql
```

For a new installation, follow the [README](../README.md) and load your copy between `npm run db:create` and `npm run deploy`. You don't need the first command there.

### After every restore

1. Run `npm run deploy`. It adds tables that an older copy doesn't have yet.
2. Run `npm run key`. Sessions that you ended come back with the old data, and a new key ends them for good.
3. Look through your links. The ones you changed, disabled or deleted since then are back as they were.

### If the database was deleted

Then short links stop working, and `npm run deploy` advises you to create a new database. Don't do that. The app still looks for the lost one, so a new one doesn't help, even with the same name.

1. If you did create a new one, delete it again with `npx wrangler d1 delete DB`. Then run `git checkout wrangler.jsonc`, because Wrangler may have added the new one to that file.
2. Run `npx wrangler tail --search shrtnr-error` and open one of your short links. The error contains the ID of the lost database.
3. Within 7 days, bring that database back with Cloudflare's other command-line tool:

   ```sh
   npx cf auth login --scopes account:read user:read d1:write
   npx cf d1 undelete THE-DATABASE-ID
   ```

   Then [save a copy](#your-own-copy), because Cloudflare's history starts again at this moment.

4. If it is too late for that, run `npx wrangler delete` to remove the app as well. Then start again [from your own copy](#from-your-own-copy), as for a new installation. If you had [your own domain](custom-domain.md), add it again.

## Go back to an earlier version

Use the commands for an [upgrade](#upgrade) with the earlier version. If you don't remember its number, `git checkout -` returns to the one you had before. Earlier versions work with the newer tables, so you keep your links and clicks.

Don't use `wrangler rollback`. It also brings back the owner key of that time, and you can't change the key again until the next deployment.

## Change the owner key

```sh
npm run key
```

Within about a minute, this signs out every browser. Your links stay as they are. Do it when you lost the key, or when somebody else may have it.

After losing a computer, start in your [Cloudflare profile](https://dash.cloudflare.com/profile). Revoke that computer under **Sessions**, and Wrangler under [**Connected Applications**](https://dash.cloudflare.com/profile/access-management/authorization), also `cf` if it is there. Then run `git clone`, `npm ci` and `npm run login` from the [README](../README.md#deploy-it) on another computer, and `npm run key`.

Whoever controls your Cloudflare account controls the app, so protect that account with two-factor sign-in.

## See whether it works

- `npm run smoke -- https://your-address` checks the app from the outside. With your owner key, it also makes a link called `smoke-test`, uses it and deletes it.
- To be warned when something breaks, let a monitoring service send a HEAD request to one of your short links and expect status 302. That checks the address, the app and the database, and doesn't count as a click.
- `npx wrangler tail --search shrtnr-error` shows errors as they happen. The app's own messages never contain a slug, a destination or anything about your visitors, but Cloudflare adds the address that was asked for.
- Cloudflare keeps these errors for up to 7 days. Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages), select `shrtnr`, then **Observability**, and search for `shrtnr-error`.

## Clicks

### What counts

A click is one visit to a working short link in a browser. The dashboard shows the total for every link. The page of a link also shows the last 30 days, with each day in UTC.

These don't count: most bots and link previews, programs such as `curl`, images and frames on other pages, and links that a browser loads in advance. The app decides that by two headers that browsers send, `Sec-Fetch-Dest` and `Sec-Purpose`. It doesn't look at the visitor's address, their browser or the page they came from, and saves nothing about them.

The numbers are good, not exact:

- A scanner that uses a real browser counts, and so do your own visits.
- Browsers from before 2023 may not count.
- A visit doesn't count if Chrome had already loaded the link in advance.

### Switch counting off

```sh
npx wrangler secret put COUNT_CLICKS
```

Enter `off`. Within about a minute, no visit counts any more, and the dashboard says so. Links keep working, and the totals so far stay visible. To count again:

```sh
npx wrangler secret delete COUNT_CLICKS
```

### Erase clicks

Deleting a link also deletes its clicks. The next command erases the clicks of all links but keeps the links. It writes one row per link for every day on which it was clicked, and that counts towards the [daily limit](#costs-and-limits):

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM clicks"
```

For a single link, take its number from the end of its address in the dashboard, such as `/admin/links/12`:

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM clicks WHERE link_id = THE-NUMBER"
```

[Cloudflare's history](#cloudflares-history) still contains what you erased, for 7 or 30 days.

## Costs and limits

The free plan is enough for about 50,000 visits a day. A day with twice as many uses up its limits. They apply to your whole Cloudflare account, so other apps in it use them too:

| Free plan | Limit per day | What the app uses |
|---|---|---|
| Requests | 100,000 | One per visit, and one per page of the dashboard |
| Database rows written | 100,000 | One per counted click |
| Database rows read | 5 million | One or two per visit. A page of the list reads about 10,000 after a year of daily clicks |

Once the requests are used up, visitors see Cloudflare's error 1027. Once a limit of the database is reached, Cloudflare emails you, and short links say "Try again in a minute". Everything works again at midnight UTC.

If you don't want to wait, or need more visits, move to the [paid plan](https://developers.cloudflare.com/workers/platform/pricing/). It starts at $5 a month, and usually lifts the limits of the database within minutes. Nothing changes in the app.

## Remove the app

[Save a copy](#your-own-copy) if you want to keep your links. Then delete the app and its database, in this order:

```sh
npx wrangler delete
npx wrangler d1 delete DB
```

All your short links stop working at once. If the first command ends with an error about `kv/namespaces`, the app is gone all the same. The error is only about a permission that `npm run login` doesn't ask for.

If you used your own domain, open it in the Cloudflare dashboard. Delete the rate limiting rule, if you made one. Under **SSL/TLS** > **Edge Certificates**, delete only the certificate for the name you used, such as `go.example.com`. If you used the domain itself, that is the one of type **Advanced**.
