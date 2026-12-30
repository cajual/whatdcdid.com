import { createDb } from "../db/client";
import { loadEnv } from "../env";
import { withTimeout } from "./fetch";
import { sources } from "./registry";
import { describeError, runAll, sanitizeError } from "./run";

const fetchTimeoutMs = 30_000;

/** An error can span several lines, and the log gets one line per result. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ");
}

/** Returns whether every source succeeded or was skipped. */
async function ingest(): Promise<boolean> {
  const { db, close } = createDb(loadEnv(process.env).DATABASE_URL);
  try {
    const deps = {
      db,
      clock: () => new Date(),
      fetch: withTimeout(fetch, fetchTimeoutMs),
    };
    const results = await runAll(deps, sources);
    for (const { source, status, error } of results) {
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
  console.error(oneLine(sanitizeError(describeError(error))));
  process.exitCode = 1;
}
