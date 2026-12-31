/** The port the browser tests' server listens on when `E2E_PORT` is not set. */
const defaultPort = 4329;

/**
 * A port for one of the browser tests' servers: `E2E_PORT`, or 4329, plus `offset`. The
 * main server takes offset 0 and each extra server a spec starts takes its own. Two
 * checkouts can run the browser tests at the same time when each sets its own `E2E_PORT`.
 */
export function e2ePort(
  offset: number,
  env: { E2E_PORT?: string | undefined } = process.env,
): number {
  const value = env.E2E_PORT;
  if (value === undefined || value === "") return defaultPort + offset;
  const base = Number(value);
  if (!Number.isInteger(base) || base < 1024 || base > 65_000) {
    throw new Error(
      `E2E_PORT must be a whole number from 1024 to 65000. It is "${value}".`,
    );
  }
  return base + offset;
}
