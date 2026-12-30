# Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed, empty What DC Did site with a database, a tested ingest framework, a theme toggle, and required CI, so that every later plan only adds data sources and pages.

**Architecture:** One TypeScript repository with two entry points that share one Postgres database: an Astro site rendered on the server, and an ingest command run on a schedule. The ingest framework runs each source in its own transaction and records every run outside that transaction, so a failure rolls back cleanly and is still recorded.

**Tech Stack:** Node 26.15.1, TypeScript 6.0.3, Astro 7.5.5 with `@astrojs/node` 11.2.3, Postgres 18, Drizzle (`drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11) over `postgres` 4.4.0, Zod 4.6.7, Vitest 5.1.2, Biome 2.6.12, `tsx` 4.23.18, GitHub Actions, Railway.

**Spec:** `docs/superpowers/specs/2026-12-30-foundation-and-congress-design.md`. Read it before starting any task.

## Where this plan sits

The spec is built by five plans, in order. Each ends with working, deployed software.

1. **Foundation** (this plan).
2. Members and bills, in two plans: the data (`2026-12-30-members-and-bills-data.md`), then the pages, which start with the visual design mockup round with Ryan.
3. Votes: House and Senate roll calls, outcome sentences, missed votes.
4. Explainers: the content collection, both versions, and the mapping from events.
5. Launch: methodology page, the sample check against official records, and attaching the domain.

## Global Constraints

- Node is pinned to 26.15.1 in `.tool-versions`. Dependencies are pinned to exact versions (no `^` or `~`) and installed with `npm ci`. The lockfile is committed.
- TypeScript is 6.0.3, not 7: `@astrojs/check` 0.9.12 accepts only TypeScript 5 or 6. `strict` is on.
- Before using any library API, read the installed version's types or documentation. Astro 7, Drizzle 0.45, Vitest 5, and Biome 2.6 are all newer than most training data.
- Tests never touch the network or the wall clock. Clocks and `fetch` are injected. Database tests run against a local Postgres named by `TEST_DATABASE_URL`.
- The unit of ingest failure is one source in one run, written in a single transaction. The run record and its error are written outside that transaction.
- "Last updated" reads the latest successful run of each source a page draws on, and shows the oldest of those times.
- The web service never calls the feeds.
- Secrets are environment variables; `.env.example` lists every name. The repository is public: no secrets, internal hostnames, or personal data in any commit.
- The half-built site is not public. Nothing in this plan attaches `whatdcdid.com`.
- All prose (wiki pages, pull request descriptions, commit bodies, interface text) follows `docs/writing-guide.md`.
- Commits use Conventional Commits. Each task is one branch and one pull request, handled by the workflow in `CLAUDE.md`.
- Implementation subagents run on Opus 5.6. Sonnet 5.6 may take a task marked **Mechanical**. Tasks marked **Lead** are done by the planning session itself, because they change repository settings or Railway.

## Review Focus

Conditions the spec implies that a person will hit. Each is pinned by a test in the task named, with two parts checked by hand because no unit test reaches them: the "no stack trace" exit in condition 1 (Task 3 Step 6) and the inline script in `<head>` in condition 5 (Task 4 Step 6).

1. `DATABASE_URL` is missing or malformed at start. Expected: the process exits with a message naming the variable, not a stack trace from the driver. (Task 2)
2. The database is unreachable while a page renders. Expected: a plain "temporarily unavailable" page with status 503, and no error detail in the response. Any other error is a 500, not a 503. (Task 4)
3. The scheduled ingest starts while the previous run of the same source is still going. Expected: the second run records `skipped` and writes nothing. (Task 3)
4. A source fails with an error whose message is very long or contains a secret-looking URL. Expected: the recorded error is cut to 2,000 characters and has any `api_key` query value replaced by `REDACTED`, because run records may later be shown on a status page. (Task 3)
5. The browser blocks `localStorage`. Expected: the theme follows the system setting and the toggle still switches the theme for the current page. (Task 4)

## File structure

```
.tool-versions                 Node version
package.json                   scripts and exact dependency pins
tsconfig.json                  strict TypeScript
biome.json                     lint and format rules
astro.config.ts                server output, Node adapter
vitest.config.ts               two projects: unit and db
compose.yaml                   local Postgres 18 (rootless podman)
drizzle.config.ts              migration settings
.env.example                   names of every environment variable
.github/workflows/ci.yml       the required check
src/env.ts                     validates environment variables
src/db/schema.ts               table definitions (ingest_runs only, in this plan)
src/db/client.ts               creates the database handle
src/db/migrate.ts              applies committed migrations
src/db/instance.ts             the web process's one database handle
drizzle/                       generated SQL migrations, committed
src/ingest/types.ts            Source, SourceContext, RunResult
src/ingest/run.ts              runSource and runAll
src/ingest/freshness.ts        lastUpdated
src/ingest/sources/heartbeat.ts  a source that fetches nothing, to prove the pipeline
src/ingest/registry.ts         the list of sources main runs
src/ingest/main.ts             command entry point
src/lib/theme.ts               resolveTheme
src/lib/unavailable.ts         decides what counts as an outage and builds the 503 response
src/middleware.ts              wires the outage handler into Astro; no logic of its own
src/layouts/Base.astro         page shell, theme script, toggle, "last updated"
src/components/ThemeToggle.astro
src/components/LastUpdated.astro
src/pages/index.astro          placeholder home page
src/pages/healthz.ts           liveness endpoint
test/db/setup.ts               migrates the test database once
docs/wiki/architecture.md      how the two processes and the ingest framework fit
docs/wiki/conventions.md       testing rules and commands
```

---

### Task 1: Toolchain, empty site, and CI

**Mechanical.** One pull request. It touches `CLAUDE.md` and `.github/`.

**Files:**
- Create: `.tool-versions`, `package.json`, `package-lock.json`, `tsconfig.json`, `biome.json`, `astro.config.ts`, `vitest.config.ts`, `src/pages/index.astro`, `src/pages/healthz.ts`, `src/lib/site.ts`, `src/lib/site.test.ts`, `.github/workflows/ci.yml`, `docs/wiki/conventions.md`
- Modify: `CLAUDE.md`, `.gitignore`, `docs/wiki/index.md`, `docs/wiki/log.md`

**Interfaces:**
- Produces: npm scripts `dev`, `build`, `start`, `typecheck`, `lint`, `format`, `test`, `check`. `check` runs `typecheck`, `lint`, and `test` in that order and is what CI runs. `SITE_NAME: string` exported from `src/lib/site.ts`. A CI job whose check name is exactly `ci`.

- [ ] **Step 1: Pin the toolchain.** Write `.tool-versions` with `nodejs 26.15.1`. Run `asdf install` in the repository, then `node --version`. Expected: `v26.15.1`.

- [ ] **Step 2: Create `package.json`** with `"private": true`, `"type": "module"`, `"engines": {"node": "26.15.1"}`, and the exact versions from the Tech Stack line, plus `@astrojs/check` 0.9.12 and `@types/node` at the latest 26.x (look it up with `npm view @types/node@26 version`). Scripts:

```json
{
  "dev": "astro dev",
  "build": "astro build",
  "start": "node ./dist/server/entry.mjs",
  "typecheck": "astro check",
  "lint": "biome check .",
  "format": "biome check --write .",
  "test": "vitest run",
  "check": "npm run typecheck && npm run lint && npm run test"
}
```

Add a `.npmrc` containing `save-exact=true`. Run `npm install` once to create the lockfile; from then on use `npm ci`. Confirm the start path against the Node adapter's documentation for 11.2.3 and correct the script if the adapter's output path differs.

- [ ] **Step 3: Configure.** `tsconfig.json` extends Astro's strictest preset. `astro.config.ts` sets `output: "server"` and the Node adapter in standalone mode. `biome.json` enables the recommended rules and the formatter, and ignores `dist/`, `drizzle/`, and `.astro/`. `vitest.config.ts` defines one project named `unit` matching `src/**/*.test.ts` and excluding `src/**/*.db.test.ts`, which Task 2 gives its own project. Add `.astro/` to `.gitignore`.

- [ ] **Step 4: Write the failing test** in `src/lib/site.test.ts`:

```ts
import { expect, test } from "vitest";
import { SITE_NAME } from "./site";

test("site name is the product name", () => {
  expect(SITE_NAME).toBe("What DC Did");
});
```

- [ ] **Step 5: Run it.** `npx vitest run src/lib/site.test.ts`. Expected: FAIL, cannot resolve `./site`.

- [ ] **Step 6: Implement** `export const SITE_NAME = "What DC Did"` in `src/lib/site.ts`; `src/pages/index.astro`, a page whose `<title>` and `<h1>` are `SITE_NAME`; and `src/pages/healthz.ts`, a `GET` handler returning status 200 with body `ok` and `content-type: text/plain`. `healthz` must not touch the database: it reports that the process is up.

- [ ] **Step 7: Verify.** Run `npm run check`. Expected: exit 0. Run `npm run build && (npm run start & sleep 2; curl -s -o /dev/null -w '%{http_code}' localhost:4321/healthz; kill %1)`. Expected: `200`.

- [ ] **Step 8: Add CI.** `.github/workflows/ci.yml` runs on `pull_request` and on `push` to `main`. One job named `ci` on `ubuntu-latest`: check out, set up Node with `node-version-file: .tool-versions` and npm caching, `npm ci`, `npm run check`, `npm run build`. Pin each action to a full commit SHA with the version in a trailing comment. Set `permissions: contents: read`.

- [ ] **Step 9: Update `CLAUDE.md`.** Replace the opening paragraph with one that names the stack and lists the commands (`npm ci`, `npm run dev`, `npm run check`, `npm run build`). Add `content/` to the list of paths under "leave the merge to Ryan". Add a section "Model routing": planning on Fable; implementation subagents on Opus 5.6; Sonnet 5.6 for tasks a plan marks Mechanical. Write `docs/wiki/conventions.md` with the testing rules from Global Constraints, and index and log it.

- [ ] **Step 10: Commit** as `chore: add toolchain, empty Astro site, and CI`, push, and open the pull request. Expected: the `ci` check runs and passes.

- [ ] **Step 11 (Lead): Require the check.** After the pull request merges, add `{"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":false,"required_status_checks":[{"context":"ci"}]}}` to the rules of ruleset `protect-main` with `gh api -X PUT repos/cajual/whatdcdid.com/rulesets/30907405`, sending the existing rules plus this one. Verify with `gh api repos/cajual/whatdcdid.com/rules/branches/main --jq '[.[].type]'`. Expected: the list includes `required_status_checks`. Record it in `docs/wiki/infrastructure.md`.

---

### Task 2: Environment and database

**Files:**
- Create: `compose.yaml`, `.env.example`, `drizzle.config.ts`, `src/env.ts`, `src/env.test.ts`, `src/db/schema.ts`, `src/db/client.ts`, `src/db/migrate.ts`, `src/db/schema.db.test.ts`, `test/db/setup.ts`, `drizzle/0000_*.sql`
- Modify: `package.json`, `vitest.config.ts`, `.github/workflows/ci.yml`, `docs/wiki/conventions.md`

**Interfaces:**
- Produces:

```ts
// src/env.ts
export type Env = {
  DATABASE_URL: string;
};
export function loadEnv(source: Record<string, string | undefined>): Env;
// Throws EnvError; message lists every missing or invalid variable by name.
export class EnvError extends Error {}

