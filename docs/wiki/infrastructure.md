# Infrastructure

| Piece | Where | Notes |
|---|---|---|
| Source | `github.com/cajual/whatdcdid.com` (public) | `main` is protected by a ruleset; see below |
| Domain | `whatdcdid.com`, registered at GoDaddy on 2026-12-30, expires 2029-12-30 | WHOIS privacy is on (Domains By Proxy) |
| DNS | GoDaddy nameservers as of 2026-12-30 | Must move before the apex can point at Railway; see below |
| Hosting | Railway | See [decision-hosting.md](decision-hosting.md) |

## GitHub repository settings

Set on 2026-12-30 through the API, so they are not visible in the code:

- Merge commits are disabled; squash and rebase are allowed. Head branches are deleted on merge.
- The GitHub wiki and Projects tabs are off. This directory is the wiki.
- Secret scanning, push protection, and Dependabot alerts are on.
- A ruleset on `main` requires a pull request (no approvals, since there is one maintainer), requires linear history, and blocks force pushes and deletion. There are no required status checks yet because there is no CI; add them to the ruleset when CI exists.

Signed commits are not required by the ruleset, because GitHub cannot sign rebase merges and the rule would block them.

## DNS and the apex domain

Railway needs two records per custom domain: a CNAME to the target it issues and a TXT record that proves ownership. The domain does not verify with the CNAME alone.

GoDaddy's nameservers cannot put a CNAME (or ALIAS) at the apex, and Railway's documentation names GoDaddy as unsupported for root domains. Railway's recommended fix is to move the nameservers to Cloudflare, which flattens a CNAME at the apex. The registration stays at GoDaddy; only the nameservers change.

If Cloudflare's proxy is turned on for the record, its SSL/TLS mode must be "Full". Railway's documentation says "Full (Strict)" does not work.
