import { createHash } from "node:crypto";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { expect, test } from "vitest";
import { EXPLAINER_PROMPT_VERSION, explainerSchema } from "../lib/explainers";
import { describeOpinion, systemPrompt } from "./prompt";

const facts = {
  caseName: "Doe v. Roe",
  docketNumber: "25-1",
  decidedOn: "2026-12-09",
  courtSummary: null,
};

// If this fails, the instructions or the schema have changed. Raise EXPLAINER_PROMPT_VERSION
// and put the new version and hash here, so that stored explanations are written again.
test("the version of the prompt belongs to these instructions and this schema", () => {
  const instructions = [
    systemPrompt,
    describeOpinion(facts),
    JSON.stringify(zodOutputFormat(explainerSchema).schema),
  ];
  const hash = createHash("sha256")
    .update(JSON.stringify(instructions))
    .digest("hex");
  expect({ version: EXPLAINER_PROMPT_VERSION, hash }).toEqual({
    version: 1,
    hash: "ae25c262ef1ec6d45ea01ec1efacee18c745fe8ccc2cf786b49be811ca1217fd",
  });
});

test("says when the Court gives no summary", () => {
  expect(describeOpinion(facts)).toContain("The Court's summary: none given");
  expect(describeOpinion({ ...facts, courtSummary: "A." })).toMatch(
    /The Court's summary: A\.$/,
  );
});
