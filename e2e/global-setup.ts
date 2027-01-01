import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { applyMigrations } from "../src/db/migrator";
import { billsOfThe120th } from "./fixtures";
import {
  databaseInThe120th,
  databaseName,
  databaseWithoutRecords,
  requireE2eDatabase,
  requireE2eName,
  requireSeparateDatabase,
  requireTwoDatabases,
} from "./guard";
import { seedDatabase } from "./seed";
import { votesAroundThe120th } from "./votes-fixtures";

/** Runs once before the browser tests, to prepare their three databases. */
export default async function globalSetup() {
  // playwright.config.ts has checked that it is set.
  const url = process.env.E2E_DATABASE_URL ?? "";
  const secondUrl = databaseInThe120th(url);
  await requireTwoDatabases(url, secondUrl);
  await prepare(url);
  await prepare(secondUrl, {
    bills: billsOfThe120th,
    votes: votesAroundThe120th,
    stoppedBy: "deadline",
  });
  await prepare(databaseWithoutRecords(url), null);
}

/** Creates the database if needed, migrates it, and seeds it. With null it stays without a record. */
async function prepare(
  url: string,
  more?: Parameters<typeof seedDatabase>[1] | null,
) {
  if ((await databaseName(url)) === null) await createDatabase(url);
  await requireSeparateDatabase(url, process.env.TEST_DATABASE_URL);

  const { db, close } = createDb(url);
  try {
    // The seed checks this too, but the migrations come first.
    await requireE2eDatabase(db);
    await applyMigrations(url);
    if (more !== null) await seedDatabase(db, more);
  } finally {
    await close();
  }
}

async function createDatabase(url: string) {
  const serverUrl = new URL(url);
  const name = decodeURIComponent(serverUrl.pathname.slice(1));
  requireE2eName(name);
  serverUrl.pathname = "/postgres";
  const { db, close } = createDb(serverUrl.href, { maxConnections: 1 });
  try {
    await db.execute(sql`create database ${sql.identifier(name)}`);
  } finally {
    await close();
  }
}
