# Use your own domain

Your short links start on a `workers.dev` address. On your own domain they are shorter and look like yours, for example `https://go.example.com/guide`.

You need the app, deployed and working, and a domain in the same Cloudflare account. If your domain isn't there yet, [add it to Cloudflare](https://developers.cloudflare.com/dns/zone-setups/full-setup/) first. Then choose a name that has no website yet, such as `go.example.com`. If you have a domain just for short links, use the domain itself. Its email keeps working, unless its `MX` record points to the domain itself.

## Add the domain

1. In the Cloudflare dashboard, open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) and select `shrtnr`.
2. Open the **Domains** tab and select **Add Domain**.
3. Choose your domain, such as `example.com`. Cloudflare finds nothing if you type the full name `go.example.com` here.
4. Under **Subdomain**, enter `go`. Leave it empty to use the domain itself.
5. Under **Enable for**, choose **Production**. Then select **Add domain**.

Cloudflare creates the DNS record and the certificate. Give it a few minutes before you open the address. If you are too early, your network can remember for up to 30 minutes that the address doesn't exist.

If Cloudflare refuses the name because it already has a DNS record, open your domain and go to **DNS** > **Records**. Delete the `A`, `AAAA` or `CNAME` record for that name, but only if nothing uses it, and add the domain again. A domain that is new to Cloudflare often has such a record for the parking page of the company where you bought it.

## Check it

1. Open `https://go.example.com/admin` and sign in with your owner key. You need to sign in once for every address.
2. Bookmark this page. The dashboard copies links for the address you open it on.
3. Run `npm run smoke -- https://go.example.com` in the project folder.

There is nothing to change in the app. Later deployments leave your domain alone, even though `npm run deploy` only shows the `workers.dev` address. That address stays, so the links you have already shared keep working. It opens the same links and the same dashboard.

## Good to know

- Certificates are listed in public, so anybody can find the name of your address. Your owner key protects the dashboard, not a secret address.
- To stop using the domain, remove it on the **Domains** tab. All short links on it stop working. The certificate for `go.example.com` stays until you delete it under **SSL/TLS** > **Edge Certificates**. If you used the domain itself, delete the certificate of type **Advanced**. The **Universal** one also serves your subdomains.

## Optional: slow down a flood

Every request counts towards the [daily limit](operations.md#costs-and-limits) of the free plan, even one that the app refuses. On your own domain, Cloudflare can stop a visitor who sends too many before they reach the app. Those requests don't count.

1. In the Cloudflare dashboard, open your domain and go to **Security** > **Security rules** > **Create rule** > **Rate limiting rules**.
2. Give the rule a name, and let it match when **URI Path** **starts with** `/`.
3. Under **When rate exceeds**, enter 100 requests per 10 seconds.
4. Under **Then take action**, choose **Block** for 10 seconds, and select **Deploy**.

On the free plan, a rule can't tell your short links from other websites on the same domain. If you have any, a visitor who loads many files at once can be blocked there too. The rule only slows a flood down, and it doesn't cover your `workers.dev` address.
