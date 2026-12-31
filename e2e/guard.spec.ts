import { expect, test } from "@playwright/test";
import { createDb } from "../src/db/client";
import {
  databaseInThe120th,
  requireE2eName,
  requireSeparateDatabase,
  requireTwoDatabases,
} from "./guard";
import { seedDatabase } from "./seed";

// The setup has already used this address, so it is set.
const e2eUrl = process.env.E2E_DATABASE_URL ?? "";

/** The same server's default database, which holds none of our tables. */
function defaultDatabaseUrl(): string {
  const url = new URL(e2eUrl);
  url.pathname = "/postgres";
  return url.href;
}

test("the seed refuses a database that is not the browser tests' own", async () => {
  const { db, close } = createDb(defaultDatabaseUrl());
  try {
    await expect(seedDatabase(db)).rejects.toThrow(
      /ending in _e2e_test. It names "postgres"/,
    );
  } finally {
    await close();
  }
});

test("a name that ends in _test alone is refused", () => {
  expect(() => requireE2eName("whatdcdid_test")).toThrow(/_e2e_test/);
  expect(() => requireE2eName("whatdcdid_e2e_test")).not.toThrow();
});

test("the database Vitest uses is refused, however its address is written", async () => {
  const { pathname } = new URL(e2eUrl);
  const hidden = new URL(defaultDatabaseUrl());
  hidden.searchParams.set("dbname", pathname.slice(1));
  for (const testUrl of [e2eUrl, hidden.href]) {
    await expect(requireSeparateDatabase(e2eUrl, testUrl)).rejects.toThrow(
      /TEST_DATABASE_URL/,
    );
  }
});

test("another database, a missing one, or none at all is accepted for Vitest", async () => {
  const missing = new URL(e2eUrl);
  missing.pathname = "/whatdcdid_missing_test";
  for (const testUrl of [defaultDatabaseUrl(), missing.href, undefined]) {
    await requireSeparateDatabase(e2eUrl, testUrl);
  }
});

test("the two databases of the browser tests must not be one", async () => {
  await requireTwoDatabases(e2eUrl, databaseInThe120th(e2eUrl));
  // The parameter wins over the path, which is all that differs between the two addresses.
  const overridden = new URL(e2eUrl);
  overridden.searchParams.set("database", overridden.pathname.slice(1));
  await expect(
    requireTwoDatabases(overridden.href, databaseInThe120th(overridden.href)),
  ).rejects.toThrow(/E2E_DATABASE_URL leads to .* for both/);
});
