# Infrastructure

| Piece | Where | Notes |
|---|---|---|
| Source | `github.com/cajual/whatdcdid.com` (public) | `main` is protected by a ruleset; see below |
| Domain | `whatdcdid.com`, registered at GoDaddy on 2026-12-30, expires 2029-12-30 | WHOIS privacy is on (Domains By Proxy) |
| DNS | Cloudflare (`nash` and `harleigh.ns.cloudflare.com`) since 2026-12-30 | Registration stays at GoDaddy; see below |
| Hosting | Railway project `whatdcdid`, Hobby plan | See below and [decision-hosting.md](decision-hosting.md) |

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
- **App service:** not created yet. It is created during the build of project 1, once there is an app to deploy; a service pointed at a repository with no app fails its build. When it exists it deploys from `main`.
- **`HOST` variable:** the web service must set `HOST=0.0.0.0`. Without it the server listens on loopback only, so Railway's proxy and health check cannot reach it. The start script does not set it, because a server run on a developer's machine should not accept connections from the network.
- **Custom domain:** not attached yet. The design attaches it last, at launch, so the half-built site is not public.

The Railway CLI is the npm package `@railway/cli`. The Arch package named `railway` is an unrelated GNOME app.

## DNS and the apex domain

Railway needs two records per custom domain: a CNAME to the target it issues and a TXT record that proves ownership. The domain does not verify with the CNAME alone.

The nameservers were moved from GoDaddy to Cloudflare because GoDaddy cannot put a CNAME (or ALIAS) at the apex, and Railway's documentation names GoDaddy as unsupported for root domains. Cloudflare flattens a CNAME at the apex.

If Cloudflare's proxy is turned on for the record, its SSL/TLS mode must be "Full". Railway's documentation says "Full (Strict)" does not work.
