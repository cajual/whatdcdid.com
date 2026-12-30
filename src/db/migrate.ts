import { type Env, EnvError, loadEnv } from "../env";
import { applyMigrations } from "./migrator";

function loadEnvOrExit(): Env {
  try {
    return loadEnv(process.env);
  } catch (error) {
    if (!(error instanceof EnvError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

await applyMigrations(loadEnvOrExit().DATABASE_URL);