// src/db/client.ts
export type Db = /* the drizzle postgres-js database type for ./schema */;
export function createDb(
  databaseUrl: string,
  options?: { connectTimeoutSeconds?: number }, // passed to the driver; the driver's default is 30
): { db: Db; close: () => Promise<void> };

// src/db/schema.ts
export const ingestRuns; // table "ingest_runs"
export type RunStatus = "running" | "succeeded" | "failed" | "skipped";
```

`ingest_runs` columns: `id` bigint identity primary key; `source` text not null; `status` text not null, constrained to the four `RunStatus` values; `started_at` timestamptz not null; `finished_at` timestamptz null; `error` text null; `summary` jsonb not null default `{}`. Index on (`source`, `status`, `finished_at`).

- npm scripts `db:up` (`podman compose up -d --wait`), `db:down`, `db:generate` (`drizzle-kit generate`), `db:migrate` (`tsx src/db/migrate.ts`).
- `tsx` goes in `dependencies`, not `devDependencies`: the deployed services run `db:migrate` and `ingest` through it.

- [ ] **Step 1: Local database.** `compose.yaml` defines one service `db` on image `docker.io/library/postgres:18.7`, with a named volume mounted at `/var/lib/postgresql` (the Postgres 18 image moved its data directory, so the older `/var/lib/postgresql/data` path stops the container from starting; confirm against the image's documentation), a health check using `pg_isready`, port `127.0.0.1:5432:5432`, and two databases, `whatdcdid` and `whatdcdid_test`, created by an init script. `.env.example` lists `DATABASE_URL` and `TEST_DATABASE_URL` with local values. A developer copies it to `.env`, which is git-ignored. Nothing loads `.env` by default, so every npm script that needs these variables (`db:migrate`, `ingest`, `test`, `dev`) starts Node with `--env-file-if-exists=.env`; confirm how `tsx`, Vitest, and Astro each accept that flag. A variable already set in the environment wins over the file, which is what production relies on. Run `npm run db:up`, then `podman compose ps`. Expected: `db` is healthy. If podman reports that overlay is not supported, the machine is running a kernel whose modules were removed by an upgrade; stop and tell Ryan to reboot.

- [ ] **Step 2: Write the failing tests** in `src/env.test.ts`:

```ts
test("returns the variables when all are valid", () => {
  expect(loadEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/db" }))
    .toEqual({ DATABASE_URL: "postgres://u:p@localhost:5432/db" });
});
test("accepts the postgresql scheme, which Railway uses", () => {
  expect(loadEnv({ DATABASE_URL: "postgresql://u:p@h:5432/db" }).DATABASE_URL)
    .toBe("postgresql://u:p@h:5432/db");
});
test("names the missing variable", () => {
  expect(() => loadEnv({})).toThrow(EnvError);
  expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
});
test("rejects a value that is not a postgres URL", () => {
  expect(() => loadEnv({ DATABASE_URL: "localhost" })).toThrow(/DATABASE_URL/);
});
test("ignores variables it does not know", () => {
  expect(loadEnv({ DATABASE_URL: "postgres://u:p@h/db", HOME: "/root" }))
    .toEqual({ DATABASE_URL: "postgres://u:p@h/db" });
});
test("never includes a variable's value in the error", () => {
  expect(() => loadEnv({ DATABASE_URL: "secret-value" })).not.toThrow(/secret-value/);
});
```

- [ ] **Step 3: Run.** `npx vitest run src/env.test.ts`. Expected: FAIL, cannot resolve `./env`.

- [ ] **Step 4: Implement `loadEnv`** with a Zod schema. Run the tests. Expected: PASS.

- [ ] **Step 5: Schema, client, and migration.** Write `src/db/schema.ts` and `src/db/client.ts` as specified. `drizzle.config.ts` points at the schema and writes to `drizzle/`. Run `npm run db:generate`; commit the generated SQL. `src/db/migrate.ts` loads the environment with `loadEnv(process.env)`, applies the migrations in `drizzle/`, and exits non-zero with the `EnvError` message alone when the environment is invalid. It closes the database in a `finally`, because the driver keeps the process alive until its pool is ended. Verify: `npm run db:migrate; echo $?` returns to the prompt and prints `0`.

- [ ] **Step 6: Database test project.** Add a second Vitest project named `db` matching `src/**/*.db.test.ts`, confirm that the `unit` project excludes that pattern so no database test runs twice, The `db` project, and only it, sets `fileParallelism: false` and `globalSetup: test/db/setup.ts`. Confirm against the Vitest 5.1.2 documentation that a project honours `fileParallelism`; if it does not, limit that project to one worker by the documented means. The setup reads `TEST_DATABASE_URL`, refuses to run unless the database name ends in `_test`, and applies the migrations. Each database test file truncates the tables it uses in `beforeEach`. Astro's strictest preset turns on `noUncheckedIndexedAccess`, so test helpers such as `latestRun` return a row or throw, never `undefined`.

- [ ] **Step 7: Write the failing test** in `src/db/schema.db.test.ts`:

```ts
test("stores and reads back a run", async () => {
  const started = new Date("2027-01-04T12:00:00Z");
  const [row] = await db.insert(ingestRuns)
    .values({ source: "heartbeat", status: "running", startedAt: started })
    .returning();
  if (!row) throw new Error("insert returned no row"); // the strictest preset sets noUncheckedIndexedAccess
  expect(row.summary).toEqual({});
  expect(row.finishedAt).toBeNull();
  expect(row.startedAt.toISOString()).toBe("2027-01-04T12:00:00.000Z");
});
test("rejects a status outside the four allowed values", async () => {
  await expect(db.insert(ingestRuns)
    .values({ source: "x", status: "done" as never, startedAt: new Date(0) }))
    .rejects.toThrow();
});
```

- [ ] **Step 8: Run** `npm test`. Expected: PASS for both projects.

- [ ] **Step 9: CI database.** Add a `postgres:18.7` service container to the `ci` job with a health check, and set `TEST_DATABASE_URL` for the job to a database whose name ends in `_test`. Document `db:up` and the two test projects in `docs/wiki/conventions.md`.

- [ ] **Step 10: Commit** as `feat: add environment validation, database schema, and migrations`.

---

### Task 3: Ingest framework

**Files:**
- Create: `src/ingest/types.ts`, `src/ingest/run.ts`, `src/ingest/run.db.test.ts`, `src/ingest/freshness.ts`, `src/ingest/freshness.db.test.ts`, `src/ingest/sources/heartbeat.ts`, `src/ingest/registry.ts`, `src/ingest/main.ts`, `docs/wiki/architecture.md`
- Modify: `package.json` (script `ingest`: `tsx src/ingest/main.ts`), `docs/wiki/index.md`, `docs/wiki/log.md`

**Interfaces:**
- Consumes: `Db`, `createDb`, `ingestRuns`, `RunStatus` from Task 2; `loadEnv` from Task 2.
- Produces:

```ts
// src/ingest/types.ts
export type Tx = /* the transaction type of Db */;
export type RunSummary = Record<string, number>;
export interface SourceContext {
  tx: Tx;                 // every write the source makes goes through this
  now: Date;              // the run's start time
  since: Date | null;     // start time of this source's last successful run
  fetch: typeof fetch;
}
export interface Source {
  id: string;
  run(ctx: SourceContext): Promise<RunSummary>;
}
export type RunResult = {
  source: string;
  status: "succeeded" | "failed" | "skipped";
  error?: string;
};

// src/ingest/run.ts
export type RunDeps = { db: Db; clock: () => Date; fetch: typeof fetch };
export function sanitizeError(message: string): string;
export function runSource(deps: RunDeps, source: Source): Promise<RunResult>;
export function runAll(deps: RunDeps, sources: Source[]): Promise<RunResult[]>;

// src/ingest/freshness.ts
export function lastUpdated(db: Db, sourceIds: string[]): Promise<Date | null>;

// src/ingest/registry.ts
export const sources: Source[];   // [heartbeat] in this plan
```

Behaviour that the signatures do not determine:

- `runSource` inserts a `running` row outside any transaction, then opens one transaction. Inside it, it takes `pg_try_advisory_xact_lock(hashtext(source.id))`. If the lock is not acquired, it marks the row `skipped` and returns. Otherwise it first marks `failed`, with the error `interrupted`, any `running` row of the same source that started more than one hour before `clock()`. A killed process leaves such a row behind. The lock alone does not prove a row is dead, because a run writes its final status just after its transaction releases the lock; the one-hour margin does, since runs are scheduled every 30 minutes. Then it calls `source.run`.
- The final status write updates the run's own row by `id` with no other condition, so a run always closes its own record.
- A run that starts in the moment between another run's commit and its final write reads an older `since` and fetches some records again. That is harmless, because every source upserts by natural key. On success it commits, then marks the row `succeeded` with `finished_at` and the summary. On any throw it rolls back, marks the row `failed` with the sanitized error, and returns `failed` with that same sanitized text in `RunResult.error`, so the raw message never reaches the log. It never rethrows: if it cannot write the run record at all, because the database is unreachable, it still returns `failed` with the sanitized error.
- The text to sanitize is the message of the error's deepest `cause`, followed by the error's own message. Drizzle may wrap a driver error in a message that holds the SQL and its parameters and put the Postgres error on `cause`; check how 0.45.4 shapes errors, so that the recorded text leads with the reason ("duplicate key value violates unique constraint") and not with row data.
- `sanitizeError` replaces the value of any `api_key=` query parameter with `REDACTED` and cuts the result to 2,000 characters.
- There are no alerts. Ryan decided on 2026-12-30 that a side project does not need them yet; a failed run is visible in `ingest_runs`, in the service log, and in the exit code.
- `runAll` runs sources one after another and returns every result, so one failure does not stop the rest.
- `lastUpdated` returns, across the given sources, the oldest of each source's latest `succeeded` `finished_at`. It returns `null` if any of them has never succeeded.
- `main.ts` loads the environment, runs `runAll` over `registry.sources` with the real clock and `fetch`, prints one line per result, closes the database, and exits 1 if any result is `failed`. An unexpected rejection prints one line, closes the database, and exits 1, with no stack trace.

- [ ] **Step 1: Write the failing tests** in `src/ingest/run.db.test.ts`. Each uses a fake clock returning `2027-01-04T12:00:00Z`, and a `fetch` that throws if called. Fake sources write to `ingest_runs` itself through `ctx.tx` with source name `probe`, so a rollback is observable without another table.

```ts
test("a successful source commits its writes and records succeeded", async () => {
  const result = await runSource(deps, writesProbe("a"));
  expect(result).toEqual({ source: "a", status: "succeeded" });
  expect(await countRows("probe")).toBe(1);
  const run = await latestRun("a");
  expect(run.status).toBe("succeeded");
  expect(run.summary).toEqual({ written: 1 });
  expect(run.finishedAt).not.toBeNull();
});
test("a source that throws rolls back its writes and records the failure", async () => {
  const result = await runSource(deps, writesProbeThenThrows("a", "bad response from feed"));
  expect(result.status).toBe("failed");
  expect(result.error).toContain("bad response from feed");
  expect(await countRows("probe")).toBe(0);
  expect((await latestRun("a")).status).toBe("failed");
  expect((await latestRun("a")).error).toContain("bad response from feed");
});
test("one failing source does not stop the others", async () => {
  const results = await runAll(deps, [writesProbeThenThrows("a", "x"), writesProbe("b")]);
  expect(results.map((r) => r.status)).toEqual(["failed", "succeeded"]);
  expect(await countRows("probe")).toBe(1);
});
test("since is the start of the last successful run, and null before one", async () => {
  const seen: (Date | null)[] = [];
  await runSource(deps, recordsSince("a", seen));
  await runSource(deps, recordsSince("a", seen));
  expect(seen[0]).toBeNull();
  expect(seen[1]?.toISOString()).toBe("2027-01-04T12:00:00.000Z");
});
test("a run that overlaps another run of the same source is skipped", async () => {
  const started = deferred<void>();
  const gate = deferred<void>();
  // The fake resolves `started` from inside run(), so the lock is already held.
  const first = runSource(deps, waitsFor("a", started, gate.promise));
  await started.promise;
  const second = await runSource(deps, writesProbe("a"));
  gate.resolve();
  await first;
  expect(second.status).toBe("skipped");
  expect(await countRows("probe")).toBe(0);
});
test("the recorded error is redacted and cut to 2,000 characters", async () => {
  const message = "GET https://api.congress.gov/v3/bill?api_key=abc123&limit=250 failed " + "x".repeat(5000);
  await runSource(deps, writesProbeThenThrows("a", message));
  const error = (await latestRun("a")).error ?? "";
  expect(error).toContain("api_key=REDACTED");
  expect(error).not.toContain("abc123");
  expect(error.length).toBe(2000);
});
test("the returned error is the sanitized one", async () => {
  const result = await runSource(deps,
    writesProbeThenThrows("a", "GET https://api.congress.gov/v3/bill?api_key=abc123 failed"));
  expect(result.error).toContain("api_key=REDACTED");
  expect(result.error).not.toContain("abc123");
});
test("a database error is recorded by its cause, not by the SQL", async () => {
  await runSource(deps, violatesStatusConstraint("a")); // inserts a row with status "done" through ctx.tx
  const error = (await latestRun("a")).error ?? "";
  expect(error.indexOf("violates check constraint")).toBeGreaterThanOrEqual(0);
  expect(error.indexOf("violates check constraint")).toBeLessThan(200);
});
test("a running row left by a killed process is closed as interrupted", async () => {
  await insertRun("a", "running", null, "2027-01-04T09:00:00Z"); // source, status, finishedAt, startedAt
  await runSource(deps, writesProbe("a"));
  const stale = await runStartedAt("a", "2027-01-04T09:00:00Z");
  expect(stale.status).toBe("failed");
  expect(stale.error).toBe("interrupted");
});
test("a running row younger than an hour is left alone", async () => {
  await insertRun("a", "running", null, "2027-01-04T11:50:00Z");
  await runSource(deps, writesProbe("a"));
  expect((await runStartedAt("a", "2027-01-04T11:50:00Z")).status).toBe("running");
});
test("returns failed without throwing when the run record cannot be written", async () => {
  const closed = createDb(process.env.TEST_DATABASE_URL!);
  await closed.close();
  const result = await runSource({ ...deps, db: closed.db }, writesProbe("a"));
  expect(result.status).toBe("failed");
});
```

- [ ] **Step 2: Run** `npx vitest run src/ingest/run.db.test.ts`. Expected: FAIL, cannot resolve `./run`.

- [ ] **Step 3: Implement** `types.ts` and `run.ts`. Run the file. Expected: PASS.

- [ ] **Step 4: Write the failing tests** in `src/ingest/freshness.db.test.ts`, inserting rows directly:

```ts
test("null when a source has never succeeded", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  expect(await lastUpdated(db, ["a", "b"])).toBeNull();
});
test("the oldest of the latest successes", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  await insertRun("a", "succeeded", "2027-01-04T12:00:00Z");
  await insertRun("b", "succeeded", "2027-01-04T11:00:00Z");
  expect((await lastUpdated(db, ["a", "b"]))?.toISOString()).toBe("2027-01-04T11:00:00.000Z");
});
test("a later failed or skipped run does not move the time", async () => {
  await insertRun("a", "succeeded", "2027-01-04T10:00:00Z");
  await insertRun("a", "failed", "2027-01-04T14:00:00Z");
  await insertRun("a", "skipped", "2027-01-04T15:00:00Z");
  expect((await lastUpdated(db, ["a"]))?.toISOString()).toBe("2027-01-04T10:00:00.000Z");
});
```

- [ ] **Step 5: Run, implement `lastUpdated`, run again.** Expected: FAIL, then PASS.

- [ ] **Step 6: Heartbeat, registry, and entry point.** `heartbeat` has id `heartbeat` and returns `{}` without writing or fetching. Implement `registry.ts` and `main.ts` as specified. Verify: `npm run db:migrate && npm run ingest; echo $?`. Expected: one line reporting `heartbeat succeeded`, then `0`. Then run `DATABASE_URL= npm run ingest; echo $?`. Expected: a message naming `DATABASE_URL` and no stack trace, then a non-zero code.

- [ ] **Step 7: Write `docs/wiki/architecture.md`:** the two processes, the unit of failure and why the run record sits outside the transaction, how "last updated" is computed, and how to add a source. Index and log it.

- [ ] **Step 8: Commit** as `feat: add the ingest framework with run records`.

---

### Task 4: Page shell, theme toggle, and failure page

**Files:**
- Create: `src/db/instance.ts`, `src/lib/theme.ts`, `src/lib/theme.test.ts`, `src/lib/unavailable.ts`, `src/lib/unavailable.test.ts`, `src/middleware.ts`, `src/layouts/Base.astro`, `src/components/ThemeToggle.astro`, `src/components/LastUpdated.astro`, `src/styles/tokens.css`
- Modify: `src/pages/index.astro`

**Interfaces:**
- Consumes: `lastUpdated` from Task 3; `createDb`, `loadEnv` from Task 2; `SITE_NAME` from Task 1.
- Produces:

```ts
// src/lib/theme.ts
export type Theme = "light" | "dark";
export function resolveTheme(stored: string | null, systemPrefersDark: boolean): Theme;
export function nextTheme(current: Theme): Theme;
export const THEME_STORAGE_KEY = "theme";

