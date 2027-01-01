import { setTimeout as sleep } from "node:timers/promises";
import { RequestError, readBody, withTimeout } from "../ingest/fetch";

// docs/wiki/integration-supreme-court.md describes the pages.

// The only parts of the site we read. Its robots.txt closes /rss/, /images/, and /cdn/.
const pages =
  /^https:\/\/www\.supremecourt\.gov\/(?:opinions\/slipopinion\/|oral_arguments\/argument_transcript\/|docket\/docketfiles\/html\/public\/[a-z\d-]+\.html$)/;
const userAgent = "records-reader/1.0";
const timeoutMs = 20_000;
// robots.txt asks for one second. A timer can end slightly early.
const gapMs = 1_100;
// The longest list recorded is 0.1 MB, and the longest docket page seen is 0.3 MB.
const maxBytes = 1_000_000;

/** A request to supremecourt.gov that failed. The message never quotes the body. */
export class SupremeCourtError extends RequestError {
  override name = "SupremeCourtError";
  /** Where the answer redirects to, or null if it does not. */
  readonly redirectedTo: string | null;

  constructor(
    message: string,
    options: ConstructorParameters<typeof RequestError>[1] & {
      redirectedTo?: string | null;
    },
  ) {
    super(message, options);
    this.redirectedTo = options.redirectedTo ?? null;
  }
}

export interface SupremeCourtClient {
  /** One GET of a page. Call it again only after it has settled. */
  get(address: string): Promise<string>;
  /** How many requests it has sent. */
  readonly requests: number;
}

/**
 * There are no retries: the next scheduled run is the retry. `delay` is replaced in tests, so
 * that they do not wait.
 */
export function createSupremeCourtClient(options: {
  fetch: typeof fetch;
  delay?: ((ms: number) => Promise<void>) | undefined;
}): SupremeCourtClient {
  const { delay = sleep } = options;
  const timedFetch = withTimeout(options.fetch, timeoutMs);
  let requests = 0;

  return {
    async get(address) {
      const url = URL.parse(address);
      if (!url || !pages.test(url.href)) {
        throw new TypeError(`"${address}" is not one of the pages we read`);
      }
      const label = `GET ${url.pathname}`;
      if (requests > 0) await delay(gapMs);
      requests += 1;
      let response: Response;
      try {
        // The site redirects from a list that does not exist. That is returned as a 3xx and
        // fails below.
        response = await timedFetch(url.href, {
          headers: { "User-Agent": userAgent },
          redirect: "manual",
        });
      } catch (cause) {
        throw new SupremeCourtError(`${label}: no response`, {
          status: null,
          isTransient: true,
          cause,
        });
      }

      const { status } = response;
      if (status !== 200) {
        const location = response.headers.get("location");
        throw new SupremeCourtError(`${label}: ${status}`, {
          status,
          isTransient: status === 429 || status >= 500,
          redirectedTo:
            status === 302 && location !== null
              ? (URL.parse(location, url)?.href ?? null)
              : null,
        });
      }

      let text: string | null;
      try {
        text = await readBody(response, maxBytes);
      } catch (cause) {
        throw new SupremeCourtError(
          `${label}: 200, but the body did not arrive`,
          { status, isTransient: true, cause },
        );
      }
      if (text === null) {
        throw new SupremeCourtError(
          `${label}: 200, but the body is larger than ${maxBytes} bytes`,
          { status, isTransient: false },
        );
      }
      return text;
    },

    get requests() {
      return requests;
    },
  };
}
