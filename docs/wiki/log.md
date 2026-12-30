# Log

## [2026-12-30] create | Wiki started

Added the index, the infrastructure page, and the hosting decision.

## [2026-12-30] update | Railway project and Cloudflare DNS

Recorded the Railway project and Postgres service, and the nameserver move to Cloudflare, in the infrastructure page.

## [2026-12-30] decision | Design for project 1 approved

Ryan approved the foundation and Congress design. Indexed it here; it records the stack choice and the alternatives rejected.

## [2026-12-30] create | Writing guide

Added `docs/writing-guide.md` at Ryan's request and indexed it. `CLAUDE.md` now tells agents to read it before writing prose.

## [2026-12-30] create | Conventions

Added the conventions page along with the toolchain, the empty Astro site, and CI.

## [2026-12-30] decision | Claude merges pull requests

Ryan decided that Claude merges pull requests on Ryan's behalf, including ones that change project rules, CI, or deploy configuration. Explainer content, and any change that touches auth or payments or deletes data, still needs Ryan's approval before it merges. The full rule is in `CLAUDE.md`.

## [2026-12-30] update | Database tests and local database

Described the two test projects, the local Postgres container, and how scripts read `.env` in the conventions page.

## [2026-12-30] create | Architecture

Added the architecture page along with the ingest framework, and noted in the conventions page that `ingest` reads `.env`.

## [2026-12-30] update | Request timeout for sources

Added to the architecture page that sources must use `ctx.fetch`, which gives up on a request after 30 seconds.

## [2026-12-30] update | Failed pages

Added to the architecture page why every query runs in a page's own frontmatter, which failures become a 503 or a 500, and what an invalid `DATABASE_URL` does.

## [2026-12-30] update | Railway web and ingest services

Created the `web` and `ingest` services and recorded how they are configured on the infrastructure page. The settings are declared in `.railway/railway.ts`, because Railway is retiring `railway.json`.

## [2026-12-30] plan | Members and bills data

Wrote the plan for ingesting members and bills. The pages are a separate plan, written after the mockup round. Recorded six API responses as fixtures. The bulk bill-status files were considered as a source and rejected because they lag the API.
