import { createCongressClient } from "../congress/client";
import { createDb } from "../db/client";
import { loadIngestEnv } from "../env";
import { createExplainerClient } from "../explainers/model";
import { withTimeout } from "./fetch";
import { sources } from "./registry";
import {
  describeError,
  describeResult,
  oneLine,
  type RunDeps,
  runAll,
  sanitizeError,
} from "./run";

const fetchTimeoutMs = 30_000;
// Leaves ten minutes before the next scheduled run, for the source that is running at the
// deadline to finish.
const timeLimitMs = 20 * 60 * 1000;

// Filled once the environment is read. No error before that can contain the key.
const secrets: string[] = [];

/** Returns whether every source succeeded or was skipped. */
async function ingest(): Promise<boolean> {
  const clock = () => new Date();
  const deadline = new Date(clock().getTime() + timeLimitMs);
  const env = loadIngestEnv(process.env);
  secrets.push(env.CONGRESS_API_KEY);
  const anthropicKey = env.ANTHROPIC_API_KEY;
  if (anthropicKey) secrets.push(anthropicKey);
  const { db, close } = createDb(env.DATABASE_URL);
  try {
    const timedFetch = withTimeout(fetch, fetchTimeoutMs);
    const deps: RunDeps = {
      db,
      clock,
      fetch: timedFetch,
      createCongressClient: (budget) =>
        createCongressClient({
          fetch: timedFetch,
          apiKey: env.CONGRESS_API_KEY,
          budget,
        }),
      explainerClient: anthropicKey
        ? createExplainerClient(anthropicKey)
        : null,
      secrets,
      deadline,
    };
    const results = await runAll(deps, sources);
    for (const result of results) console.log(describeResult(result));
    return results.every(({ status }) => status !== "failed");
  } finally {
    await close();
  }
}

try {
  if (!(await ingest())) process.exitCode = 1;
} catch (error) {
  console.error(oneLine(sanitizeError(describeError(error), secrets)));
  process.exitCode = 1;
}
