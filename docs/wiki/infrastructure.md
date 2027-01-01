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
- A ruleset on `main` requires a pull request (no approvals, since there is one maintainer), requires linear history, and blocks force pushes and deletion. CI runs as the job `ci` in `.github/workflows/ci.yml`. It has been a required status check in the ruleset since 2026-12-30. GitHub Actions ran no jobs for this repository until that afternoon, when the account's billing change took effect, so pull requests 5 to 10 merged on local checks alone. The browser tests run as a second job, `e2e`, required since 2026-12-31.

Signed commits are not required by the ruleset, because GitHub cannot sign rebase merges and the rule would block them.

## Railway

Project `whatdcdid`, with one environment, `production`.

- **Postgres:** a `Postgres` service (Railway's PostgreSQL 18 template) with a 5 GB volume, created 2026-12-30. Other services reach it through the `DATABASE_URL` variable it exposes; reference that variable from the app service instead of copying the value.
- **`web` service:** deploys from `main` on every push. Railway's builder, Railpack, reads the Node version from `.tool-versions` and runs the `build` script. Before each deploy starts, Railway runs `npm run db:migrate` in the new image; if that fails, the deploy stops and the previous one keeps serving. The start command is `npm run start`, and the health check requests `/healthz`.
- **`ingest` service:** the same repository, run as a cron job every 30 minutes (UTC) with the start command `npm run ingest`. It exits when the run is done. Railway skips a run if the previous one has not finished, and does not restart a run that fails; the next scheduled run is the retry.
- **Where the settings live:** `.railway/railway.ts` declares the three services, their commands, the health check, and the schedule. Change that file, then run `railway config plan` to preview and `railway config apply` to apply. Merging the file does not apply it. The `railway` npm package is a development dependency only so that the CLI can read the file. Railway's older `railway.json` format cannot be used: new services cannot opt into it, and Railway stops reading it on 2027-01-01.
- **Variables** are set on each service with `railway variable set`, not in the file, so no value is committed. Both services set `DATABASE_URL` to the reference `${{Postgres.DATABASE_URL}}`. Railpack picks pnpm because `package.json` names it, takes its version from `.tool-versions`, and installs with `pnpm install --frozen-lockfile --prefer-offline`, as the build log of the first pnpm deploy shows (2026-12-31). Railpack copies only `package.json` and the lockfile before it installs, so both services also set `RAILPACK_NODE_INSTALL_PATTERNS` to `pnpm-workspace.yaml`, and the log shows that file copied. It was set before the first pnpm build, so whether the install would stop without it was not tried. Until 2026-12-31 the project used npm and both services set `RAILPACK_NODE_NPM_INSTALL` to `npm ci`; that variable was removed with the change. The start commands in `.railway/railway.ts` still say `npm run`: npm is part of every Node image, it only runs the script, and keeping it means the services start whether or not the image has pnpm. `web` also sets `HOST`. `ingest` also sets `CONGRESS_API_KEY`, an api.data.gov key; the same key is accepted by GovInfo, Regulations.gov, and the FEC API. `EXPLAINERS=on` and `ANTHROPIC_API_KEY` on `ingest` are optional and together turn on the [explainers](integration-explainers.md#turning-it-on), which cost money.
- **`HOST` variable:** the web service must set `HOST=0.0.0.0`. Without it the server listens on loopback only, so Railway's proxy and health check cannot reach it. The start script does not set it, because a server run on a developer's machine should not accept connections from the network.
- **Address:** `web` has a Railway-generated address, which is not public and is not written here. `railway domain list --service web` prints it.
- **Custom domain:** `whatdcdid.com` was attached to `web` on 2026-12-30, earlier than the design planned, because Cloudflare was already answering for the domain with a 525 error. `railway domain status <id>` prints the two DNS records Railway wants. The site is public from the moment those records exist in Cloudflare.
- **Deploys:** a merge to `main` deploys both services. That depends on Railway's GitHub App having access to this repository (GitHub, Settings, Applications, Railway App). Without it Railway can still build the repository when asked, but never hears about a push, and the service's Source settings show "Could not load branches". That was the state until 2026-12-30. To deploy by hand: `railway service redeploy --service web --from-source --yes`, and the same for `ingest`.
- **Region:** all three services run in Railway's US East region. The project was created in Singapore and moved on 2026-12-30, while the database was empty. `.railway/railway.ts` must name the region by its ID, `us-east4-eqdc4a`: the alias `us-east` is accepted, but a deploy to it never starts.
- **Running the ingest by hand:** `railway cron run --service ingest --yes`, then `railway cron list --service ingest` for the result and `railway logs --service ingest` for the output.

Checked on 2026-12-30: `/healthz` returned 200, a run triggered by hand logged `heartbeat succeeded` and the home page then showed its time, and a run with an invalid `DATABASE_URL` exited with an error naming the variable. The schedule fires without help: four runs started within three minutes of the half hour that afternoon.

The Railway CLI is the npm package `@railway/cli`. The Arch package named `railway` is an unrelated GNOME app.

The [security headers](security-headers.md) come from the application, not from a setting here.

## DNS and the apex domain

Railway needs two records per custom domain: a CNAME to the target it issues and a TXT record that proves ownership. The domain does not verify with the CNAME alone.

The nameservers were moved from GoDaddy to Cloudflare because GoDaddy cannot put a CNAME (or ALIAS) at the apex, and Railway's documentation names GoDaddy as unsupported for root domains. Cloudflare flattens a CNAME at the apex.

If Cloudflare's proxy is turned on for the record, its SSL/TLS mode must be "Full". Railway's documentation says "Full (Strict)" does not work.
