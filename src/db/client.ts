import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(
  databaseUrl: string,
  options: { connectTimeoutSeconds?: number; maxConnections?: number } = {},
): { db: Db; close: () => Promise<void> } {
  const client = postgres(databaseUrl, {
    connect_timeout: options.connectTimeoutSeconds,
    max: options.maxConnections,
    // This applies to every connection made through createDb, not only to migrations:
    // Postgres sends warnings and above, and no notices. The driver prints every notice
    // it receives, and repeating a migration raises two harmless "already exists" ones.
    connection: { client_min_messages: "warning" },
  });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}
