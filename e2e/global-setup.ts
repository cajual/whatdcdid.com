import { sql } from "drizzle-orm";
import { PostgresError } from "postgres";
import { createDb } from "../src/db/client";
import { applyMigrations } from "../src/db/migrator";
import { seedDatabase } from "./seed";

/** Runs once before the browser tests: creates the database if needed, migrates, and seeds it. */
export default async function globalSetup() {
  // playwright.config.ts has checked that it is set.
  const url = process.env.E2E_DATABASE_URL ?? "";

  await createIfMissing(url);
  // Ask the server for the name instead of reading it from the URL, because a query
  // parameter in the URL can override the path.
  requireTestName(await currentDatabase(url));

  await applyMigrations(url);
  const { db, close } = createDb(url);
  try {
    await seedDatabase(db);
  } finally {
    await close();
  }
}

function requireTestName(name: string) {
  if (!name.endsWith("_test")) {
    throw new Error(
      `The browser tests delete data, so E2E_DATABASE_URL must name a database ending in _test. It names "${name}".`,
    );
  }
}

async function currentDatabase(url: string): Promise<string> {
  const { db, close } = createDb(url, { maxConnections: 1 });
  try {
    const [row] = await db.execute<{ name: string }>(
      sql`select current_database() as name`,
    );
    return row?.name ?? "";
  } finally {
    await close();
  }
}

async function createIfMissing(url: string) {
  try {
    await currentDatabase(url);
    return;
  } catch (error) {
    if (!isMissingDatabase(error)) throw error;
  }

  const serverUrl = new URL(url);
  const name = decodeURIComponent(serverUrl.pathname.slice(1));
  requireTestName(name);
  serverUrl.pathname = "/postgres";
  const { db, close } = createDb(serverUrl.href, { maxConnections: 1 });
  try {
    await db.execute(sql`create database ${sql.identifier(name)}`);
  } finally {
    await close();
  }
}

function isMissingDatabase(error: unknown): boolean {
  // Drizzle wraps the driver's error and keeps it as the cause.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  // SQLSTATE 3D000: the database does not exist.
  return cause instanceof PostgresError && cause.code === "3D000";
}
