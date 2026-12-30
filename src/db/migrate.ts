import { migrate } from "drizzle-orm/postgres-js/migrator";
import { type Env, EnvError, loadEnv } from "../env";
import { createDb } from "./client";

function loadEnvOrExit(): Env {
  try {
    return loadEnv(process.env);
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

const { db, close } = createDb(loadEnvOrExit().DATABASE_URL);
try {
  await migrate(db, { migrationsFolder: "drizzle" });
} finally {
  await close();
}
