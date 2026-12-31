import type { z } from "zod";

const apiOrigin = "https://api.congress.gov";
const apiRoot = `${apiOrigin}/v3`;
// The most results the API gives in one page.
const pageSize = "250";

/** A request that failed. The message has the status and the path, and never the key. */
export class CongressApiError extends Error {
  override name = "CongressApiError";
  /** Null when no response arrived. */
  readonly status: number | null;
  /** True for a 429, a 5xx, a timeout, or a network error: the next run may succeed. */
  readonly isTransient: boolean;

  constructor(
    message: string,
    options: { status: number | null; isTransient: boolean; cause?: unknown },
  ) {
    super(message, { cause: options.cause });
    this.status = options.status;
    this.isTransient = options.isTransient;
  }
}

export class RequestBudgetExhausted extends Error {
  override name = "RequestBudgetExhausted";
}

export interface CongressClient {
  /**
   * One GET, parsed with `schema`. Throws RequestBudgetExhausted before sending if none
   * remain. `onRequest` is called for each request sent, here and in `getAll`, so that a
   * caller can count its own when several share the budget.
   */
  get<T>(
    path: string,
    schema: z.ZodType<T>,
    params?: Record<string, string>,
    onRequest?: () => void,
  ): Promise<T>;
  /**
   * Follows `pagination.next` until it is absent, 250 results a page. It returns the whole
   * list or throws: if a page fails or the budget runs out partway, the pages already
   * fetched are discarded and their requests stay spent. So a caller's budget must cover
   * its longest list, with room to spare.
   */
  getAll<Item>(
    path: string,
    pageSchema: z.ZodType<{ items: Item[]; next?: string }>,
    params?: Record<string, string>,
    onRequest?: () => void,
  ): Promise<Item[]>;
  readonly remaining: number;
}

/**
 * `fetch` should already have a time limit (see withTimeout in src/ingest/fetch.ts).
 * There are no retries: the next scheduled run is the retry.
 */
export function createCongressClient(options: {
  fetch: typeof fetch;
  apiKey: string;
  budget: number;
}): CongressClient {
  let remaining = options.budget;

  async function request<T>(
    url: URL,
    schema: z.ZodType<T>,
    onRequest?: () => void,
  ): Promise<T> {
    const label = `GET ${url.pathname}${url.search}`;
    if (remaining <= 0) {
      throw new RequestBudgetExhausted(
        `no requests left in this run's budget of ${options.budget} for ${label}`,
      );
    }
    // Counted before anything is awaited, so calls that overlap cannot overspend.
    remaining -= 1;
    onRequest?.();

    let response: Response;
    try {
      // A redirect is returned as a 3xx and fails below, so the key is never sent on to
      // another host.
      response = await options.fetch(url, {
        headers: { "X-Api-Key": options.apiKey },
        redirect: "manual",
      });
    } catch (cause) {
      throw new CongressApiError(`${label}: no response`, {
        status: null,
        isTransient: true,
        cause,
      });
    }

    // The status decides before the body is read, so a failure that cannot succeed
    // next time is never taken for one that might.
    const { status } = response;
    if (!response.ok) {
      throw new CongressApiError(`${label}: ${status}`, {
        status,
        isTransient: status === 429 || status >= 500,
      });
    }

    let text: string;
    try {
      text = await response.text();
    } catch (cause) {
      throw new CongressApiError(
        `${label}: ${status}, but the body did not arrive`,
        { status, isTransient: true, cause },
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      // The parser's error is not attached as the cause: it quotes the start of the body.
      throw new CongressApiError(
        `${label}: ${status}, but the body is not JSON`,
        { status, isTransient: false },
      );
    }

    const result = schema.safeParse(body);
    if (result.success) return result.data;
    // Only the first problem is reported, and the ZodError is not attached as the cause.
    // It lists every problem, and a recorded error starts with its cause and is cut to
    // 2,000 characters, so a long list would push the path out of the record.
    const [issue] = result.error.issues;
    throw new CongressApiError(
      `${label}: ${status}, but the body does not match the schema at ${issue?.path.join(".")}: ${issue?.message}`,
      { status, isTransient: false },
    );
  }

  function firstUrl(path: string, params: Record<string, string>): URL {
    // Setting the query below would silently drop one written into the path, and a path
    // with no leading slash or with a ".." segment would land outside the API root.
    if (!path.startsWith("/") || /[?#]|(^|\/)\.\.(\/|$)/.test(path)) {
      throw new TypeError(
        `"${path}" must be a plain path under the API root, with any query passed as params`,
      );
    }
    // The key goes in a header, so it can never be part of a URL.
    if ("api_key" in params) {
      throw new TypeError("api_key must not be passed in params");
    }
    const url = new URL(apiRoot + path);
    url.search = new URLSearchParams({ ...params, format: "json" }).toString();
    return url;
  }

  return {
    get: async (path, schema, params = {}, onRequest) =>
      request(firstUrl(path, params), schema, onRequest),

    async getAll<Item>(
      path: string,
      pageSchema: z.ZodType<{ items: Item[]; next?: string }>,
      params: Record<string, string> = {},
      onRequest?: () => void,
    ) {
      const items: Item[] = [];
      let url = firstUrl(path, { ...params, limit: pageSize });
      while (true) {
        const page = await request(url, pageSchema, onRequest);
        items.push(...page.items);
        if (page.next === undefined) return items;
        const next = URL.parse(page.next);
        // The key goes with every request, so it must not follow a link off the API.
        if (next?.origin !== apiOrigin) {
          throw new CongressApiError(
            `GET ${url.pathname}: the next page is not at ${apiOrigin}`,
            { status: 200, isTransient: false },
          );
        }
        url = next;
      }
    },

    get remaining() {
      return remaining;
    },
  };
}
