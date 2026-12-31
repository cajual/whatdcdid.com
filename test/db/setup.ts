import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "../../src/db/client";

/** Runs once before the database tests: checks the database, then applies the migrations. */
export async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Copy .env.example to .env and run the tests with `pnpm test`.",
    );
  }

  await createIfMissing(url);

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

/**
 * Creates the database the address names when the server does not have it, so that a
 * second checkout can use a test database of its own. Only a name ending in _test is
 * created; any other is left for the check in `setup` to refuse.
 */
async function createIfMissing(url: string) {
  const serverUrl = new URL(url);
  const name = decodeURIComponent(serverUrl.pathname.slice(1));
  if (!name.endsWith("_test")) return;
  serverUrl.pathname = "/postgres";
  const { db, close } = createDb(serverUrl.href, { maxConnections: 1 });
  try {
    const found = await db.execute(
      sql`select 1 from pg_database where datname = ${name}`,
    );
    if (found.length === 0) {
      await db.execute(sql`create database ${sql.identifier(name)}`);
    }
  } finally {
    await close();
  }
}
