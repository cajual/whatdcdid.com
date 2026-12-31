import { sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { applyMigrations } from "../src/db/migrator";
import {
  databaseName,
  requireE2eDatabase,
  requireE2eName,
  requireSeparateDatabase,
} from "./guard";
import { seedDatabase } from "./seed";

/** Runs once before the browser tests: creates the database if needed, migrates, and seeds it. */
export default async function globalSetup() {
  // playwright.config.ts has checked that it is set.
  const url = process.env.E2E_DATABASE_URL ?? "";

  if ((await databaseName(url)) === null) await createDatabase(url);
  await requireSeparateDatabase(url, process.env.TEST_DATABASE_URL);

  const { db, close } = createDb(url);
  try {
    // The seed checks this too, but the migrations come first.
    await requireE2eDatabase(db);
    await applyMigrations(url);
    await seedDatabase(db);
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