// src/lib/unavailable.ts  (imports nothing from src/db, so its tests need no environment)
export function handleRequest(next: () => Promise<Response>): Promise<Response>;
export function isDatabaseUnavailable(error: unknown): boolean;

// src/middleware.ts  (the only file Astro reads onRequest from)
export const onRequest; // delegates to handleRequest; also imports src/db/instance.ts

// src/db/instance.ts
export const db: Db; // loadEnv(process.env) and createDb, once per process, connect timeout 5 seconds

// src/lib/theme.ts, storage helpers used by the toggle's script
export function readStoredTheme(storage: Pick<Storage, "getItem"> | undefined): string | null;
export function storeTheme(storage: Pick<Storage, "setItem"> | undefined, theme: Theme): void;
// Both swallow any error the storage throws; readStoredTheme then returns null.
```

`src/db/instance.ts` is the only place the web process creates a database handle; pages import `db` from it and never call `createDb`. `src/middleware.ts` imports it too, so an invalid environment throws `EnvError` when the server starts instead of on the first request, and the deploy fails its health check with the variable named in the log.

Only a database that cannot be reached becomes a 503. `isDatabaseUnavailable` is true when the error, or any error on its `cause` chain, is a connection failure: a Node network code (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ETIMEDOUT`, `ECONNRESET`, `EHOSTUNREACH`, `ENETUNREACH`, `EPIPE`), the driver's own connection codes (`CONNECT_TIMEOUT` and `CONNECTION_CLOSED`; read the full set from the installed `postgres` package), or a Postgres SQLSTATE in class `08`, `53` (which includes too many connections), or `57P`. Every other error is rethrown and becomes Astro's 500, so a bug is not reported as a short outage.

