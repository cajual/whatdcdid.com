import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { IngestEnv } from "../env";
import { type ExplainerBody, explainerSchema } from "../lib/explainers";
import { countPages } from "./opinion-pdf";
import { describeOpinion, type OpinionFacts, systemPrompt } from "./prompt";

// The one request that the site sends to a model. docs/wiki/integration-explainers.md says what
// it holds and how each way it can end is counted.

const model = "claude-opus-5-6";
// Thinking counts towards this too.
const maxTokens = 16_000;
// For the whole answer. The SDK reckons with an hour for 128,000 tokens, which makes 7.5 minutes
// for `maxTokens`. The SDK itself gives up earlier if nothing at all arrives for five minutes.
export const requestLimitMs = 8 * 60_000;
// The SDK would repeat a request that failed, which can be billed and which the limit on requests
// in a day could not count. The next run is the retry.
const maxRetries = 0;
// Bounds what one request can cost. The API itself takes 600 pages.
const maxPages = 120;
// The count of pages can be wrong, so the size is limited too. The largest of the Court's files
// with up to 120 pages had 1,208,669 bytes on 2026-12-31. The API takes 32 MB.
const maxBytes = 1_250_000;
// The Court's files had at least 5,223 bytes a page, so one of this size has at most about 115
// pages, whatever the count says.
const maxBytesUncounted = 600_000;
// A larger file with more than this for each page counted must have pages that were not counted.
// The Court's files had at most 50,292.
const maxBytesPerPage = 60_000;

/** The part of the SDK's client that the loader uses. */
export type ExplainerClient = { messages: Pick<Anthropic.Messages, "stream"> };

/** `options` is for tests, which answer requests themselves. */
export function createExplainerClient(
  apiKey: string,
  options: { fetch?: typeof fetch; maxRetries?: number } = {},
): ExplainerClient {
  return new Anthropic({
    apiKey,
    // The SDK takes each option left out here from the environment. A shell can have its variables
    // set for another tool, which would send our key and the documents to another host.
    baseURL: "https://api.anthropic.com",
    authToken: null,
    webhookKey: null,
    openTelemetry: false,
    maxRetries,
    // At the level "debug", which ANTHROPIC_LOG can set, the SDK prints whole requests.
    logLevel: "off",
    ...options,
  });
}

/** Why the source may not use the model. */
export type ExplainersSkipped =
  "off" | "no key" | "ANTHROPIC_CUSTOM_HEADERS is set";

/** The client, if EXPLAINERS turns the source on and there is a key. */
export function chooseExplainerClient(
  env: IngestEnv,
): ExplainerClient | ExplainersSkipped {
  if (!env.EXPLAINERS) return "off";
  if (!env.ANTHROPIC_API_KEY) return "no key";
  // The SDK adds these headers to every request, and no option stops it. It trims the value too.
  if (process.env.ANTHROPIC_CUSTOM_HEADERS?.trim()) {
    return "ANTHROPIC_CUSTOM_HEADERS is set";
  }
  return createExplainerClient(env.ANTHROPIC_API_KEY);
}

export interface Usage {
  /** Input at the full price or written to the cache. */
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

/** An answer that is not stored, by the field of the run's summary that counts it. */
export type Discarded =
  "refused" | "cutOff" | "schemaFailed" | "invalid" | "tooLarge";

export type Explanation = { usage: Usage } & (
  | { kind: "explained"; body: ExplainerBody; model: string }
  | { kind: "discarded"; reason: Discarded }
);

/** Whether the file has too many pages, by their count or by its size. */
export function isTooLarge(pdf: Buffer): boolean {
  const bytes = pdf.byteLength;
  const pages = countPages(pdf);
  return (
    pages > maxPages ||
    bytes > maxBytes ||
    (bytes > maxBytesUncounted && bytes > pages * maxBytesPerPage)
  );
}

/**
 * The format with a `parse` that returns null where the SDK's throws. Otherwise an answer that
 * was cut off would throw before its `stop_reason` and its usage could be read.
 */
function outputFormat() {
  return {
    ...zodOutputFormat(explainerSchema),
    parse(content: string): ExplainerBody | null {
      try {
        return explainerSchema.parse(JSON.parse(content));
      } catch {
        return null;
      }
    },
  };
}

function discardReason(
  stopReason: Anthropic.StopReason | null,
): Discarded | null {
  switch (stopReason) {
    case "end_turn":
      return null;
    case "refusal":
      return "refused";
    case "max_tokens":
      return "cutOff";
    case "schema_enforcement_failed":
      return "schemaFailed";
    case "model_context_window_exceeded":
      return "tooLarge";
    default:
      return "invalid";
  }
}

/** An answer that began and then stopped arriving. */
class AnswerTimedOut extends Error {
  override name = "AnswerTimedOut";
}

/**
 * Asks the model to explain an opinion. The answer is streamed, because a connection on which
 * nothing arrives for minutes can be dropped. Throws the SDK's typed errors,
 * and `AnswerTimedOut`.
 */
export async function explainOpinion(
  client: ExplainerClient,
  pdf: Buffer,
  facts: OpinionFacts,
  signal: AbortSignal = AbortSignal.timeout(requestLimitMs),
): Promise<Explanation> {
  const stream = client.messages.stream(
    {
      model,
      max_tokens: maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: outputFormat() },
      system: [
        {
          type: "text",
          text: systemPrompt,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: {
                type: "base64",
                media_type: "application/pdf",
                data: pdf.toString("base64"),
              },
            },
            { type: "text", text: describeOpinion(facts) },
          ],
        },
      ],
    },
    { signal },
  );
  let hasBegun = false;
  stream.on("connect", () => {
    hasBegun = true;
  });
  const message = await stream.finalMessage().catch((error: unknown) => {
    // The SDK throws the same error when it cannot even connect in time.
    const isTimeout = error instanceof Anthropic.APIConnectionTimeoutError;
    throw hasBegun && isTimeout ? new AnswerTimedOut() : error;
  });
  const usage = {
    inputTokens:
      message.usage.input_tokens +
      (message.usage.cache_creation_input_tokens ?? 0),
    cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
    outputTokens: message.usage.output_tokens,
  };
  const reason = discardReason(message.stop_reason);
  if (reason) return { kind: "discarded", reason, usage };
  const body = message.parsed_output;
  if (!body) return { kind: "discarded", reason: "invalid", usage };
  return { kind: "explained", body, model: message.model, usage };
}

