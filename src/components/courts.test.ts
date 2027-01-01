import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import CourtsListing from "./CourtsListing.astro";

const container = await AstroContainer.create();

const counts = {
  opinionsListed: 3,
  opinionsRejected: 0,
  decrees: 0,
  summariesMalformed: 0,
  citationsMalformed: 0,
  revisionsMalformed: 0,
  argumentsListed: 3,
  argumentsRejected: 0,
};

const opinion = {
  rNumber: 3,
  decidedOn: "2026-12-09",
  docketNumber: "25-459",
  caseName: "Salazar v. Paramount Global",
  authorCode: "NG",
  courtSummary: "A “consumer” & more.",
  pdfUrl: "https://www.supremecourt.gov/opinions/26pdf/a.pdf",
  revisedOn: ["2026-12-10"],
};
const unsigned = {
  ...opinion,
  rNumber: 2,
  docketNumber: "26A560",
  caseName: "Mullin v. Friends",
  authorCode: "PC",
  courtSummary: null,
  revisedOn: [],
};
const argument = {
  docketNumber: "25-459",
  arguedOn: "2026-10-14",
  caseName: "Salazar v. Paramount",
  transcriptUrl:
    "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/a.pdf",
  opinions: [{ term: 2026, rNumber: 3, decidedOn: "2026-12-09" }],
};
const waiting = { ...argument, docketNumber: "25-1", opinions: [] };

async function render(changes: Record<string, unknown> = {}) {
  const html = await container.renderToString(CourtsListing, {
    props: {
      term: 2026,
      current: 2026,
      opinions: [opinion, unsigned, { ...unsigned, rNumber: 1 }],
      arguments: [argument, waiting, { ...waiting, docketNumber: "25-2" }],
      counts,
      unreadOpinions: 0,
      ...changes,
    },
  });
  const text = html
    .replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return { html, text };
}

test("an opinion has its day, number, name, author, summary, link, and revisions", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "December 9, 2026 No. 25-459 Salazar v. Paramount Global Opinion by Justice Gorsuch Summary on the Court's website: A “consumer” &amp; more. Opinion (PDF) Revised December 10, 2026",
  );
  expect(html).toMatch(
    /<blockquote[^>]*>A “consumer” &amp; more\.<\/blockquote>/,
  );
  expect(html).toContain(`href="${opinion.pdfUrl}"`);
  expect(html).toContain('id="opinion-3"');
  expect(html).not.toMatch(/\sstyle=/);
});

test("a ruling on an emergency application is labelled, and no summary is made up", async () => {
  const { html, text } = await render({ opinions: [unsigned] });
  expect(text).toContain(
    "December 9, 2026 No. 26A560 Ruling on an emergency application Mullin v. Friends Unsigned opinion (per curiam) Opinion (PDF)",
  );
  expect(html).not.toContain("<blockquote");
  expect((await render({ opinions: [opinion] })).text).not.toContain(
    "Ruling on an emergency application",
  );
});

test("the figures are those of the lists they link to, and their parts add up", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "3 Opinions listed by the Court 1 signed by a justice 2 unsigned (per curiam)",
  );
  expect(text).toContain(
    "3 Arguments with a transcript posted 1 with an opinion listed under the docket number 2 with no opinion listed under the docket number",
  );
  expect(html).toContain('href="#opinions"');
  expect(html).toContain('href="#arguments"');
});

test("one opinion and one argument are in the singular", async () => {
  const { text } = await render({ opinions: [opinion], arguments: [argument] });
  expect(text).toContain("1 Opinion listed by the Court 1 signed by a justice");
  expect(text).toContain("1 Argument with a transcript posted");
});

test("an argument links to its transcript and its opinion, or says that none is listed", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "October 14, 2026 No. 25-459 Salazar v. Paramount Transcript (PDF) Opinion listed, December 9, 2026",
  );
  expect(text).toContain(
    "October 14, 2026 No. 25-1 Salazar v. Paramount Transcript (PDF) No opinion listed under this docket number",
  );
  expect(html).toContain('href="/courts#opinion-3"');
  const older = await render({
    term: 2025,
    arguments: [
      {
        ...argument,
        opinions: [
          { term: 2025, rNumber: 70, decidedOn: "2026-06-30" },
          { term: 2026, rNumber: 1, decidedOn: "2026-10-14" },
        ],
      },
    ],
  });
  expect(older.html).toContain('href="/courts?term=2025#opinion-70"');
  expect(older.html).toContain('href="/courts#opinion-1"');
});

test("the switch has both terms and marks the one shown", async () => {
  const { html } = await render({ term: 2025 });
  expect(html).toMatch(/href="\/courts"(?![^>]*aria-current)[^>]*>2026</);
  expect(html).toMatch(/href="\/courts\?term=2025"[^>]*aria-current="true"/);
});

test("a term whose list is empty is not one that was never loaded", async () => {
  const empty = { opinions: [], arguments: [argument] };
  const none = await render({
    ...empty,
    counts: { ...counts, opinionsListed: 0 },
  });
  expect(none.text).toContain(
    "The Court's list had no opinion for October Term 2026 when this site last read it.",
  );
  expect(none.text).toContain("0 Opinions listed by the Court");
  const unknown = await render({ opinions: [], arguments: [], counts: null });
  expect(unknown.text).toContain(
    "This site has not loaded the Court's lists for October Term 2026 yet.",
  );
  expect(unknown.text).not.toMatch(/\b0\b|no opinion|had no/i);
  // The other term can still be opened.
  expect(unknown.html).toContain('href="/courts?term=2025"');
});

test("what the last run left out stands beside the figure it concerns", async () => {
  const { text } = await render({
    counts: { ...counts, decrees: 1, argumentsRejected: 2 },
    unreadOpinions: 1,
  });
  expect(text).toMatch(
    /unsigned \(per curiam\) The Court's list also has 1 decree, which is not counted here\./,
  );
  expect(text).toMatch(
    /with no opinion listed under the docket number 2 arguments in the Court's list could not be read/,
  );
  expect(text).toContain("an argument may be shown without an opinion");
});

test("the page claims no votes, no winner, and nothing about orders it does not have", async () => {
  const { text } = await render();
  expect(text).not.toMatch(
    /unanimous|split|dissent|majority|\bwon\b|\blost\b|conservative|liberal|cases decided/i,
  );
  expect(text).toContain("These lists leave out the Court's orders");
});
