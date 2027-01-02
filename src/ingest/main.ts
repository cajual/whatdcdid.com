import { createCongressClient } from "../congress/client";
import { createDb } from "../db/client";
import { loadIngestEnv } from "../env";
import { chooseExplainerClient } from "../explainers/model";
import { judgeResults } from "./exit";
import { withTimeout } from "./fetch";
import { latestSuccesses } from "./freshness";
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

/** Returns whether the command succeeded, which `judgeResults` decides. */
async function ingest(): Promise<boolean> {
  const clock = () => new Date();
  const deadline = new Date(clock().getTime() + timeLimitMs);
  const env = loadIngestEnv(process.env);
  secrets.push(env.CONGRESS_API_KEY);
  if (env.ANTHROPIC_API_KEY) secrets.push(env.ANTHROPIC_API_KEY);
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
      explainerClient: chooseExplainerClient(env),
      secrets,
      deadline,
    };
    const results = await runAll(deps, sources);
    const unavailable = results
      .filter(({ isTransient }) => isTransient)
      .map(({ source }) => source);
    let verdict = judgeResults(results, [], clock());
    try {
      if (unavailable.length > 0) {
        const successes = await latestSuccesses(db, unavailable);
        verdict = judgeResults(results, successes, clock());
      }
    } finally {
      // Also if that query fails, or the log would not say what the run did.
      for (const result of results) {
        console.log(describeResult(result, verdict.notes.get(result.source)));
      }
    }
    return verdict.isOk;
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
