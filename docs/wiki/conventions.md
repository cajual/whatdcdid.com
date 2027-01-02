# Conventions

## Tests

Tests never touch the network or the wall clock, so a test that passed yesterday fails today only if the code changed. Code that needs the time or makes requests takes its clock and its `fetch` as arguments, and the test passes in its own. Responses from the official feeds are recorded once and committed as fixtures.

Tests sit next to the file they test and run in one of three Vitest projects, chosen by the file name:

- `unit` runs `src/**/*.test.ts`, except the files that the other two run. These tests need no database.
- `components` runs `src/components/**/*.test.ts`, which render `.astro` components to HTML with Astro's container API. They need no database either. They are a project of their own because Astro's Vite configuration has to compile the components. The API is still marked experimental, so an Astro upgrade may change it.
- `db` runs `src/**/*.db.test.ts` against the Postgres database named by `TEST_DATABASE_URL`. Before the first test, `test/db/setup.ts` applies the migrations. The files run one at a time because they share the database, and each file empties the tables it uses before every test. Because the tests delete data, the setup stops the run unless the database name ends in `_test`.

`pnpm test` runs all three projects. To run one file, use `pnpm test src/env.test.ts`. Running `pnpm exec vitest` directly does not read `.env`, so database tests fail there unless `TEST_DATABASE_URL` is already set.