Every database query a page needs runs in that page's own frontmatter, never inside a child component. Astro streams the response and renders child components after the status line has been sent, so an error thrown there cannot become a 503; an error thrown in the page's frontmatter can. So `Base.astro` takes props `title: string` and `lastUpdated: Date | null`, and each page calls `lastUpdated(db, sources)` itself and passes the result. `LastUpdated.astro` takes the prop `at: Date | null` and renders "Data last updated" with a `<time datetime>` in UTC, or "No data loaded yet" when it is `null`. Confirm the streaming behaviour against the Astro 7 documentation.

The colours in `tokens.css` are placeholders, defined as CSS custom properties under `[data-theme="light"]` and `[data-theme="dark"]`. The real visual design is decided in the mockup round at the start of plan 2; do not invest in styling here.

- [ ] **Step 1: Write the failing tests** in `src/lib/theme.test.ts`:

```ts
test.each([
  ["light", false, "light"], ["light", true, "light"],
  ["dark", false, "dark"],   ["dark", true, "dark"],
  [null, true, "dark"],      [null, false, "light"],
  ["purple", true, "dark"],  ["", false, "light"],
])("stored %s with system dark %s gives %s", (stored, systemDark, expected) => {
  expect(resolveTheme(stored, systemDark)).toBe(expected);
});
test("a storage that throws reads as nothing stored and does not stop a write", () => {
  const blocked = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("SecurityError"); },
  };
  expect(readStoredTheme(blocked)).toBeNull();
  expect(readStoredTheme(undefined)).toBeNull();
  expect(() => storeTheme(blocked, "dark")).not.toThrow();
});
test("nextTheme flips", () => {
  expect(nextTheme("light")).toBe("dark");
  expect(nextTheme("dark")).toBe("light");
});
```

