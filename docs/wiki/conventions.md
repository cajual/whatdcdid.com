# Conventions

## Tests

Tests never touch the network or the wall clock, so a test that passed yesterday fails today only if the code changed. Code that needs the time or makes requests takes its clock and its `fetch` as arguments, and the test passes in its own. Responses from the official feeds are recorded once and committed as fixtures.

Tests sit next to the file they test and run in one of two Vitest projects, chosen by the file name:

- `unit` runs `src/**/*.test.ts`, except the files that `db` runs. These tests need no database.
- `db` runs `src/**/*.db.test.ts` against the Postgres database named by `TEST_DATABASE_URL`. Before the first test, `test/db/setup.ts` applies the migrations. The files run one at a time because they share the database, and each file empties the tables it uses before every test. Because the tests delete data, the setup stops the run unless the database name ends in `_test`.

`npm test` runs both projects. To run one file, use `npm test -- src/env.test.ts`. Running `npx vitest` directly does not read `.env`, so database tests fail there unless `TEST_DATABASE_URL` is already set.

The recorded responses so far are from the Congress.gov API; [its page](integration-congress-api.md) says how to record one.

## Local database

`npm run db:up` starts Postgres in a podman container and returns once it accepts connections; `npm run db:down` stops it and keeps the data. The container holds two databases, `whatdcdid` for development and `whatdcdid_test` for the tests. Copy `.env.example` to `.env` to point the scripts at them, then run `npm run db:migrate` to create the tables in `whatdcdid`.

The scripts `dev`, `test`, `db:migrate`, and `ingest` read `.env` through Node's `--env-file-if-exists` option. A variable that is already set in the environment wins over the file. `dev` and `test` start Node on the tool's own entry file, because the `astro` and `vitest` commands do not pass Node's options on.

To change the schema, edit `src/db/schema.ts`, run `npm run db:generate`, and commit the SQL it writes to `drizzle/`.

## Dependencies

Every dependency is pinned to an exact version. `.npmrc` sets `save-exact=true`, so `npm install <package>` writes one.

TypeScript stays on version 6 because `@astrojs/check` 0.9.12, which does the typechecking, accepts only TypeScript 5 or 6.

## Biome

Three settings in `biome.json` need a reason, which JSON has no room for:

- The unused-import and unused-variable rules are off for `.astro` files. Biome reads only the JavaScript and TypeScript in the file, not the markup, so it reports an import that only the markup uses as unused. `astro check` reads the whole file and still fails on code that is unused.
- Markdown is excluded. Biome would pad every table to equal column widths, so changing one cell could change every row in the diff.
- `.claude/worktrees` and `.superpowers`, which hold agents' local working files, are excluded with `!!`, which keeps Biome from scanning them at all. Each git worktree under `.claude/worktrees` has its own `biome.json`, and Biome stops with an error when it finds a second root configuration inside the project.