Most recorded responses are from the Congress.gov API; [its page](integration-congress-api.md) says how to record one. The ones for [roll-call votes](integration-votes.md#fixtures) and [the president's documents](integration-federal-register.md#fixtures) are shortened.

## Browser tests

`pnpm run e2e` runs the specs in `e2e/*.spec.ts` in Chromium with Playwright. It builds the site, starts the production server on port 4329, and stops it afterwards. Several specs start servers of their own on the ports above it, up to 4340, each on a port that no other uses, because the specs run at the same time, and `withServer` in `e2e/servers.ts` starts those that need another database. `E2E_PORT` moves all of them, which `e2ePort` in `e2e/ports.ts` reads. `pnpm run e2e:install` downloads the browser that belongs to the pinned Playwright version into your user cache. To run one file, use `pnpm run e2e e2e/home.spec.ts`. After a failure, `pnpm exec playwright show-report` opens the report, which includes a trace of each failed test.

**The database.** The browser tests use the database named by `E2E_DATABASE_URL`, not the one Vitest uses, because both empty their tables and would delete each other's rows if they ran at the same time. Before the first test, `e2e/global-setup.ts` creates the database if it is missing, applies the migrations, and calls `seedDatabase` in `e2e/seed.ts`. The setup stops the run unless the database name ends in `_e2e_test`, and also if `TEST_DATABASE_URL` leads to a database of the same name. `seedDatabase` checks the name again itself, so a script that passes it another database empties nothing. The database is seeded once for the whole run, so a spec must not change it.

The setup also prepares a second database, whose name starts with `in_120th_`. It has the same rows and three made-up bills of the 120th Congress. They are kept apart because the members' pages count the bills of every covered Congress, so in the first database they would change the numbers of other tests. A third, whose name starts with `empty_`, has the tables and no record, for the test of the home page without data. The setup stops if the first two addresses lead to one database, which happens when a query parameter in `E2E_DATABASE_URL` overrides the path.

**The order of starting.** Playwright starts the web server before it runs the setup, so the server is up before its database exists. Playwright waits for `/healthz`, which does not use the database. `e2e/outage.spec.ts` starts a second copy of the server on port 4330, with a database address that leads nowhere, to check that pages answer 503.

**The seed.** The president's documents are recorded ones, stored with the function the ingest uses. The votes are made up and stand in `e2e/votes-fixtures.ts`, with numbers from 90001. The seed stores them with the function the ingest uses, so their kinds, outcomes, and totals follow the same rules. Two more votes are only in the second database, whose clock is a week into the 120th Congress. There the last run of `votes` also stopped before it had all of the House's votes, so the pages say that they may be behind. Bills, actions, cosponsors, and summaries come from the recorded responses in `test/fixtures/congress/`, parsed with the schemas the ingest uses. What is not recorded is written by hand in `e2e/fixtures.ts`, with real names and IDs. Several things there differ from Congress.gov. H.R. 139 has four of its twelve actions and six of its 35 cosponsors, to keep the seed small. H.Res. 9001 does not exist: we needed a bill whose newest action has no text and found no real one. H.Res. 9002 and its sponsor, Test Member, do not exist either. They stand for a bill whose actions settle no stage, a member without a party record, and a summary with markup that has to be removed. H.Res. 9003 does not exist and stands for a bill that was loaded in full and has since been listed with a newer action. H.Res. 9004 does not exist and stands for a reserved number that has been used since it was loaded. H.Res. 9005 does not exist and stands for a bill whose summary has a table. H.Res. 9007 does not exist and stands for a bill with a latest action but no stored actions and no update waiting. H.Con.Res. 9006 does not exist and stands for a concurrent resolution the House agreed to. Three more members do not exist: Test Senator has two parties in the history and an update waiting, and cosponsors H.Res. 9005 although no Senator could, Test Former has left the House, and "Listed, Test" has no detail and cosponsors H.Res. 9005 too. Kevin Hern is real, with a recorded detail, but no bill in the seed names this member. H.R. 90001 to 90061 are made up as well, so that the list of bills has a second page; their titles say that they are test data. H.R. 90101 to 90107 and S. 90101 to 90107 are made up too. Their dates are set around the clock of the tests, so that each card of the home page counts something in its 30 days and in the 30 before. H.R. 90105 has an action in both, and H.R. 90104 has two on one day. The seed works out the milestone dates from the actions with `billMilestones`, as the ingest does. A made-up bill needs a number that no real one has, because its page links to that number on Congress.gov. On 2026-12-31 the highest numbers of the 119th Congress were H.R. 11624, H.Res. 1711, and H.Con.Res. 130.

**The time.** The server runs with `E2E_NOW` set to noon UTC on December 15, 2026, which is inside the 119th Congress. A page that needs the time calls `now()` in `src/lib/now.ts`, which returns that time when the variable is set and the real time otherwise. Nothing else in a page may read the clock. Never set `E2E_NOW` on a deployed service, because it freezes the site's clock. One server has one clock. One test in `e2e/home.spec.ts` starts a second copy of the server on port 4331, with the clock at noon UTC on January 10, 2027 and the second database, to check the home page after a change of Congress. Another test there starts one on port 4332 with a third database that has the tables and no record. What other pages do in another Congress is covered by unit tests.

## Local database

`pnpm run db:up` starts Postgres in a podman container and returns once it accepts connections; `pnpm run db:down` stops it and keeps the data. The container starts with two databases, `whatdcdid` for development and `whatdcdid_test` for the Vitest tests; the first `pnpm run e2e` adds `whatdcdid_e2e_test`. Copy `.env.example` to `.env` to point the scripts at them, then run `pnpm run db:migrate` to create the tables in `whatdcdid`.

The scripts `dev`, `test`, `e2e`, `db:migrate`, and `ingest` read `.env` through Node's `--env-file-if-exists` option. A variable that is already set in the environment wins over the file. `dev`, `test`, and `e2e` start Node on the tool's own entry file, because the `astro`, `vitest`, and `playwright` commands do not pass Node's options on.

To change the schema, edit `src/db/schema.ts`, run `pnpm run db:generate`, and commit the SQL it writes to `drizzle/`.

## Dependencies

The package manager is pnpm, since 2026-12-31 (npm before). `.tool-versions` pins its version for asdf and `packageManager` in `package.json` names the same one for CI and Railway, so change both together. `pnpm-lock.yaml` was made from the npm lockfile with `pnpm import`, which kept every version.

Every dependency is pinned to an exact version. `pnpm-workspace.yaml` sets `saveExact: true`, so `pnpm add <package>` writes one.

pnpm runs no dependency's install script unless `allowBuilds` in `pnpm-workspace.yaml` allows it, and an install fails on a script that is neither allowed nor denied. esbuild's is denied: it only checks the binary, which pnpm installs as a package of its own. When a new dependency brings a script, read what it does before allowing it.

TypeScript stays on version 6 because `@astrojs/check` 0.9.12, which does the typechecking, accepts only TypeScript 5 or 6.

## Biome

Four settings in `biome.json` need a reason, which JSON has no room for:

- The unused-import and unused-variable rules are off for `.astro` files. Biome reads only the JavaScript and TypeScript in the file, not the markup, so it reports an import that only the markup uses as unused. `astro check` reads the whole file and still fails on code that is unused.
- Markdown is excluded. Biome would pad every table to equal column widths, so changing one cell could change every row in the diff.
- `docs/superpowers` is excluded with `!!`, because the mockups there are kept as Ryan approved them and break the lint rules for pages.
- `.claude/worktrees` and `.superpowers`, which hold agents' local working files, are excluded with `!!`, which keeps Biome from scanning them at all. Each git worktree under `.claude/worktrees` has its own `biome.json`, and Biome stops with an error when it finds a second root configuration inside the project.

## Widths in CSS

Two layouts that meet at a width use one number in range syntax, `(width < 700px)` and `(width >= 700px)`, and a layout between two others is `(700px <= width < 1100px)`. A window can be 699.33 pixels wide, as at a zoom of 150%, and with `max-width: 699px` beside `min-width: 700px` it had neither layout: the home page lost its lines. `src/styles/breakpoints.test.ts` fails on such a pair and says what it cannot see, and `e2e/layout-gaps.spec.ts` opens pages at such widths.

## Worktrees for work in parallel

Ryan asked on 2026-12-31 to build the remaining sections in parallel, in git worktrees. `scripts/worktree.sh <name> <branch> <slot>` makes one in `.claude/worktrees/<name>`, which git ignores, on a new branch from `origin/main`. It installs the dependencies and writes the worktree's `.env` from the main checkout's, with two changes that let its tests run while others run theirs:

- **Databases:** `TEST_DATABASE_URL` and `E2E_DATABASE_URL` name `whatdcdid_w<slot>_test` and `whatdcdid_w<slot>_e2e_test`. The tests create them on their first run: `test/db/setup.ts` creates a missing database whose name ends in `_test`, and the browser tests' setup does the same for theirs.
- **Ports:** `E2E_PORT` is 4329 plus twenty times the slot, so each worktree has twenty ports and a spec may use an offset up to 19. Until 2027-01-02 the slots were ten ports apart, which let offsets 10 and 11 reach into the next slot; a worktree made before then keeps its old `E2E_PORT` until it is removed.

The slot is a number from 1 to 9 that no other worktree has. A worktree keeps its slot until it is removed, in use or not, so at most nine made by the script can exist at once. The script refuses a slot whose port or databases are already in another worktree's `.env`, because two worktrees on one slot share their test databases and each then fails tests at random while the other runs. That happened on 2026-12-31 and looked like four broken vote tests. The development database is shared by every checkout; only one of them at a time should load data into it. `compose.yaml` names its project `whatdcdidcom`, the name compose made from the main checkout's directory before the name was set, so every checkout means the same container and volume. Run `pnpm run db:up` and `pnpm run db:down` only in the main checkout: the container mounts `test/db/create-test-database.sql` from the checkout that created it, and one created from a worktree would not start again once that worktree is removed.

What stays in one place, because two branches would collide:

- **Migrations.** drizzle-kit numbers them in order, so two branches that each add one conflict. A schema change is written and merged on its own before the work that needs it starts.
- **Files every feature touches:** the methodology page, the header's navigation, the home page, `docs/wiki/index.md`, and `docs/wiki/log.md`. A branch in a worktree leaves them alone and lists what it needs there; the edits are made when the branch is brought together with `main`.
- **Review and merging.** `/code-review` reads the main checkout, and each merge deploys, so pull requests are reviewed and merged one at a time.

The leftover databases of a removed worktree stay on the server until dropped by hand.
