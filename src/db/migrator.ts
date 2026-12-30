import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

/** The advisory lock a migration run holds. Any fixed number works; it only has to be the same everywhere. */
export const migrationLock = 4_203_981;

/**
 * Applies the migrations in `drizzle/`, one run at a time.
 *
 * Drizzle reads the last applied migration before it opens its transaction, so two runs
 * that overlap would both try to apply the same migration and the second would fail. The
 * lock belongs to the connection, which is why there is only one, and Postgres releases
 * it when the connection closes.
 */
export async function applyMigrations(databaseUrl: string): Promise<void> {
  const { db, close } = createDb(databaseUrl, { maxConnections: 1 });
  try {
    await db.execute(sql`select pg_advisory_lock(${migrationLock})`);
    await migrate(db, { migrationsFolder: "drizzle" });
  } finally {
    await close();
  }
}
