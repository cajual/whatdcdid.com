import { loadEnv } from "../env";
import { createDb } from "./client";

const env = loadEnv(process.env);

/** The web process's only database handle. */
export const { db } = createDb(env.DATABASE_URL, { connectTimeoutSeconds: 5 });
