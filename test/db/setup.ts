import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../../src/db/client";

/** Runs once before the database tests: checks the database, then applies the migrations. */
export async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Copy .env.example to .env and run the tests with `npm test`.",
    );
  }

  const { db, close } = createDb(url);
  try {
    // Ask the server for the name instead of reading it from the URL, because a query
    // parameter in the URL can override the path.
    const [row] = await db.execute<{ name: string }>(
      sql`select current_database() as name`,
    );
    if (!row?.name.endsWith("_test")) {
      throw new Error(
        `The tests delete data, so TEST_DATABASE_URL must name a database ending in _test. It names "${row?.name}".`,
      );
    }
    await migrate(db, { migrationsFolder: "drizzle" });
  } finally {
    await close();
  }
}
