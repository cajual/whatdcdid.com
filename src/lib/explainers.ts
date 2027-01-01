import { z } from "zod";

// The explanations that a model writes from a record. The loader checks what the model
// returned against this schema before it stores it, and a page reads the stored row with it.
// docs/wiki/integration-explainers.md says what these texts may claim.

/**
 * Raise this with every change to the instructions in src/explainers/prompt.ts or to the schema
 * below. The loader then writes every explanation again. A test holds the three together.
 */
export const EXPLAINER_PROMPT_VERSION = 1;

/** The kinds of record that can have an explanation: `explainers.subject_kind`. */
export type ExplainerKind = "court-opinion";

/** The key of an opinion in `explainers.subject_key`. */
export function opinionKey(opinion: { term: number; rNumber: number }): string {
  return `${opinion.term}-${opinion.rNumber}`;
}

const controlCharacter = /\p{Cc}/u;
// No explanation needs an address, so one that has an address did not come from the opinion's
// substance and could send a reader to another site.
const address = /https?:|www\./i;

const text = (maxLength: number) =>
  z
    .string()
    .max(maxLength)
    .refine(
      (value) =>
        value.trim() !== "" &&
        // Postgres stores neither half a surrogate pair nor a NUL, which is a control character.
        value.isWellFormed() &&
        !controlCharacter.test(value) &&
        !address.test(value),
      { error: "must be one line of text without an address" },
    );

const sentence = text(400);

// The descriptions are sent to the model with the schema. The API enforces the shape only, so
// the lengths and the counts are checked here, after the answer.
export const explainerSchema = z.object({
  inOneSentence: text(240).describe("What the Court decided, in one sentence."),
  whatHappened: z
    .array(sentence)
    .min(2)
    .max(4)
    .describe(
      "Who was in the dispute and what the question was. One short sentence per item.",
    ),
  whatTheCourtDecided: z
    .array(sentence)
    .min(2)
    .max(4)
    .describe("What the Court decided and why. One short sentence per item."),
  whatItMeans: z
    .array(sentence)
    .max(4)
    .describe(
      "Practical effects for ordinary people, one sentence per item. Empty if the opinion states none and none follows directly from its holding.",
    ),
  precedent: text(600)
    .nullable()
    .describe(
      "The rule the opinion sets for later cases, in one or two sentences. Null if it sets none.",
    ),
  overruled: z
    .array(text(200))
    .min(1)
    .max(10)
    .nullable()
    .describe(
      "The names of earlier decisions that the opinion itself says it overrules. Null if there are none.",
    ),
  termsExplained: z
    .array(z.object({ term: text(80), meaning: text(300) }))
    .max(5)
    .describe(
      "Legal words used in the other fields, each with its meaning in plain words.",
    ),
});

export type ExplainerBody = z.infer<typeof explainerSchema>;
