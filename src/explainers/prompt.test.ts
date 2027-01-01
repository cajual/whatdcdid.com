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
  judgmentEntry: null,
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
    hash: "fd81d0a6a9a11117d3edc9cda89b11dab8451c0ba3fac7243c76588cca14f3f4",
  });
});

test("names the facts that are missing", () => {
  expect(describeOpinion(facts)).toContain("The Court's summary: none given");
  expect(
    describeOpinion({ ...facts, courtSummary: "A.", judgmentEntry: "B." }),
  ).toMatch(/The Court's summary: A\.\n.*judgment: B\.$/);
});
