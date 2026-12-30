# Infrastructure

| Piece | Where | Notes |
|---|---|---|
| Source | `github.com/cajual/whatdcdid.com` (public) | `main` is protected by a ruleset; see below |
| Domain | `whatdcdid.com`, registered at GoDaddy on 2026-12-30, expires 2029-12-30 | WHOIS privacy is on (Domains By Proxy) |
| DNS | Cloudflare (`nash` and `harleigh.ns.cloudflare.com`) since 2026-12-30 | Registration stays at GoDaddy; see below |
| Hosting | Railway project `whatdcdid`, Hobby plan: `Postgres`, `web`, and `ingest` services | See below and [decision-hosting.md](decision-hosting.md) |

## GitHub repository settings

Set on 2026-12-30 through the API, so they are not visible in the code:

- Merge commits are disabled; squash and rebase are allowed. Head branches are deleted on merge.
- The GitHub wiki and Projects tabs are off. This directory is the wiki.
- Secret scanning, push protection, and Dependabot alerts are on.
- A ruleset on `main` requires a pull request (no approvals, since there is one maintainer), requires linear history, and blocks force pushes and deletion. CI runs as the job `ci` in `.github/workflows/ci.yml`. It is not a required status check yet; it becomes one when it is added to the ruleset, after the pull request that introduces it merges.

Signed commits are not required by the ruleset, because GitHub cannot sign rebase merges and the rule would block them.

## Railway

Project `whatdcdid`, with one environment, `production`.

- **Postgres:** a `Postgres` service (Railway's PostgreSQL 18 template) with a 5 GB volume, created 2026-12-30. Other services reach it through the `DATABASE_URL` variable it exposes; reference that variable from the app service instead of copying the value.
- **`web` service:** deploys from `main` on every push. Railway's builder, Railpack, reads the Node version from `.tool-versions` and runs the `build` script. Before each deploy starts, Railway runs `npm run db:migrate` in the new image; if that fails, the deploy stops and the previous one keeps serving. The start command is `npm run start`, and the health check requests `/healthz`.
- **`ingest` service:** the same repository, run as a cron job every 30 minutes (UTC) with the start command `npm run ingest`. It exits when the run is done. Railway skips a run if the previous one has not finished, and does not restart a run that fails; the next scheduled run is the retry.
- **Where the settings live:** `.railway/railway.ts` declares the three services, their commands, the health check, and the schedule. Change that file, then run `railway config plan` to preview and `railway config apply` to apply. Merging the file does not apply it. The `railway` npm package is a development dependency only so that the CLI can read the file. Railway's older `railway.json` format cannot be used: new services cannot opt into it, and Railway stops reading it on 2027-01-01.
- **Variables** are set on each service with `railway variable set`, not in the file, so no value is committed. Both services set `DATABASE_URL` to the reference `${{Postgres.DATABASE_URL}}` and `RAILPACK_NODE_NPM_INSTALL` to `npm ci`; without the second, Railpack installs with `npm install`, which may change the lockfile's versions. `web` also sets `HOST`.
- **`HOST` variable:** the web service must set `HOST=0.0.0.0`. Without it the server listens on loopback only, so Railway's proxy and health check cannot reach it. The start script does not set it, because a server run on a developer's machine should not accept connections from the network.
- **Address:** `web` has a Railway-generated address, which is not public and is not written here. `railway domain list --service web` prints it.
- **Custom domain:** not attached yet. The design attaches it last, at launch, so the half-built site is not public.
- **Region:** all three services run in Railway's US East region. The project was created in Singapore and moved on 2026-12-30, while the database was empty. `.railway/railway.ts` must name the region by its ID, `us-east4-eqdc4a`: the alias `us-east` is accepted, but a deploy to it never starts.
- **Running the ingest by hand:** `railway cron run --service ingest --yes`, then `railway cron list --service ingest` for the result and `railway logs --service ingest` for the output.

Checked on 2026-12-30: `/healthz` returned 200, a run triggered by hand logged `heartbeat succeeded` and the home page then showed its time, and a run with an invalid `DATABASE_URL` exited with an error naming the variable.

The Railway CLI is the npm package `@railway/cli`. The Arch package named `railway` is an unrelated GNOME app.

## DNS and the apex domain

Railway needs two records per custom domain: a CNAME to the target it issues and a TXT record that proves ownership. The domain does not verify with the CNAME alone.

The nameservers were moved from GoDaddy to Cloudflare because GoDaddy cannot put a CNAME (or ALIAS) at the apex, and Railway's documentation names GoDaddy as unsupported for root domains. Cloudflare flattens a CNAME at the apex.

If Cloudflare's proxy is turned on for the record, its SSL/TLS mode must be "Full". Railway's documentation says "Full (Strict)" does not work.
