# Operations

Run every command here in the project folder.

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

Enter `off`. Within about a minute, no visit counts any more. Links keep working, and the totals so far stay visible. To count again:

```sh
npx wrangler secret delete COUNT_CLICKS
```

Every click writes one row to the database. Cloudflare's free plan allows 100,000 a day for your whole account. After that, the database stops until midnight UTC, and your links stop with it. If you get near that number, move to the paid plan or switch counting off.

### Erase clicks

Deleting a link also deletes its clicks. To erase the clicks of all links but keep the links:

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM clicks"
```

For a single link, take its number from the address of its page in the dashboard, such as `/admin/links/12`:

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM clicks WHERE link_id = 12"
```

Cloudflare's automatic backups still contain what you erased, for 7 days on the free plan and 30 days on the paid plan.
