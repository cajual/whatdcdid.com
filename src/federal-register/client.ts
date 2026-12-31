import type { z } from "zod";
import { RequestError, readBody, withTimeout } from "../ingest/fetch";

// docs/wiki/integration-federal-register.md describes the API. It needs no key.

const root = "https://www.federalregister.gov/api/v1/";
const userAgent = "presidential-documents-reader/1.0";
const timeoutMs = 20_000;
// The whole list of a term was 0.4 MB after two years.
const maxBytes = 10_000_000;

/** A request to federalregister.gov that failed. The message never quotes the body. */
export class FederalRegisterError extends RequestError {
  override name = "FederalRegisterError";
}

export interface FederalRegisterClient {
  /** One GET of a JSON answer, parsed with `schema`. */
  get<T>(address: string, schema: z.ZodType<T>): Promise<T>;
  /** How many requests it has sent. */
  readonly requests: number;
}

/** There are no retries: the next scheduled run is the retry. */
export function createFederalRegisterClient(
  fetchFn: typeof fetch,
): FederalRegisterClient {
  const timedFetch = withTimeout(fetchFn, timeoutMs);
  let requests = 0;

  return {
    async get(address, schema) {
      const url = URL.parse(address);
      if (!url?.href.startsWith(root)) {
        throw new TypeError(`"${address}" is not on ${root}`);
      }
      const label = `GET ${url.pathname}`;
      requests += 1;
      let response: Response;
      try {
        // A redirect is returned as a 3xx and fails below.
        response = await timedFetch(url.href, {
          headers: { "User-Agent": userAgent },
          redirect: "manual",
        });
      } catch (cause) {
        throw new FederalRegisterError(`${label}: no response`, {
          status: null,
          isTransient: true,
          cause,
        });
      }

      const { status } = response;
      if (status !== 200) {
        throw new FederalRegisterError(`${label}: ${status}`, {
          status,
          isTransient: status === 429 || status >= 500,
        });
      }

      let text: string | null;
      try {
        text = await readBody(response, maxBytes);
      } catch (cause) {
        throw new FederalRegisterError(
          `${label}: 200, but the body did not arrive`,
          { status, isTransient: true, cause },
        );
      }
      const refuse = (problem: string) =>
        new FederalRegisterError(`${label}: 200, but the body ${problem}`, {
          status,
          isTransient: false,
        });
      if (text === null) throw refuse(`is larger than ${maxBytes} bytes`);

      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        // The parser's error is not attached as the cause: it quotes the start of the body.
        throw refuse("is not JSON");
      }
      const result = schema.safeParse(body);
      if (result.success) return result.data;
      const [issue] = result.error.issues;
      throw refuse(
        `does not match the schema at ${issue?.path.join(".")}: ${issue?.message}`,
      );
    },

    get requests() {
      return requests;
    },
  };
}
