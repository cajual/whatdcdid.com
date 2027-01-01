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

/** A successful response. `text` is what the model wrote. */
export function answer(
  text: string = JSON.stringify(explanation),
  stopReason = "end_turn",
): Response {
  return Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    content: [
      { type: "thinking", thinking: "", signature: "x" },
      ...(text ? [{ type: "text", text }] : []),
    ],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: 1000,
      cache_creation_input_tokens: 100,
      cache_read_input_tokens: 10,
      output_tokens: 50,
    },
  });
}

export function apiError(
  status: number,
  type: string,
  message = "words of the API",
): Response {
  return Response.json({ type: "error", error: { type, message } }, { status });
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
