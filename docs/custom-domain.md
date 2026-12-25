# Use your own domain

Your short links start on a `workers.dev` address. On your own domain they are shorter and look like yours, for example `https://go.example.com/guide`.

You need the app, deployed and working, and a domain in the same Cloudflare account. If your domain isn't there yet, [add it to Cloudflare](https://developers.cloudflare.com/dns/zone-setups/full-setup/) first. Then choose a name that you don't use for anything else, such as `go.example.com`.

## Add the domain

1. In the Cloudflare dashboard, open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) and select `shrtnr`.
2. Go to **Settings** > **Domains & Routes** > **Add** > **Custom Domain**.
3. Enter the name, such as `go.example.com`, and select **Add Custom Domain**.

Cloudflare creates the DNS record and the certificate. This can take a few minutes. If Cloudflare refuses the name because it already has a DNS record, delete that record first, but only if nothing uses it.

## Check it

1. Open `https://go.example.com/admin` and sign in with your owner key. You need to sign in once for every address.
2. Bookmark this page. The dashboard copies links for the address you open it on.
3. Run `npm run smoke -- https://go.example.com` in the project folder.

There is nothing to change in the app, and later deployments leave your domain alone. The links you have already shared keep working, because the `workers.dev` address stays. It opens the same links and the same dashboard.

## Good to know

- Certificates are listed in public, so anybody can find the name of your address. Your owner key protects the dashboard, not a secret address.
- To stop using the domain, remove it under **Domains & Routes**. All short links on it stop working. The certificate for `go.example.com` stays until you delete it under **SSL/TLS** > **Edge Certificates**.

## Optional: slow down a flood

Every request counts towards the [daily limit](operations.md#costs-and-limits) of the free plan, even one that the app refuses. On your own domain, Cloudflare can stop a visitor who sends too many before they reach the app. Those requests don't count.

1. In the Cloudflare dashboard, open your domain and go to **Security** > **Security rules** > **Create rule** > **Rate limiting rules**.
2. Give the rule a name, and let it match when **URI Path** **starts with** `/`.
3. Under **When rate exceeds**, enter 100 requests per 10 seconds.
4. Under **Then take action**, choose **Block** for 10 seconds, and select **Deploy**.

On the free plan, a rule can't tell your short links from other websites on the same domain. If you have any, a visitor who loads many files at once can be blocked there too. The rule only slows a flood down, and it doesn't cover your `workers.dev` address.