- [ ] **Step 2: Run, implement, run again.** Expected: FAIL, then PASS.

- [ ] **Step 3: Write the failing tests** in `src/lib/unavailable.test.ts`:

```ts
test("passes a normal response through", async () => {
  const ok = new Response("hi", { status: 200 });
  expect(await handleRequest(async () => ok)).toBe(ok);
});
test("rethrows an error that is not a database outage", async () => {
  await expect(handleRequest(async () => { throw new TypeError("x is not a function"); }))
    .rejects.toThrow(TypeError);
});
test("recognises a connection failure on the cause chain", () => {
  const inner = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  expect(isDatabaseUnavailable(new Error("Failed query", { cause: inner }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "08006" }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "53300" }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "EAI_AGAIN" }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "CONNECT_TIMEOUT" }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "CONNECTION_CLOSED" }))).toBe(true);
  expect(isDatabaseUnavailable(Object.assign(new Error("x"), { code: "23505" }))).toBe(false);
  expect(isDatabaseUnavailable("a string")).toBe(false);
});
test("turns a database outage into a 503 page without the error text", async () => {
  const res = await handleRequest(async () => {
    throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.5:5432"), { code: "ECONNREFUSED" });
  });
  expect(res.status).toBe(503);
  expect(res.headers.get("retry-after")).toBe("60");
  const body = await res.text();
  expect(body).toContain("temporarily unavailable");
  expect(body).not.toContain("ECONNREFUSED");
  expect(body).not.toContain("10.0.0.5");
});
```

