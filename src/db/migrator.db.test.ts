import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { createDb } from "./client";
import { applyMigrations, migrationLock } from "./migrator";

const url = process.env.TEST_DATABASE_URL ?? "";

test("waits for another migration run to finish before starting", async () => {
  // Stand in for a second deploy's migration: hold the lock on a connection of our own.
  const holder = createDb(url, { maxConnections: 1 });
  const watcher = createDb(url);
  try {
    await holder.db.execute(sql`select pg_advisory_lock(${migrationLock})`);

    let settled = false;
    const run = applyMigrations(url).finally(() => {
      settled = true;
    });

    let waiting = false;
    while (!waiting && !settled) {
      const rows = await watcher.db.execute(
        sql`select 1 from pg_locks where locktype = 'advisory' and not granted`,
      );
      waiting = rows.length > 0;
    }
    expect(waiting).toBe(true);
    expect(settled).toBe(false);

    await holder.close();
    await run;
  } finally {
    await holder.close();
    await watcher.close();
  }
});