/**
 * What a failed request means for the run. `account`: every later request would fail too, as
 * with a bad key. `request`: the API refused the request and did not say that the document is at
 * fault, so it can be the account, the request, or the document. `temporary`: the next run may
 * succeed. `timedOut`: a limit on time ended it, which says something about the opinion only if
 * the answer had begun or the whole limit had passed. `tooLarge` and `rejected`: the API does
 * not accept this document. `unexpected`: not an error of the API, so a fault in our code.
 */
export type CallFailure =
  | "account"
  | "request"
  | "temporary"
  | "timedOut"
  | "tooLarge"
  | "rejected"
  | "unexpected";

// The codes of a 400 that name the document: the file is corrupt or cannot be rendered, or the
// PDFs hold too much text. A request has one document, so it is the one meant.
const documentCodes: unknown[] = [
  "media_processing_failed",
  "document_text_limit_exceeded",
];
// An error that arrives after the answer began has no status, only a type.
const temporaryTypes: unknown[] = [
  "api_error",
  "overloaded_error",
  "rate_limit_error",
  "timeout_error",
];

export function classifyCallError(error: unknown): CallFailure {
  if (
    error instanceof AnswerTimedOut ||
    // The signal in `explainOpinion`. Nothing else ends a request.
    error instanceof Anthropic.APIUserAbortError
  ) {
    return "timedOut";
  }
  if (!(error instanceof Anthropic.APIError)) {
    // The SDK's base error is an answer that broke off.
    return error instanceof Anthropic.AnthropicError
      ? "temporary"
      : "unexpected";
  }
  if (documentCodes.includes(error.errorCode)) return "rejected";
  if (error instanceof Anthropic.ContentTooLargeError) return "tooLarge";
  if (
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.RequestTimeoutError ||
    error instanceof Anthropic.ConflictError ||
    error instanceof Anthropic.APIConnectionError ||
    // Includes an overloaded API (529).
    error instanceof Anthropic.InternalServerError ||
    (error.status === undefined && temporaryTypes.includes(error.type))
  ) {
    return "temporary";
  }
  // Every other 400, and a 422. An empty credit balance, a limit on spending, and a setting for
  // data retention can all be answered with a 400, and only their words tell them apart.
  const isRefusal =
    error.status === undefined || [400, 422].includes(error.status);
  return isRefusal && error.type === "invalid_request_error"
    ? "request"
    : "account";
}

/**
 * The API's answer without its words, for the summary and to compare two answers by. A type or a
 * code that is not a plain name is left out, because Postgres refuses some characters in JSON.
 */
export function summarizeCallError(error: unknown): string {
  if (!(error instanceof Anthropic.APIError)) return "- - -";
  const { status, type, errorCode } = error;
  const name = (value: unknown) =>
    typeof value === "string" && /^\w{1,100}$/.test(value) ? value : "-";
  return `${status ?? "-"} ${name(type)} ${name(errorCode)}`;
}

/**
 * The failure for the run's error. It can hold the API's own words, which say what to fix. Of any
 * other error it gives the name only, because its message could quote a document.
 */
export function describeCallError(error: unknown): string {
  if (!(error instanceof Anthropic.APIError)) {
    return error instanceof Error ? error.name : "unknown error";
  }
  const { status, type, errorCode, apiMessage } = error;
  const code = errorCode ? ` ${errorCode}` : "";
  const words = apiMessage ? `: ${apiMessage.slice(0, 300)}` : "";
  return `${status ?? "no status"} ${type ?? "unknown error"}${code}${words}`;
}
