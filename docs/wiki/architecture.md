# Architecture

What DC Did is two processes that share one Postgres database. The web server renders pages from the database and never calls an official feed. The ingest command, `npm run ingest`, reads the feeds, writes to the database, and exits. A slow or broken feed therefore cannot slow down or break a page.

This page describes the ingest framework and how a page fails when the database does. There are two sources so far. `heartbeat` fetches and writes nothing, and the home page reads its latest successful run to show when the data was last updated. `members` loads the members of the Congresses the site covers, which no page shows yet. Railway runs the command every 30 minutes.

## One transaction per source

A source is one feed, or one part of a feed, that can fail without affecting the others. The command runs the sources one after another, each in its own transaction. If a source throws, everything it wrote in that run is rolled back, and the next source still runs.

Each run also has a row in `ingest_runs`, which starts as `running` and ends as `succeeded`, `failed`, or `skipped`. That row is written outside the source's transaction, because a rollback would otherwise erase the record of the failure along with the data. The recorded error starts with the underlying reason, has the Congress.gov key, and anything else that looks like an API key, replaced with `REDACTED`, and is cut to 2,000 characters.

There are no alerts. Ryan decided on 2026-12-30 that a side project does not need them yet. A failed run shows in `ingest_runs`, in the service log, and in the command's exit code, which is 1 if any source failed.

## Limits on a run

Two limits keep one run from going on too long. A source that stops at either one still succeeds: what it fetched is committed, and its next run continues from there.

- **Requests:** a source's `requestBudget` is the most Congress.gov requests it may send in one run. A source that does not set one cannot send any. `members` has 500, which is fewer than the 557 members listed on 2026-12-30, so filling an empty database takes two runs.
- **Time:** `ctx.deadline` is 20 minutes after the command started, and every source gets the same one. Railway skips a scheduled run while the previous one is still going, so the limit leaves ten minutes for the work in progress to finish. A source has to compare the deadline with `ctx.clock()` itself, because nothing stops it from outside. `members` checks before each detail, but not while it reads the lists.

`members` also stops, and still succeeds, when a request for a detail fails in a way that may be gone by the next run: a timeout, a lost connection, a 429, or a 5xx. Otherwise one timeout would throw away up to 497 fetched details. Any other failed detail, such as a 404 or a response that does not match its schema, fails the run and rolls it back. So does any failure while reading the lists, which means that an outage of the API still shows as failed runs.

The run's `summary` says why `members` stopped: `stoppedBy` is `budget`, `deadline`, or `api-error`, and null when no listed member was left waiting for a detail. After an `api-error`, `stoppedAt` is the Bioguide ID of the member whose request failed, and `stoppedStatus` is the HTTP status, or null if no response arrived. The error's text is not kept. The next run asks for the same members in the same order, so a member whose detail always failed with a 5xx would hold up everyone after it while the runs still succeeded. The sign would be the same `stoppedAt` in run after run.

The first run of `members` against the live API, on 2026-12-30, sent 500 requests in 68 seconds.

## Overlapping and interrupted runs

Each run takes a Postgres advisory lock (a lock on a number, here a hash of the source's id) that lasts as long as its transaction. If another run of the same source holds the lock, the new run is recorded as `skipped` and does nothing.

A process that is killed leaves its row at `running`. The next run of that source that gets the lock marks such a row `failed` with the error `interrupted`, but only if the row started more than an hour earlier. Getting the lock does not prove that the other run is dead, because a run releases the lock when its transaction commits and writes its final status just after. The hour assumes that runs start every 30 minutes, so reconsider it if the schedule changes.

A run that starts in that same moment does not see the other run's success yet, so it fetches some records a second time. This does no harm as long as every source upserts by natural key.

## How "last updated" is computed

`lastUpdated` in `src/ingest/freshness.ts` takes the sources a page draws on, finds when the latest successful run of each one finished, and returns the oldest of those times. Failed and skipped runs do not count, so a failed run never makes old data look fresh. If any of the sources has never succeeded, the result is `null`.

## When a page cannot be rendered

Every database query a page needs runs in that page's own frontmatter, never in a layout or component. Astro waits for the page's frontmatter before it starts the response, but it renders the components inside the page while the response is already being sent, when the status can no longer change. A query that fails in a component would therefore cut the page off part-way instead of producing an error page.

If the database cannot be reached, the reader gets a "temporarily unavailable" page with status 503. That covers a refused, lost, or timed-out connection, and a Postgres server that is out of resources, starting up, or shutting down; `src/lib/unavailable.ts` has the exact list. Any other error, such as a query on a missing table, stays a 500, so that a bug is not mistaken for a short outage. One gap is known: only connecting has a time limit (5 seconds) and queries have none yet, so if the database stops answering after the connection is made, the page waits instead of returning a 503.

A missing or invalid `DATABASE_URL` does not stop the server from starting, because Astro loads the middleware that checks it on the first request. Every request rendered by Astro then gets a 500, including `/healthz`, and the log names the variable.

## Adding a source

1. Create a file in `src/ingest/sources/` that exports a `Source`: an `id` and a `run` function. The id is stored in `ingest_runs` and is what a page passes to `lastUpdated`, so changing it later discards the source's history.
2. In `run`, make every write through `ctx.tx`. A write made any other way is not rolled back when the source fails.
3. Use `ctx.fetch` and `ctx.now` instead of the global `fetch` and `new Date()`, so that tests can replace them. `ctx.fetch` also gives up on a request after 30 seconds, whereas the global `fetch` could wait on a feed that never answers and hold the source's lock the whole time.
4. Use `ctx.since`, the start time of the source's last successful run, to fetch only what changed. It is `null` before the first success.
5. Upsert by natural key, because a record can be fetched twice.
6. For the Congress.gov API, set `requestBudget` and use the client in `ctx.congress` with the schemas in `src/congress/schemas.ts`, instead of calling `ctx.fetch` yourself. [Congress.gov API](integration-congress-api.md) describes both. If the source makes many requests, stop when `ctx.congress.remaining` runs out or `ctx.clock()` reaches `ctx.deadline`.
7. Throw when a response is not what you expect. The run then fails and none of its data reaches a page.
8. Return what to keep in the run's `summary`: counts such as `{ bills: 12 }`, and a short reason if the source stopped early.
9. Add the source to the list in `src/ingest/registry.ts`, after `members` if its rows refer to members.

## Migrations and a running ingest

Only the `web` service applies migrations, before each of its deploys starts. `npm run db:migrate` holds a Postgres advisory lock while it works, so two deploys that overlap apply migrations one after the other instead of both trying the same one.

Both services deploy from the same push, and nothing makes `ingest` wait for the migration. Two things follow:

- An ingest run that begins while a migration is still in progress can fail once. Its writes roll back, the run is recorded as failed, and the next run succeeds.
- If a migration fails, Railway keeps the previous `web` deploy, but `ingest` is already on the new code. Its runs fail every 30 minutes until the migration is fixed and deployed. Nothing alerts anyone; the sign is a "Data last updated" time that stops advancing, and failed runs in `ingest_runs`. This is accepted while the site is not public, and has to be closed before launch.
