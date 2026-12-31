import { setTimeout as sleep } from "node:timers/promises";
import { XMLParser } from "fast-xml-parser";
import type { z } from "zod";
import { RequestError, withTimeout } from "../ingest/fetch";

// The Senate publishes files and no API, so the client is gentle with its web server.
// docs/wiki/integration-votes.md describes the files.

const root = "https://www.senate.gov/";
// Where the site sends a request for some of the files that it does not have.
const notFoundPage = `${root}pagelayout/general/one_item_and_teasers/file_not_found.htm`;
const userAgent = "whatdcdid.com (+https://whatdcdid.com/methodology)";
const timeoutMs = 10_000;
const gapMs = 250;
export const maxOpenRequests = 4;
// The largest file recorded is a menu of 0.4 MB.
const maxBytes = 5_000_000;

/** A request to senate.gov that failed. The message never quotes the body. */
export class SenateError extends RequestError {
  override name = "SenateError";
  /**
   * True if the site says that it has no such file: a 404, an HTML page with status 200, or a
   * redirect to its page for files not found.
   */
  readonly isMissing: boolean;

  constructor(
    message: string,
    {
      isMissing = false,
      ...options
    }: ConstructorParameters<typeof RequestError>[1] & { isMissing?: boolean },
  ) {
    super(message, options);
    this.isMissing = isMissing;
  }
}

export interface SenateClient {
  /** One GET of an XML file, parsed with `schema`, whose top level is the root element. */
  get<T>(address: string, schema: z.ZodType<T>): Promise<T>;
}

// The elements that a file can repeat. Each is a list even when there is only one.
const repeated = new Set([
  "vote",
  "matter",
  "document",
  "amendment",
  "member",
  "senator",
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  ignoreDeclaration: true,
  // "00340" stays as it is.
  parseTagValue: false,
  parseAttributeValue: false,
  // Without this the parser leaves numeric references such as &#225; undecoded. It decodes
  // each one once and drops those that are not characters. A few names from HTML, such as
  // &copy;, come with it. Entities that a doctype defines do not depend on it: the parser
  // expands them either way, so `readXml` refuses every doctype.
  htmlEntities: true,
  isArray: (name) => repeated.has(name),
});

/** Throws if the text is not well-formed XML or has a doctype. */
function readXml(text: string): unknown {
  if (/<!doctype/i.test(text)) throw new Error("the file has a doctype");
  // Without `true` the parser accepts a file that was cut short. The argument is marked as
  // deprecated in favour of a separate package, which we do not need while it works.
  return parser.parse(text, true);
}

/** The body as text, or null if it is larger than `maxBytes`. Reading stops at the limit. */
async function readBody(response: Response): Promise<string | null> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  // Leaving the loop early cancels the rest of the body.
  for await (const chunk of response.body ?? []) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

/** `delay` is replaced in tests, so that they do not wait. */
export function createSenateClient(options: {
  fetch: typeof fetch;
  delay?: ((ms: number) => Promise<void>) | undefined;
}): SenateClient {
  const { delay = sleep } = options;
  const timedFetch = withTimeout(options.fetch, timeoutMs);
  let open = 0;
  const waiting: (() => void)[] = [];
  // Settles when the next request may start.
  let nextStart = Promise.resolve();

  /** Runs `send` once fewer than four requests are open and 250 ms after the last start. */
  async function takeTurn<T>(send: () => Promise<T>): Promise<T> {
    if (open < maxOpenRequests) open += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      const start = nextStart;
      nextStart = start.then(() => delay(gapMs));
      await start;
      return await send();
    } finally {
      // The place goes straight to the request that has waited longest.
      const next = waiting.shift();
      if (next) next();
      else open -= 1;
    }
  }

  async function request<T>(url: URL, schema: z.ZodType<T>): Promise<T> {
    const label = `GET ${url.pathname}`;
    let response: Response;
    try {
      // A redirect is returned as a 3xx and fails below.
      response = await timedFetch(url.href, {
        headers: { "User-Agent": userAgent },
        redirect: "manual",
      });
    } catch (cause) {
      throw new SenateError(`${label}: no response`, {
        status: null,
        isTransient: true,
        cause,
      });
    }

    const { status } = response;
    if (status !== 200) {
      const isSentToNotFound =
        status >= 300 &&
        status < 400 &&
        response.headers.get("location") === notFoundPage;
      throw new SenateError(`${label}: ${status}`, {
        status,
        isTransient: status === 429 || status >= 500,
        isMissing: status === 404 || isSentToNotFound,
      });
    }

    let text: string | null;
    try {
      text = await readBody(response);
    } catch (cause) {
      throw new SenateError(`${label}: 200, but the body did not arrive`, {
        status,
        isTransient: true,
        cause,
      });
    }

    if (text === null) {
      throw new SenateError(
        `${label}: 200, but the body is larger than ${maxBytes} bytes`,
        { status, isTransient: false },
      );
    }

    // What the site sends with status 200 for a file it does not have.
    if (/^\s*<(!doctype\s+)?html\b/i.test(text)) {
      throw new SenateError(`${label}: 200, but the body is HTML`, {
        status,
        isTransient: false,
        isMissing: true,
      });
    }

    let body: unknown;
    try {
      body = readXml(text);
    } catch {
      // The parser's error is not attached as the cause: it can quote the body.
      throw new SenateError(`${label}: 200, but the body is not usable XML`, {
        status,
        isTransient: false,
      });
    }

    const result = schema.safeParse(body);
    if (result.success) return result.data;
    const [issue] = result.error.issues;
    throw new SenateError(
      `${label}: 200, but the body does not match the schema at ${issue?.path.join(".")}: ${issue?.message}`,
      { status, isTransient: false },
    );
  }

  return {
    async get(address, schema) {
      const url = URL.parse(address);
      if (!url?.href.startsWith(root)) {
        throw new TypeError(`"${address}" is not on ${root}`);
      }
      return takeTurn(() => request(url, schema));
    },
  };
}