- [ ] **Step 4: Run, implement `handleRequest` and `onRequest`, run again.** Expected: FAIL, then PASS. The handler logs the error to the server log.

- [ ] **Step 5: Build the shell.** `Base.astro` includes an inline script in `<head>` that sets `document.documentElement.dataset.theme` before first paint. It cannot import a module without delaying paint, so it is a hand copy of `readStoredTheme` and `resolveTheme`, a few lines long, with a comment naming the functions it mirrors; Step 6 checks it by hand. The toggle's own script is a bundled module and uses the tested functions from `src/lib/theme.ts`. `ThemeToggle.astro` renders a `<button>` whose accessible name states the action ("Switch to dark theme" while the theme is light, "Switch to light theme" while it is dark). The server cannot know the reader's theme, so the toggle's script sets the name from the current `data-theme` when it loads and again after each click. It flips `data-theme` on click and saves the choice with `storeTheme`, so a blocked store still switches the current page. `index.astro` calls `lastUpdated(db, ["heartbeat"])` in its frontmatter and passes the result to `Base`.

- [ ] **Step 6: Verify by hand, and record what you saw in the pull request.** With `npm run db:up`, `npm run db:migrate`, `npm run ingest`, and `npm run dev`: the home page shows a "Data last updated" time; the toggle switches themes, its accessible name always states the theme it will switch to, and the choice survives a reload with no flash of the other theme; with `localStorage` blocked in the browser's settings the toggle still switches the page. Then `npm run db:down` and run `curl -s -o /dev/null -w '%{http_code}' localhost:4321/`. Expected: `503`, and the page in a browser is the unavailable page, not a page cut off part-way.

