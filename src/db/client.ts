import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(
  databaseUrl: string,
  options: { connectTimeoutSeconds?: number } = {},
): { db: Db; close: () => Promise<void> } {
  const client = postgres(databaseUrl, {
    connect_timeout: options.connectTimeoutSeconds,
    // The driver prints every notice. Applying migrations raises two harmless
    // "already exists" notices each time, so ask Postgres for warnings and above only.
    connection: { client_min_messages: "warning" },
  });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}
