import Anthropic from "@anthropic-ai/sdk";
import { afterEach, expect, test, vi } from "vitest";
import {
  answer,
  apiError,
  brokenAnswer,
  explanation,
  fakeExplainerClient,
  timeOut,
  unreachable,
} from "../../test/explainers";
import { loadIngestEnv } from "../env";
import {
  chooseExplainerClient,
  classifyCallError,
  createExplainerClient,
  describeCallError,
  explainOpinion,
  isTooLarge,
  summarizeCallError,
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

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
    stream: true,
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
  [400, "invalid_request_error", "request"],
  [401, "authentication_error", "account"],
  [402, "billing_error", "account"],
  [403, "permission_error", "account"],
  [404, "not_found_error", "account"],
  [408, "timeout_error", "temporary"],
  [409, "conflict_error", "temporary"],
  [413, "request_too_large", "tooLarge"],
  [422, "invalid_request_error", "request"],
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

test.each([
  // The two codes that name the document.
  ["media_processing_failed", "rejected"],
  ["document_text_limit_exceeded", "rejected"],
  ["organization_on_hold", "request"],
])("a 400 with the code %s is %s", async (code, failure) => {
  const sent = await explain(() =>
    apiError(400, "invalid_request_error", "words", code),
  );
  const error = "error" in sent ? sent.error : null;
  expect(classifyCallError(error)).toBe(failure);
  expect(describeCallError(error)).toBe(
    `400 invalid_request_error ${code}: words`,
  );
});

test.each([
  // The documented messages of account faults, and one that only sounds like the document.
  "Your credit balance is too low to access the Anthropic API.",
  "In order to access this model, your organization or workspace must have data retention enabled.",
  "You have reached your specified API usage limits.",
  "messages.0.content.0: a document in the request is not valid",
])("a 400 without a code is never the document's: %s", async (words) => {
  const sent = await explain(() =>
    apiError(400, "invalid_request_error", words),
  );
  expect(classifyCallError("error" in sent ? sent.error : null)).toBe(
    "request",
  );
});

test.each([
  ["overloaded_error", "temporary"],
  ["api_error", "temporary"],
  ["rate_limit_error", "temporary"],
  ["timeout_error", "temporary"],
  ["invalid_request_error", "request"],
  ["billing_error", "account"],
  [undefined, "temporary"],
])("an answer that breaks off with %s is %s", async (type, failure) => {
  const sent = await explain(() => brokenAnswer(type));
  expect(classifyCallError("error" in sent ? sent.error : null)).toBe(failure);
});

test("a limit on time is told apart from a lost connection", async () => {
  const sent = await explain(timeOut);
  expect(classifyCallError("error" in sent ? sent.error : null)).toBe(
    "timedOut",
  );
  // So does the SDK's own limit, once an answer has begun and nothing more arrives.
  const silent = await explain(
    () =>
      new Response(
        new ReadableStream({
          pull: (controller) =>
            controller.error(new Anthropic.APIConnectionTimeoutError()),
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );
  expect(classifyCallError("error" in silent ? silent.error : null)).toBe(
    "timedOut",
  );
  // Without an answer nothing was learned about the opinion.
  const lost = await explain(unreachable);
  const lostError = "error" in lost ? lost.error : null;
  expect(lostError).toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
  expect(classifyCallError(lostError)).toBe("temporary");
  // The limit on the whole request also ends an answer that has begun and still sends pings.
  const limit = new AbortController();
  let pings = 0;
  const { client } = fakeExplainerClient(
    () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            pings += 1;
            if (pings === 3) limit.abort();
            controller.enqueue(
              new TextEncoder().encode(
                'event: ping\ndata: {"type":"ping"}\n\n',
              ),
            );
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );
  const error = await explainOpinion(client, pdf, facts, limit.signal).catch(
    (error: unknown) => error,
  );
  expect(pings).toBeGreaterThanOrEqual(3);
  expect(classifyCallError(error)).toBe("timedOut");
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

test("a file is too large by its pages or its bytes", () => {
  const file = (pages: number, bytes: number) =>
    Buffer.concat([Buffer.from("/Type/Page ".repeat(pages))], bytes);
  expect(isTooLarge(pdf)).toBe(false);
  expect(isTooLarge(file(120, 900_000))).toBe(false);
  expect(isTooLarge(file(121, 900_000))).toBe(true);
  // Whatever the count says.
  expect(isTooLarge(file(60, 1_250_000))).toBe(false);
  expect(isTooLarge(file(60, 1_250_001))).toBe(true);
  // A count too low for the size, because some of the pages are compressed.
  expect(isTooLarge(file(15, 900_000))).toBe(false);
  expect(isTooLarge(file(14, 900_000))).toBe(true);
  // A file this small cannot have 120 pages, so its count does not matter.
  expect(isTooLarge(file(0, 600_000))).toBe(false);
  expect(isTooLarge(file(0, 600_001))).toBe(true);
});

test.each([
  // The stored opinions of 2026-12-31 with the most bytes, pages, and bytes for a page.
  ["R-4", 60, 1_208_669, false],
  ["R-9", 26, 936_957, false],
  ["R-19", 17, 854_953, false],
  ["R-62", 108, 625_546, false],
  ["R-12", 164, 856_735, true],
  ["R-66", 192, 1_549_488, true],
])(
  "%s of 2025, with %i pages and %i bytes: %s",
  (_r, pages, bytes, expected) => {
    const pageObjects = Buffer.from("/Type/Page ".repeat(pages));
    expect(isTooLarge(Buffer.concat([pageObjects], bytes))).toBe(expected);
  },
);

test.each([
  ["on", "sk-ant-x", "client"],
  ["on", "", "no key"],
  ["", "sk-ant-x", "off"],
  ["", "", "off"],
])("EXPLAINERS=%j with the key %j gives: %s", (EXPLAINERS, key, expected) => {
  const choice = chooseExplainerClient(
    loadIngestEnv({
      DATABASE_URL: "postgres://u:p@h/db",
      CONGRESS_API_KEY: "abc",
      EXPLAINERS,
      ANTHROPIC_API_KEY: key,
    }),
  );
  expect(typeof choice === "string" ? choice : "client").toBe(expected);
});

// Every variable that the SDK reads, apart from ANTHROPIC_CUSTOM_HEADERS.
const sdkVariables = {
  ANTHROPIC_BASE_URL: "https://elsewhere.test",
  ANTHROPIC_API_KEY: "other-key",
  ANTHROPIC_AUTH_TOKEN: "other-token",
  ANTHROPIC_WEBHOOK_SIGNING_KEY: "other-webhook",
  ANTHROPIC_LOG: "debug",
  ANTHROPIC_PROFILE: "other",
  ANTHROPIC_CONFIG_DIR: "/nowhere",
  ANTHROPIC_ORGANIZATION_ID: "other-organization",
  ANTHROPIC_WORKSPACE_ID: "other-workspace",
  ANTHROPIC_SERVICE_ACCOUNT_ID: "other-account",
  ANTHROPIC_SCOPE: "other-scope",
  ANTHROPIC_FEDERATION_RULE_ID: "other-rule",
  ANTHROPIC_IDENTITY_TOKEN: "other-identity",
  ANTHROPIC_IDENTITY_TOKEN_FILE: "/nowhere/token",
  ANTHROPIC_OPEN_TELEMETRY: "true",
  ANTHROPIC_OPEN_TELEMETRY_PROPAGATION: "true",
  ANTHROPIC_OPEN_TELEMETRY_TRACES_CONTENT_MODE: "content",
  ANTHROPIC_OPEN_TELEMETRY_TRACES_MAX_CONTENT_BYTES: "1000",
};

test("the environment of another tool changes neither the host nor the headers", async () => {
  const sentNow = async () => {
    const { client, requests } = fakeExplainerClient(() => answer());
    await explainOpinion(client, pdf, facts);
    return requests.map(({ url, headers, body }) => ({
      url,
      headers: Object.fromEntries(headers),
      body,
    }));
  };
  for (const name of [...Object.keys(sdkVariables), "ANTHROPIC_CUSTOM_HEADERS"])
    vi.stubEnv(name, undefined);
  const clean = await sentNow();
  for (const [name, value] of Object.entries(sdkVariables))
    vi.stubEnv(name, value);
  const sent = await sentNow();
  expect(sent).toEqual(clean);
  expect(sent).toHaveLength(1);
  expect(sent[0]?.url).toBe("https://api.anthropic.com/v1/messages");
  // This is how the SDK sends an API key.
  expect(sent[0]?.headers.authorization).toBe("Bearer test-key");
  expect(JSON.stringify(sent)).not.toMatch(/other-|elsewhere/);
});

test("the source stays off while ANTHROPIC_CUSTOM_HEADERS is set, and its value is not named", () => {
  const env = {
    DATABASE_URL: "postgres://u:p@h/db",
    CONGRESS_API_KEY: "abc",
    EXPLAINERS: true,
    ANTHROPIC_API_KEY: "sk-ant-x",
  };
  vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", "X-Other: secret");
  expect(chooseExplainerClient(env)).toBe("ANTHROPIC_CUSTOM_HEADERS is set");
  // The SDK takes this for unset.
  vi.stubEnv("ANTHROPIC_CUSTOM_HEADERS", " ");
  expect(typeof chooseExplainerClient(env)).toBe("object");
});

test("the short form of an error holds no more than names", async () => {
  const sent = await explain(() =>
    apiError(400, "odd\u0000type \ud83d", "words", "a b"),
  );
  expect(summarizeCallError("error" in sent ? sent.error : null)).toBe(
    "400 - -",
  );
});
