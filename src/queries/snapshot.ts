import { is } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";

/**
 * Runs `read` against the database as it stood at the first query. Every function that
 * reads more than once uses it, so that an ingest that commits in between cannot give a
 * page a mix of old and new rows. Inside another snapshot it uses that one.
 */
export function inSnapshot<Result>(
  db: Db,
  read: (snapshot: Db) => Promise<Result>,
): Promise<Result> {
  if (is(db, PgTransaction)) return read(db);
  return db.transaction(read, {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
}
