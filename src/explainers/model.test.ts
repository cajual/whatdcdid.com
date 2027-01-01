import { afterEach, expect, test, vi } from "vitest";
import {
  answer,
  apiError,
  explanation,
  fakeExplainerClient,
} from "../../test/explainers";
import {
  classifyCallError,
  createExplainerClient,
  describeCallError,
  explainOpinion,
  isTooLarge,
} from "./model";
import { systemPrompt } from "./prompt";

const pdf = Buffer.from("%PDF-1.6 <</Type/Page>>");
const facts = {
  caseName: "Salazar v. Paramount Global",
  docketNumber: "25-459",
  decidedOn: "2026-12-09",
  courtSummary: "A summary.",
};

const explain = (response: () => Response) => {
  const { client, requests } = fakeExplainerClient(response);
  return explainOpinion(client, pdf, facts).then(
    (result) => ({ result, requests }),
    (error: unknown) => ({ error, requests }),
  );
};

afterEach(() => vi.restoreAllMocks());

test("sends the PDF, the facts, and the instructions, and returns the checked answer", async () => {
  const sent = await explain(() => answer());
  expect(sent).toMatchObject({
    result: {
      kind: "explained",
      body: explanation,
      model: "claude-opus-5-6",
      usage: { inputTokens: 1100, cacheReadTokens: 10, outputTokens: 50 },
    },
  });
  expect(sent.requests).toHaveLength(1);
  const body = sent.requests[0]?.body;
  expect(body).toMatchObject({
    model: "claude-opus-5-6",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: { type: "json_schema" } },
    system: [
      {
        type: "text",
        text: systemPrompt,
        cache_control: { type: "ephemeral" },
      },
    ],
  });
  const [document, text] = body.messages[0].content;
  expect(document).toEqual({
    type: "document",
    source: {
      type: "base64",
      media_type: "application/pdf",
      data: pdf.toString("base64"),
    },
  });
  expect(text.text).toContain("Docket number: 25-459");
});

test.each([
  ["refusal", "", "refused"],
  // Cut-off JSON, on which the SDK's own parser throws.
  ["max_tokens", '{"inOneSentence":"The Cou', "cutOff"],
  ["schema_enforcement_failed", '{"inOne', "schemaFailed"],
  ["model_context_window_exceeded", "", "tooLarge"],
  // A whole answer counts only if the model ended its turn.
  ["refusal", JSON.stringify(explanation), "refused"],
  ["pause_turn", JSON.stringify(explanation), "invalid"],
  ["end_turn", "", "invalid"],
  ["end_turn", "not JSON", "invalid"],
  [
    "end_turn",
    JSON.stringify({ ...explanation, inOneSentence: "a".repeat(241) }),
    "invalid",
  ],
])(
  "discards an answer that stopped with %s and the text %j",
  async (stop, text, reason) => {
    expect(await explain(() => answer(text, stop))).toMatchObject({
      result: { kind: "discarded", reason, usage: { outputTokens: 50 } },
    });
  },
);

test.each([
  [400, "invalid_request_error", "rejected"],
  [401, "authentication_error", "account"],
  [402, "billing_error", "account"],
  [403, "permission_error", "account"],
  [404, "not_found_error", "account"],
  [408, "timeout_error", "temporary"],
  [409, "conflict_error", "temporary"],
  [413, "request_too_large", "tooLarge"],
  [429, "rate_limit_error", "temporary"],
  [500, "api_error", "temporary"],
  [504, "timeout_error", "temporary"],
  [529, "overloaded_error", "temporary"],
])("a %i is %s: %s", async (status, type, failure) => {
  const sent = await explain(() => apiError(status, type));
  const error = "error" in sent ? sent.error : null;
  expect(classifyCallError(error)).toBe(failure);
  expect(describeCallError(error)).toBe(`${status} ${type}: words of the API`);
});

test("no answer is temporary, and any other error is named without its message", async () => {
  const sent = await explain(() => {
    throw new TypeError("network");
  });
  expect(classifyCallError("error" in sent ? sent.error : null)).toBe(
    "temporary",
  );
  expect(classifyCallError(new TypeError("bug"))).toBe("unexpected");
  expect(describeCallError(new TypeError("bug"))).toBe("TypeError");
});

test("sends a request once, so that the count of requests is the count of what is billed", async () => {
  let sent = 0;
  const client = createExplainerClient("test-key", {
    fetch: async () => {
      sent += 1;
      return apiError(529, "overloaded_error");
    },
  });
  await expect(explainOpinion(client, pdf, facts)).rejects.toThrow();
  expect(sent).toBe(1);
});

test("prints nothing, even if the environment asks the SDK for its debug log", async () => {
  vi.stubEnv("ANTHROPIC_LOG", "debug");
  const printed = (["log", "info", "debug", "warn", "error"] as const).map(
    (level) => vi.spyOn(console, level).mockImplementation(() => {}),
  );
  await explain(() => answer());
  await explain(() => apiError(500, "api_error"));
  vi.unstubAllEnvs();
  for (const spy of printed) expect(spy).not.toHaveBeenCalled();
});

test("a file is too large by its encoded size or its pages", () => {
  expect(isTooLarge(pdf)).toBe(false);
  expect(isTooLarge(Buffer.from("/Type/Page ".repeat(120)))).toBe(false);
  expect(isTooLarge(Buffer.from("/Type/Page ".repeat(121)))).toBe(true);
  const padded = (size: number) => Buffer.concat([pdf, Buffer.alloc(size)]);
  expect(isTooLarge(padded(23_900_000))).toBe(false);
  expect(isTooLarge(padded(24_000_000))).toBe(true);
  // Without a page that can be counted, the size stands for the number of pages.
  expect(isTooLarge(Buffer.alloc(600_000))).toBe(false);
  expect(isTooLarge(Buffer.alloc(600_001))).toBe(true);
});
