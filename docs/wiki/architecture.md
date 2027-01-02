# Architecture

What DC Did is two processes that share one Postgres database. The web server renders pages from the database and never calls an official feed. The ingest command, `pnpm run ingest`, reads the feeds, writes to the database, and exits. A slow or broken feed therefore cannot slow down or break a page.

This page describes the ingest framework and how a page fails when the database does. These are the sources that this page covers. `heartbeat` fetches and writes nothing, and no page reads it. `members` loads the members of the Congresses the site covers, `bills` loads their bills with actions, cosponsors, and summaries, `votes` loads the [roll-call votes](integration-votes.md) of both chambers, `presidential-documents` loads what the president signed from the [Federal Register](integration-federal-register.md), `supreme-court` loads the [Court's opinions and argued cases](integration-supreme-court.md), `treasury` loads [the national debt and the monthly statements](integration-treasury.md), and `explainers` has a model [explain the opinions](integration-explainers.md). Railway runs the command every 30 minutes.

## One transaction per source

A source is one feed, or one part of a feed, that can fail without affecting the others. The command runs the sources one after another, each in its own transaction. If a source throws, everything it wrote in that run is rolled back, and the next source still runs. A source can also return an `IncompleteRun` with an error and a summary, when part of what it had to read is missing and the rest is good. Then its writes are committed, but the run is recorded as failed, so `since` and the time of the last update do not move. Such a run is the only failed one with a summary, and code that reads a summary to say what the site has must ask for succeeded runs only.

Each run also has a row in `ingest_runs`, which starts as `running` and ends as `succeeded`, `failed`, or `skipped`. That row is written outside the source's transaction, because a rollback would otherwise erase the record of the failure along with the data. The recorded error starts with the underlying reason, has the Congress.gov key, and anything else that looks like an API key, replaced with `REDACTED`, and is cut to 2,000 characters.

There are no alerts. Ryan decided on 2026-12-30 that a side project does not need them yet. A failed run shows in `ingest_runs` and in the service log, and most failures also in the command's exit code.

### The exit code

Railway reports a run that exits with 1 as a crash and sends Ryan an email. So the command exits with 1 only if a failure needs someone to look at it. A source's failure does not count if both of these hold:

- **An outside service was unavailable for now.** The source failed because of a `RequestError` whose `isTransient` is true: a 429, a 5xx, a timeout, or a network error.
- **The source last succeeded at most 6 hours ago**, by the time its run finished in `ingest_runs`.

Every other failure gives 1: a 4xx such as a revoked key, an answer that does not match its schema, a failed check, a database error, a fault in our code, and an outage that has kept a source from succeeding for more than 6 hours.

The reason is the night of 2027-01-02. Congress.gov did not answer for about 90 minutes, three runs exited with 1, and Railway's emails arrived at 3 am. Nothing was wrong with our code, and the next run caught up. With the limit of 6 hours, a long outage is still reported.

Only the exit code changed. The run's row in `ingest_runs` still says `failed` and has the error, and "last updated" does not move. The log line of a failure that did not count ends by saying so, with the time of the last success. `judgeResults` in `src/ingest/exit.ts` makes the decision.

`runSource` finds the request error by following the causes of what the source threw, and the first one it meets decides. A source that catches a request error and throws another must therefore pass it on as the `cause`, or the failure counts. An `IncompleteRun` has only the text of its error, so a source that returns one because of such a request has to set its `isTransient`. No source does today: theirs report lists that are too short, docket pages that failed in three runs, and faults of the explainers' account or code, which all count.

Two kinds of outage still give 1. If the service fails only some requests, so that ten or more records fail for the first time and outnumber the good ones, the source throws an error of its own about the records. And a list that arrives with records missing is a short list, whatever the reason.

## Fetch first, write last

A source finishes every request before it first uses its transaction. Postgres keeps a lock on each table a transaction has touched, even one it only read, until the transaction ends. A source that wrote as it fetched could therefore hold its tables for the full 20 minutes a run may take. A deploy whose migration alters one of them would wait for the run or deadlock with it, and page reads of that table would queue behind the migration.

So a source has two phases. In the first it makes its requests, reads what it needs from the database through `ctx.db`, which is outside the transaction, and keeps the results in memory. In the second it writes everything through `ctx.tx`. The writes are still one transaction, so a failed write rolls all of them back unless the source put it in a savepoint.

There are two exceptions. Before their first request, `bills` fills [milestone dates](data-model.md#milestone-dates) from actions already stored, and `votes` [classifies stored votes again](integration-votes.md#how-a-run-works) if the rules have changed. Both use short transactions of their own that are committed before any request is sent. They hold no lock while the source waits on the network, and they stay if the run then fails.

The other is [`explainers`](integration-explainers.md#how-a-run-works), where each answer costs money. It stores each one through `ctx.db` as it arrives, in a single statement that is committed before the next request, so a run that is killed does not pay for it again. Once something is stored, the source returns an `IncompleteRun` and does not throw, so that the run's summary counts it.

The framework keeps to the same rule and reads the last successful run outside the transaction. The transaction is open during the first phase and holds only the advisory lock described under [Overlapping and interrupted runs](#overlapping-and-interrupted-runs), which is not a lock on a table.

## Limits on a run

Two limits keep one run from going on too long. A source that stops at either one still succeeds: what it fetched is committed, and its next run continues from there. Two sources fail instead, because they cannot continue: `presidential-documents` [if its list is still incomplete](integration-federal-register.md#how-a-run-works), and `supreme-court` [if the deadline has passed before it begins](integration-supreme-court.md#how-a-run-works). `supreme-court` also fails, with its writes kept, [when no docket page could be read in three runs](integration-supreme-court.md#when-the-docket-pages-fail-a-run).

- **Requests:** a source's `requestBudget` is the most Congress.gov requests it may send in one run. A source that does not set one cannot send any. `members` has 500, which is fewer than the 557 members listed on 2026-12-30, so filling an empty database takes two runs. `bills` has 6,000; [Loading bills](#loading-bills) explains how it spends them. `votes` has 2,000 for the House. The Senate's files are not part of the API, and a run fetches at most 300 of them besides the lists. `presidential-documents` sends no request to that API and at most 20 to the Federal Register; so far it has needed one. `supreme-court` sends four requests for lists and at most 20 for docket pages, to the Court's website. `explainers` tries at most five opinions, each with one request to the Court's website and one to the Claude API, and sends the API at most 30 requests in 24 hours.
- **Time:** `ctx.deadline` is 20 minutes after the command started, and every source gets the same one. Railway skips a scheduled run while the previous one is still going, so the limit leaves ten minutes for the work in progress to finish. A source has to compare the deadline with `ctx.clock()` itself, because nothing stops it from outside. `members`, `bills`, and `votes` check before each record's detail, but not while they read the lists. A list that [skipped records](integration-congress-api.md#a-list-can-skip-records) ends the run of any of the three as failed, with its other work kept. `supreme-court` checks before its first request and before each docket page, and runs before `bills` and `votes`, which can use all the time. `explainers` runs before them too. It starts an opinion only if nine minutes are left, because a request to the model can take eight, so it ends by the deadline. A slow API can still take all of the time that `bills` and `votes` would have had.

The rest of this section describes `members` and `bills`, which share the code for it in `src/ingest/details.ts`. A record here is a member or a bill, and a bill's detail includes its actions, cosponsors, and summaries.

`votes` uses the same code, but it has no column to record a failure. Its summary carries a list of the failed votes to the next run instead, which tries them last and does not count them as new failures. The stored votes that have not changed count as read without a fault, as for `bills`, but a run in which ten or more votes failed for the first time and none was stored fails. [Failed votes](integration-votes.md#failed-votes) has the details. These rules fail a run only for the House. A fault in the Senate's files is [named in the summary](integration-votes.md#how-the-senate-half-works) of a run that succeeds, so that the House's votes are kept.

A source skips a record whose detail fails: a request that times out or gets an error status, a response that does not match its schema or is for another record, or a value that Postgres rejects, such as a cosponsor who is not in `members`. Nothing from that detail is stored, the record is marked with the time of the failure (`detail_failed_at`), the next run asks again, and the run still succeeds. Each record's detail is written in its own savepoint, a part of the transaction that can be undone alone.

The mark decides the order. Records that have not failed come first: members with the newest change first, bills with the oldest. Records that failed before come after all of them, oldest failure first, so a record that always fails can hold up only others like it.

Five temporary failures (a 429, a 5xx, or no response) with no success between them stop the fetching, because that means the API is in trouble. They are counted in the order of the records, not the order in which answers arrive, so the stop is always at the fifth one. Records behind it that were already in flight still finish. A success there is stored, and a 404, an invalid response, or a response for another record counts as a failure of that record. A temporary failure there is discarded, and the record waits as if it had not been tried. So an outage of the API records five failures and the run succeeds, with the lists stored. A 404, an invalid response, or a response for another record is a fault in one record, so it does not count towards the five.

These fail the whole run and roll it back:

- a list that cannot be read or stored, so an outage of the API shows as failed runs;
- a database error that a bad value does not explain. Only SQLSTATE classes 22 (a value its column cannot hold) and 23 (a broken constraint) are treated as one record's fault. A missing column or a lost connection is not;
- at least ten new failures that outnumber the details read without a fault, because the fault then affects most records: the API changed its responses, for example. For `bills` those are the bills stored and the bills whose detail showed no change, which after the first load are most of them. A new failure is one by a record without a mark. The rollback removes the marks as well, so the next run counts the same failures as new and fails too.

The run's `summary` says what happened. `failed` counts the skipped records and `newFailures` those that had no mark before. `failedIds` names the first ten, each with the HTTP status, `invalid`, `mismatch`, `no response`, `too large` (for a bill, explained below), or `not stored` and the SQLSTATE. `fetched` counts only the details that were stored. `stoppedBy` is `budget`, `deadline`, or `failures`, and null when the source asked for every detail it needed. The log line also gives the count, as in `members succeeded, 3 failed`.

A fault in a few records does not fail the run, and neither does one that reaches fewer than ten new records in each run. It shows only as `failed` above zero in run after run, while the runs succeed. Nothing alerts on that yet, and it has to be closed before launch.

The first run of `members` against the live API, on 2026-12-30, sent 500 requests in 68 seconds, one after another.

## Eight records at once

`members`, `bills`, and `votes` fetch the details of eight records at the same time, except the Senate's vote files, which are fetched four at a time. The requests for one record still follow one another, and so do the pages of a list. The reason is that the API can be slow to answer a request but answers several side by side. On the evening of 2026-12-30 we fetched the same number of bill details, 32, at four settings, and every response was a 200:

| Requests at once | Time for 32 bill details |
| --- | --- |
| 1 | 72.1 seconds (median 2.4 seconds a request) |
| 4 | 15.2 seconds |
| 8 | 8.9 seconds |
| 16 | 5.5 seconds |

Sixteen was faster still, but eight is enough for a run of `bills` to come near its 6,000 requests on a slow evening. More would not load more bills in a run that reaches that limit. The rate limit is not the constraint: runs every 30 minutes can send at most 13,000 requests an hour, and the API's response header allows 20,000.

A failure cannot be counted while a record before it is still being fetched. So that one slow record cannot hide an outage behind it, a record starts only if it is among the 16 (twice the concurrency) that begin with the first unfinished one.

Results are kept in the order of the records, so when nothing stops a run early, what it stores and reports does not depend on which answer arrives first. When a limit does stop it, which records had already started can depend on timing.

A record starts only if the requests left cover the usual number (one for a member, four for a bill, two for a vote) for it and for every record in flight. Near the end of the allowance, fewer records therefore run at once.

## Loading bills

`bills` works in two passes. The first reads the list of each covered Congress that has started, in the API's default order, because [sorting by update date skips bills](integration-congress-api.md#a-list-can-skip-records). A list with fewer different bills than the API counts in it is not used, and the run [ends as failed but keeps its other work](integration-congress-api.md#a-list-can-skip-records). Until a run has succeeded, it lists every bill. After that it asks only for bills updated since an hour before the last successful run started. Every listed bill is marked as needing its detail (`needs_detail`).

The second pass fetches details, for the bills just listed and for those still waiting from earlier runs. A bill costs one request if its detail shows that nothing changed, and usually four if something did: the detail, the actions, the cosponsors, and the summaries. A list that the detail counts as empty is not requested, and a list of more than 250 entries takes one request for each 250.

The pass does not start a bill with fewer than four requests left. If the requests run out inside a bill with long lists, what was fetched for that bill is dropped, and the bill waits for the next run. This can happen to several bills in flight together. If the pass has not finished a single bill by then, the next run would do no better, so the bill that used the most requests is marked as failed with the reason `too large` and moves to the back of the queue.

After the writes, `bills` works out again the stage of every bill that a finished Congress left unfinished and whose stored detail is up to date, using the stored actions. That is how a bill becomes `died` when the API no longer lists it as changed. A bill that still needs its detail is left alone. If it was only listed, it has no actions and would wrongly read as died. If it was fetched before, the change that is waiting may be a passage in the last days of the Congress, so it keeps its stage until that change is stored. The cost is that a bill whose detail always fails never reads as died.

More fields appear in the summary of a `bills` run: `unchanged` counts the bills whose detail showed no change, `droppedEstimates` and `droppedEstimateIds` say which [cost estimates](integration-congress-api.md) could not be read, and `pending` the bills that still need their detail when the run ends. A run that stops early succeeds, so a succeeded run does not mean that every bill is current. `needs_detail` on the bill does say so, and a page that shows a bill with it set has to tell the reader that an update is waiting.

Before it reads the lists, a run fills the [milestone dates](data-model.md#milestone-dates) of bills whose detail was stored under an older version of the rules, or before the dates existed. It takes 1,000 bills at a time in the order of their IDs and commits each batch, so a run that a deploy kills loses at most one batch, and it checks the deadline before each one. A batch locks its bills from reading them to writing the dates, so that no other run can store new actions in between. It skips a bill that something else is writing, because waiting for it could take the run past its deadline, and the next run fills that bill. If it filled any, it prints one line, such as `bills milestones filled for 2911 bills`. On 2026-12-31 a run that did only this took 0.2 seconds for the 2,911 loaded bills in the local database, and 1.4 seconds for 21,000 made-up bills with 500,250 actions, copied from the test fixtures.

There is no separate command for the first load. The 119th Congress had 21,060 bills on 2026-12-30, and at the speed measured that evening they take about 12 runs, or 6 hours at one run every 30 minutes. The run behind that estimate stored 1,743 bills in 20 minutes, or 87 a minute, with 5,122 requests and no failures, and stopped at the deadline. An earlier run that evening, which fetched one bill at a time, stored 184 bills with 655 requests in the same time, part of which went to listing the whole Congress.

The estimate moves with the API's speed and with the bills. Those with the oldest changes come first and took about three requests each; bills that need all four would take more runs.

## Overlapping and interrupted runs

Each run takes a Postgres advisory lock (a lock on a number, here a hash of the source's id) that lasts as long as its transaction. If another run of the same source holds the lock, the new run is recorded as `skipped` and does nothing.

A process that is killed leaves its row at `running`. The next run of that source that gets the lock marks such a row `failed` with the error `interrupted`, but only if the row started more than an hour earlier. Getting the lock does not prove that the other run is dead, because a run releases the lock when its transaction commits and writes its final status just after. The hour assumes that runs start every 30 minutes, so reconsider it if the schedule changes.

A run that starts in that same moment does not see the other run's success yet, so it fetches some records a second time. This does no harm as long as every source upserts by natural key.

## How "last updated" is computed

`lastUpdated` in `src/ingest/freshness.ts` takes the sources a page draws on, finds when the latest successful run of each one finished, and returns the oldest of those times. Failed and skipped runs do not count, so a failed run never makes old data look fresh. If any of the sources has never succeeded, the result is `null`.

A page with votes calls `votesFreshness` instead, and so do the pages of a bill and a member, with or without a vote. A run of `votes` succeeds even if its House half or its Senate half did not get every vote, so the time of the run alone would claim too much. There are two levels, both read from the latest successful run. [Roll-call votes](integration-votes.md#known-limits) names the fields.

- **A half stopped**, for any reason, so many votes may be missing. The foot says when a run last had no stop in that half, even if that run left some votes pending or could not read an entry of the list. We first asked for a run with nothing left out, but while one vote fails in every run there is none, and a stop would then have moved the time back by weeks. If no stored run is known to have had no stop, it says that the chamber's votes may be behind. This is said on every page that shows votes of the chamber or could, because a missing vote may be the reason why the page has none: a bill's page goes by both chambers, and a member's by those of their terms in the Congress shown. The page's time is moved back to that run only if the page shows votes of that chamber. With both halves stopped, it is the older of the two.
- **A half is incomplete**: nothing stopped it, but it could not load some votes or read some entries of the list. Only a page that shows votes of the chamber says so, with the number of each, and its time stays as it is. We first treated this like a stop. One vote that failed in every run would then have marked its whole chamber as behind on nearly every page.

The votes on a page also decide whether Senate.gov is named and whether the time covers `votes`. The list of votes, the page of a vote, and the home page always count as showing votes, the list by the chambers its filters allow.

A page names exactly the sources whose data it shows. One source too many makes current data look old, or not loaded at all, whenever that source fails. One too few hides that part of the page is old.

| Page | Sources |
| --- | --- |
| Home | `bills`, `members` for the seats, `votes` for two of the cards once it has been loaded, `presidential-documents` for a tracker once it has been loaded, `supreme-court` for a tracker and a column once it has been loaded, and `treasury` for the part on money once it has been loaded |
| Bills list | `bills` |
| Members list | `members` |
| Bill | `bills`, `members` for the sponsor and the cosponsors, and `votes` if the bill has any |
| Member | `members`, `bills` for the bills sponsored and cosponsored, and `votes` if the member has any |
| Search | `bills` for a named bill, which is shown alone. Otherwise `members` and `bills`, even when only one group has results, because what the page shows, including the absence of the other group, depends on both |
| President | `bills`, and `presidential-documents` once it has been loaded |
| Courts | `supreme-court` |
| Money | `treasury` |
| Methodology, Agencies, 404, search without a query | none, because they show no data |

## When a page cannot be rendered

Every database query a page needs runs in that page's own frontmatter, never in a layout or component. Astro waits for the page's frontmatter before it starts the response, but it renders the components inside the page while the response is already being sent, when the status can no longer change. A query that fails in a component would therefore cut the page off part-way instead of producing an error page.

If the database cannot be reached, the reader gets a "temporarily unavailable" page with status 503. That covers a refused, lost, or timed-out connection, and a Postgres server that is out of resources, starting up, or shutting down; `src/lib/unavailable.ts` has the exact list. Any other error, such as a query on a missing table, stays a 500, so that a bug is not mistaken for a short outage. One gap is known: only connecting has a time limit (5 seconds) and queries have none yet, so if the database stops answering after the connection is made, the page waits instead of returning a 503.

A missing or invalid `DATABASE_URL` does not stop the server from starting, because Astro loads the middleware that checks it on the first request. Every request rendered by Astro then gets a 500, including `/healthz`, and the log names the variable.

## Adding a source

1. Create a file in `src/ingest/sources/` that exports a `Source`: an `id` and a `run` function. The id is stored in `ingest_runs` and is what a page passes to `lastUpdated`, so changing it later discards the source's history.
2. In `run`, make every request first and write last, for the reason given under [Fetch first, write last](#fetch-first-write-last). Before the writes, read the database through `ctx.db`. Make every write through `ctx.tx`: a write made any other way is not rolled back when the source fails. That section names the two exceptions.
3. Use `ctx.fetch` and `ctx.now` instead of the global `fetch` and `new Date()`, so that tests can replace them. `ctx.fetch` also gives up on a request after 30 seconds, whereas the global `fetch` could wait on a feed that never answers and hold the source's lock the whole time.
4. Use `ctx.since`, the start time of the source's last successful run, to fetch only what changed. It is `null` before the first success.
5. Upsert by natural key, because a record can be fetched twice.
6. For the Congress.gov API, set `requestBudget` and use the client in `ctx.congress` with the schemas in `src/congress/schemas.ts`, instead of calling `ctx.fetch` yourself. [Congress.gov API](integration-congress-api.md) describes both. If the source makes many requests, stop when `ctx.congress.remaining` runs out or `ctx.clock()` reaches `ctx.deadline`.
7. Never store a response that is not what you expect. Throw, so that the run fails and none of its data reaches a page, or skip the one record and count it in the summary as `failed`, which the log line then shows.
8. Return what to keep in the run's `summary`: counts such as `{ bills: 12 }`, and a short reason if the source stopped early.
9. Add the source to the list in `src/ingest/registry.ts`, after `members` if its rows refer to members.

## Migrations and a running ingest

Only the `web` service applies migrations, before each of its deploys starts. `pnpm run db:migrate` holds a Postgres advisory lock while it works, so two deploys that overlap apply migrations one after the other instead of both trying the same one.

Both services deploy from the same push, and nothing makes `ingest` wait for the migration. Three things follow:

- An ingest run that begins while a migration is still in progress can fail once. Its writes roll back, the run is recorded as failed, and the next run succeeds.
- A migration that alters a table can start while an ingest run is in progress. It waits only if the run is in its write phase, which is short, because sources [fetch first and write last](#fetch-first-write-last), or if `bills` is filling milestone dates or `votes` is classifying votes again at the start of its run. Each of those batches holds row locks on its table, and with them a lock on the table that a migration altering it has to wait for, until the batch commits a fraction of a second later. The two can still deadlock while either of these is going on. Postgres then cancels one of them: the next run makes up for a cancelled ingest, but a cancelled migration stops the deploy.
- If a migration fails, Railway keeps the previous `web` deploy, but `ingest` is already on the new code. Its runs fail every 30 minutes until the migration is fixed and deployed. Nothing alerts anyone; the sign is a "Data last updated" time that stops advancing, and failed runs in `ingest_runs`. This is accepted while the site is not public, and has to be closed before launch.
