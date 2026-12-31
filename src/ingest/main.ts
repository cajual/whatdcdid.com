import { createCongressClient } from "../congress/client";
import { createDb } from "../db/client";
import { loadIngestEnv } from "../env";
import { withTimeout } from "./fetch";
import { sources } from "./registry";
import { describeError, type RunDeps, runAll, sanitizeError } from "./run";

const fetchTimeoutMs = 30_000;
// Leaves ten minutes before the next scheduled run, for the source that is running at the
// deadline to finish.
const timeLimitMs = 20 * 60 * 1000;

// Filled once the environment is read. No error before that can contain the key.
const secrets: string[] = [];

/** An error can span several lines, and the log gets one line per result. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Returns whether every source succeeded or was skipped. */
async function ingest(): Promise<boolean> {
  const clock = () => new Date();
  const deadline = new Date(clock().getTime() + timeLimitMs);
  const env = loadIngestEnv(process.env);
  secrets.push(env.CONGRESS_API_KEY);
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
      secrets,
      deadline,
    };
    const results = await runAll(deps, sources);
    for (const { source, status, error } of results) {
      // runSource has already removed the secrets from `error`.
      console.log(oneLine(`${source} ${status}${error ? `: ${error}` : ""}`));
    }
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
