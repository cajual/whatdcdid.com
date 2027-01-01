import { createExplainerClient } from "../src/explainers/model";
import type { ExplainerBody } from "../src/lib/explainers";

// Answers of the Claude API for the tests, which never call it. The client is the real SDK, so
// its parsing and its typed errors are tested too.

export const explanation: ExplainerBody = {
  inOneSentence: "The Court decided that the privacy law covers this buyer.",
  whatHappened: [
    "A subscriber sued a company for sharing viewing records.",
    "The question was who counts as a consumer.",
  ],
  whatTheCourtDecided: [
    "A subscriber to any of the company's services is a consumer.",
    "The case goes back to the lower court.",
  ],
  whatItMeans: ["A newsletter subscriber can sue under this law."],
  precedent: "Courts must read the word consumer this way.",
  overruled: null,
  termsExplained: [{ term: "Consumer", meaning: "A person the law protects." }],
};

/** A streamed response: its status is 200 whatever the events say. */
function stream(events: { type: string; [field: string]: unknown }[]) {
  const text = events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join("");
  return new Response(text, {
    headers: { "content-type": "text/event-stream" },
  });
}

const start = {
  type: "message_start",
  message: {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: [],
    stop_reason: null,
    stop_sequence: null,
    usage: {
      input_tokens: 1000,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 10,
      output_tokens: 1,
    },
  },
};

/** One block of the answer, which arrives as `delta`. */
const block = (index: number, content_block: object, delta: object) => [
  { type: "content_block_start", index, content_block },
  { type: "content_block_delta", index, delta },
  { type: "content_block_stop", index },
];

/** A whole answer. `text` is what the model wrote. */
export function answer(
  text: string = JSON.stringify(explanation),
  stopReason = "end_turn",
): Response {
  return stream([
    start,
    ...block(
      0,
      { type: "thinking", thinking: "", signature: "" },
      { type: "signature_delta", signature: "x" },
    ),
    { type: "ping" },
    ...(text
      ? block(1, { type: "text", text: "" }, { type: "text_delta", text })
      : []),
    {
      type: "message_delta",
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: 50 },
    },
    { type: "message_stop" },
  ]);
}

/** An answer that began and then failed with an error event, or just ended. */
export function brokenAnswer(type?: string): Response {
  const error = { type, message: "words of the API" };
  return stream([start, ...(type ? [{ type: "error", error }] : [])]);
}

export function apiError(
  status: number,
  type: string,
  message = "words of the API",
  code?: string,
): Response {
  const details = code ? { error_code: code } : undefined;
  return Response.json(
    { type: "error", error: { type, message, details } },
    { status },
  );
}

/** What `fetch` throws when a limit on time ends the request. */
export function timeOut(): never {
  throw new DOMException("This operation was aborted", "AbortError");
}

/** A client whose requests `respond` answers. It does not retry, so that no test waits. */
export function fakeExplainerClient(
  respond: (body: string) => Response | Promise<Response>,
) {
  const requests: {
    url: string;
    headers: Headers;
    // biome-ignore lint/suspicious/noExplicitAny: the body as it was sent
    body: any;
  }[] = [];
  const client = createExplainerClient("test-key", {
    maxRetries: 0,
    fetch: async (input, init) => {
      const body = String(init?.body);
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(body),
      });
      return respond(body);
    },
  });
  return { client, requests };
}