- [ ] **Step 7: Commit** as `feat: add the page shell, theme toggle, and unavailable page`.

---

### Task 5: Deploy to Railway

**Lead.** This task changes Railway and is not delegated.

**Files:**
- Create: the Railway configuration files the current documentation calls for, one per service
- Modify: `docs/wiki/infrastructure.md`, `docs/wiki/log.md`, `.env.example` if a name was added

- [ ] **Step 1: Read Railway's current documentation** for configuration as code, pre-deploy commands, health checks, cron schedules, variable references, and whether development dependencies are kept at run time, before creating anything.

- [ ] **Step 2: Create the web service** `web` in project `whatdcdid` from `cajual/whatdcdid.com`, branch `main`. Build `npm ci && npm run build`; start `npm run start`; pre-deploy `npm run db:migrate`; health check path `/healthz`. Set `DATABASE_URL` as a reference to the Postgres service's variable, never as a copied value. Set `HOST=0.0.0.0`. Generate a Railway domain. Do not attach `whatdcdid.com`.

- [ ] **Step 3: Create the ingest service** `ingest` from the same repository, with start command `npm run ingest`, a cron schedule of every 30 minutes, and the same `DATABASE_URL` reference. Only the web service applies migrations. An ingest run that fires while a deploy's migration is still in progress can fail once; it rolls back, is recorded as failed, and the next run succeeds. That is accepted for now and recorded in `docs/wiki/architecture.md`.

- [ ] **Step 4: Verify.** `curl -s -o /dev/null -w '%{http_code}' https://<generated-domain>/healthz`. Expected: `200`. Load the home page. Expected: "Data last updated" with a time from the last half hour, after the first scheduled run. Trigger the ingest once by hand and read its log. Expected: `heartbeat succeeded`.

- [ ] **Step 5: Prove the failure path in production.** Temporarily set the ingest service's `DATABASE_URL` to an invalid value, trigger a run, and confirm it exits non-zero with a message naming the variable. Restore the reference and confirm the next run succeeds.

- [ ] **Step 6: Record it.** Update `docs/wiki/infrastructure.md` with the two services, how they are configured, the schedule, and the generated address described as "not public". Commit as `docs: record the Railway web and ingest services`.

---

## What this plan leaves for later plans

- `CONGRESS_API_KEY` and every real source: plan 2.
- The visual design: the mockup round at the start of plan 2.
- Explainers and `content/`: plan 4. The `CLAUDE.md` rule that protects `content/` lands in Task 1 of this plan, before any file exists there.
- The domain: plan 5.
