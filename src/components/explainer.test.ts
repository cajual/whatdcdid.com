import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import { explanation } from "../../test/explainers";
import type { ExplainerBody } from "../lib/explainers";
import Explainer from "./Explainer.astro";

const container = await AstroContainer.create();
const opinionUrl = "https://www.supremecourt.gov/opinions/26pdf/a.pdf";

async function render(changes: Partial<ExplainerBody> = {}) {
  const html = await container.renderToString(Explainer, {
    props: {
      explainer: {
        body: { ...explanation, ...changes },
        model: "claude-opus-5-6",
        generatedAt: new Date("2026-12-31T12:00:00Z"),
      },
      caseName: "Doe v. Roe",
      opinionUrl,
    },
  });
  const text = html
    .replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    // Astro writes an apostrophe as a reference.
    .replaceAll("&#39;", "'");
  return { html, text };
}

test("says that a model wrote it, and when, before the text, with a link to the opinion", async () => {
  const { html, text } = await render();
  const label =
    "Plain-language summary written by an AI model from the Court's opinion. It can be wrong: the opinion is the record.";
  expect(text).toContain(label);
  expect(text).toContain(
    "Written by claude-opus-5-6 on December 31, 2026 at 12:00 PM UTC.",
  );
  expect(text.indexOf(label)).toBeLessThan(
    text.indexOf(explanation.inOneSentence),
  );
  expect(html).toContain(`href="${opinionUrl}"`);
  expect(html).toContain("in Doe v. Roe (opens in a new tab)");
});

test("shows every part", async () => {
  const { text } = await render({ overruled: ["A v. B", "C v. D"] });
  for (const part of [
    ...explanation.whatHappened,
    ...explanation.whatTheCourtDecided,
    ...explanation.whatItMeans,
    explanation.precedent,
    "overrules: A v. B; C v. D.",
    "A person the law protects.",
  ]) {
    expect(text).toContain(part);
  }
});

test("leaves out the heading of a part that is empty", async () => {
  const { text } = await render({
    whatItMeans: [],
    precedent: null,
    termsExplained: [],
  });
  expect(text).not.toMatch(/What it means for people|The rule for|Legal words/);
});

test("shows markup in the model's text as text", async () => {
  const { html } = await render({ precedent: "<script>alert(1)</script>" });
  expect(html).not.toContain("<script>alert");
  expect(html).toContain("&lt;script&gt;");
});
