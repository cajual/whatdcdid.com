import { sql } from "drizzle-orm";
import { PostgresError } from "postgres";
import { createDb, type Db } from "../src/db/client";

// The browser tests empty the database they are given. These checks keep them from emptying
// another one.

/** Refuses any name that does not mark the browser tests' own database. */
export function requireE2eName(name: string): void {
  if (!name.endsWith("_e2e_test")) {
    throw new Error(
      `The browser tests delete data, so E2E_DATABASE_URL must name a database ending in _e2e_test. It names "${name}".`,
    );
  }
}

/**
 * Asks the server for the name instead of reading it from the URL, because a query parameter
 * in the URL can override the path.
 */
export async function requireE2eDatabase(
  db: Pick<Db, "execute">,
): Promise<void> {
  requireE2eName(await currentDatabase(db));
}

/**
 * Refuses to run if Vitest uses a database of the same name. The servers are not compared:
 * one server can have several addresses, and two databases that share a name are a mistake
 * even on different servers.
 */
export async function requireSeparateDatabase(
  e2eUrl: string,
  testUrl: string | undefined,
): Promise<void> {
  if (!testUrl) return;
  const name = await databaseName(e2eUrl);
  if (name !== null && name === (await databaseName(testUrl))) {
    throw new Error(
      `E2E_DATABASE_URL and TEST_DATABASE_URL both name "${name}". The two kinds of test would delete each other's rows, so give each its own database.`,
    );
  }
}

/**
 * The address of the browser tests' second database, on the same server. It has the bills of the
 * 120th Congress too, for the test that runs in that Congress.
 */
export function databaseInThe120th(url: string): string {
  const address = new URL(url);
  address.pathname = `/in_120th_${address.pathname.slice(1)}`;
  return address.href;
}

/** The address of the browser tests' third database, which has the tables and no record. */
export function databaseWithoutRecords(url: string): string {
  const address = new URL(url);
  address.pathname = `/empty_${address.pathname.slice(1)}`;
  return address.href;
}

/**
 * Refuses two addresses that lead to one database, as when a query parameter overrides the path.
 * The second seed would replace the first. Databases that do not exist yet have no name to compare.
 */
export async function requireTwoDatabases(
  url: string,
  secondUrl: string,
): Promise<void> {
  const name = await databaseName(url);
  if (name !== null && name === (await databaseName(secondUrl))) {
    throw new Error(
      `E2E_DATABASE_URL leads to "${name}" for both databases of the browser tests. Name the database in the path of the address and not in a query parameter.`,
    );
  }
}

/** The name of the database the URL leads to, or null if that database does not exist. */
export async function databaseName(url: string): Promise<string | null> {
  const { db, close } = createDb(url, { maxConnections: 1 });
  try {
    return await currentDatabase(db);
  } catch (error) {
    if (isMissingDatabase(error)) return null;
    throw error;
  } finally {
    await close();
  }
}

async function currentDatabase(db: Pick<Db, "execute">): Promise<string> {
  const [row] = await db.execute<{ name: string }>(
    sql`select current_database() as name`,
  );
  if (!row) throw new Error("The server did not give the database's name.");
  return row.name;
}

function isMissingDatabase(error: unknown): boolean {
  // Drizzle wraps the driver's error and keeps it as the cause.
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  // SQLSTATE 3D000: the database does not exist.
  return cause instanceof PostgresError && cause.code === "3D000";
}
