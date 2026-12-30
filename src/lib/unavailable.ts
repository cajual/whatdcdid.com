import { SITE_NAME } from "./site";

const connectionCodes = new Set([
  // Node's network errors.
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  // The postgres package's own. Its fourth, CONNECTION_ENDED, is left out: it means our code
  // sent a query after closing the pool, which is a bug and not an outage.
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_DESTROYED",
]);

// SQLSTATE codes: 08 is a failed connection, 53 is a server out of resources (including too
// many connections), and 57P is a server that is starting up or shutting down.
const outageSqlState = /^(08...|53...|57P..)$/;

/** True only when the database could not be reached, so that a bug is not reported as an outage. */
export function isDatabaseUnavailable(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (
      "code" in e &&
      typeof e.code === "string" &&
      (connectionCodes.has(e.code) || outageSqlState.test(e.code))
    ) {
      return true;
    }
  }
  return false;
}

const unavailablePage = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <meta name="color-scheme" content="light dark" />
    <title>Temporarily unavailable | ${SITE_NAME}</title>
  </head>
  <body>
    <h1>${SITE_NAME} is temporarily unavailable</h1>
    <p>The site cannot reach its database right now. Please try again in a minute.</p>
  </body>
</html>
`;

export async function handleRequest(
  next: () => Promise<Response>,
): Promise<Response> {
  try {
    return await next();
  } catch (error) {
    if (!isDatabaseUnavailable(error)) throw error;
    console.error("Database unavailable, answered with a 503:", error);
    return new Response(unavailablePage, {
      status: 503,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "retry-after": "60",
      },
    });
  }
}
