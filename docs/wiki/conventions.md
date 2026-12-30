# Conventions

## Tests

Tests never touch the network or the wall clock, so a test that passed yesterday fails today only if the code changed. Code that needs the time or makes requests takes its clock and its `fetch` as arguments, and the test passes in its own. Responses from the official feeds are recorded once and committed as fixtures.

Unit tests sit next to the file they test, as `src/**/*.test.ts`, and run in the Vitest project named `unit`. Tests that need a database will run against a local Postgres named by the environment variable `TEST_DATABASE_URL`. There are no database tests or recorded responses yet.

## Dependencies

Every dependency is pinned to an exact version. `.npmrc` sets `save-exact=true`, so `npm install <package>` writes one.

TypeScript stays on version 6 because `@astrojs/check` 0.9.12, which does the typechecking, accepts only TypeScript 5 or 6.

## Biome

Three settings in `biome.json` need a reason, which JSON has no room for:

- The unused-import and unused-variable rules are off for `.astro` files. Biome reads only the JavaScript and TypeScript in the file, not the markup, so it reports an import that only the markup uses as unused. `astro check` reads the whole file and still fails on code that is unused.
- Markdown is excluded. Biome would pad every table to equal column widths, so changing one cell could change every row in the diff.
- `.claude/worktrees` and `.superpowers`, which hold agents' local working files, are excluded with `!!`, which keeps Biome from scanning them at all. Each git worktree under `.claude/worktrees` has its own `biome.json`, and Biome stops with an error when it finds a second root configuration inside the project.
