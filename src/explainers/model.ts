import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type ExplainerBody, explainerSchema } from "../lib/explainers";
import { countPages } from "./opinion-pdf";
import { describeOpinion, type OpinionFacts, systemPrompt } from "./prompt";

// The one request that the site sends to a model. docs/wiki/integration-explainers.md says what
// it holds and how each way it can end is counted.

const model = "claude-opus-5-6";
// Thinking counts towards this too.
const maxTokens = 16_000;
const timeoutMs = 4 * 60_000;
// The SDK would repeat a request that failed, which can be billed and which the limit on requests
// in a day could not count. The next run is the retry.
const maxRetries = 0;
// Bounds what one request can cost. The API itself takes 600 pages.
const maxPages = 120;
// For a file whose pages cannot be counted. The Court's files of 50 pages and more had at least
// 5,200 bytes a page on 2026-12-31, so this is at most about 115 pages.
const maxBytesUncounted = 600_000;
// The API takes a request of 32 MB. The rest of it needs far less than the 100 KB left here.
const maxEncodedBytes = 32_000_000 - 100_000;

/** The part of the SDK's client that the loader uses. */
export type ExplainerClient = { messages: Pick<Anthropic.Messages, "parse"> };

/** `options` is for tests, which answer requests themselves. */
export function createExplainerClient(
  apiKey: string,
  options: { fetch?: typeof fetch; maxRetries?: number } = {},
): ExplainerClient {
  return new Anthropic({
    apiKey,
    timeout: timeoutMs,
    maxRetries,
    // At the level "debug", which ANTHROPIC_LOG can set, the SDK prints whole requests.
    logLevel: "off",
    ...options,
  });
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

/** Whether the file is over our limit on pages or the API's on size. */
export function isTooLarge(pdf: Buffer): boolean {
  const encodedBytes = Math.ceil(pdf.byteLength / 3) * 4;
  const pages = countPages(pdf);
  return (
    encodedBytes > maxEncodedBytes ||
    pages > maxPages ||
    (pages === 0 && pdf.byteLength > maxBytesUncounted)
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

/** Asks the model to explain an opinion. Throws the SDK's typed errors. */
export async function explainOpinion(
  client: ExplainerClient,
  pdf: Buffer,
  facts: OpinionFacts,
): Promise<Explanation> {
  const message = await client.messages.parse({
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
 * with a bad key. `temporary`: the next run may succeed. `tooLarge` and `rejected`: the API does
 * not accept this document. `unexpected`: not an error of the API, so a fault in our code.
 */
export type CallFailure =
  "account" | "temporary" | "tooLarge" | "rejected" | "unexpected";

export function classifyCallError(error: unknown): CallFailure {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PaymentRequiredError ||
    error instanceof Anthropic.PermissionDeniedError ||
    // The model does not exist for this account.
    error instanceof Anthropic.NotFoundError
  ) {
    return "account";
  }
  if (error instanceof Anthropic.ContentTooLargeError) return "tooLarge";
  if (
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.RequestTimeoutError ||
    error instanceof Anthropic.ConflictError ||
    error instanceof Anthropic.APIConnectionError ||
    // Includes an overloaded API (529).
    error instanceof Anthropic.InternalServerError
  ) {
    return "temporary";
  }
  return error instanceof Anthropic.APIError ? "rejected" : "unexpected";
}

/**
 * The failure for the run's error. It can hold the API's own words, which say what to fix. Of any
 * other error it gives the name only, because its message could quote a document.
 */
export function describeCallError(error: unknown): string {
  if (!(error instanceof Anthropic.APIError)) {
    return error instanceof Error ? error.name : "unknown error";
  }
  const { status, type, apiMessage } = error;
  const words = apiMessage ? `: ${apiMessage.slice(0, 300)}` : "";
  return `${status ?? "no status"} ${type ?? "unknown error"}${words}`;
}
