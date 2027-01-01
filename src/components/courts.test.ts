import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import CourtsListing from "./CourtsListing.astro";
import JusticeBench from "./JusticeBench.astro";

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
  arguments: [
    {
      arguedOn: "2026-10-14",
      transcriptUrl:
        "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/a.pdf",
    },
  ],
};
const unsigned = {
  ...opinion,
  rNumber: 2,
  docketNumber: "26A560",
  caseName: "Mullin v. Friends",
  authorCode: "PC",
  courtSummary: null,
  revisedOn: [],
  arguments: [],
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
      missing: [],
      now: new Date("2026-12-15T12:00:00Z"),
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

test("an opinion has its parts in order, and no word about a result it does not have", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "Salazar v. Paramount Global December 9, 2026 What the Court decided A “consumer” &amp; more. Quoted from the Court's website Opinion by Justice Gorsuch Barrett Gorsuch Sotomayor Thomas Roberts Alito Kagan Kavanaugh Jackson Opinion (PDF) (opens in a new tab) Argument of October 14, 2026 (PDF) (opens in a new tab) No. 25-459 Revised December 10, 2026",
  );
  expect(text).not.toMatch(/result|not loaded|unknown/i);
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
    "Ruling on an emergency application Mullin v. Friends December 9, 2026 Unsigned opinion (per curiam)",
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
  expect(html).toContain('href="#month-2026-12"');
  expect(text).toContain("December 2026: 3 opinions, 1 signed and 2 unsigned");
  expect(html).toContain('id="month-2026-12"');
  // A month without an opinion leads nowhere, and one to come is not called zero.
  expect(text).toContain("November 2026: 0 opinions");
  expect(text).toContain("January 2027: still to come");
  expect(html).not.toContain("#month-2026-11");
  expect(text).toMatch(/Who signed the opinions .*Gorsuch 1 .*Thomas 0/);
  expect(text).toContain("3 Arguments with a transcript posted");
  expect(text).toContain(
    "1 with an opinion listed under the docket number 2 with no opinion listed under the docket number",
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
    "October 14, 2026 No. 25-459 Salazar v. Paramount Opinion listed, December 9, 2026 Transcript (PDF)",
  );
  expect(text).toContain(
    "October 14, 2026 No. 25-1 Salazar v. Paramount No opinion listed under this docket number Transcript (PDF)",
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
  const early = await render({
    opinions: [],
    arguments: [],
    counts: null,
    missing: ["opinions"],
  });
  expect(early.text).toContain(
    "The Court had not posted its list of opinions for October Term 2026",
  );
  // The other term can still be opened.
  expect(unknown.html).toContain('href="/courts?term=2025"');
});

test("what the last run left out stands beside the figure it concerns", async () => {
  const { text } = await render({
    counts: { ...counts, decrees: 1, argumentsRejected: 2 },
    unreadOpinions: 1,
  });
  expect(text).toMatch(
    /3 Opinions listed by the Court .*The Court's list also has 1 decree, which is not counted here\. 3 Arguments/,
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

test("the seats mark the author, and no position that is not known", async () => {
  const seatsOf = async (props: Record<string, unknown>) => {
    const html = await container.renderToString(JusticeBench, { props });
    return [
      ...html.matchAll(/<g class="([^"]*)"[\s\S]*?<title[^>]*>([^<]*)/g),
    ].map(([, classes, title]) => `${title} ${classes}`);
  };
  const author = await seatsOf({ authorCode: "NG" });
  expect(author).toHaveLength(9);
  expect(author[1]).toBe("Gorsuch seat unknown author");
  expect(author.filter((seat) => seat.includes("author"))).toHaveLength(1);
  const unsigned = await seatsOf({ authorCode: "PC" });
  expect(unsigned.every((seat) => seat.endsWith(" seat unknown"))).toBe(true);
});

test("each stored position draws a seat of its own", async () => {
  const sides = {
    AB: "majority",
    NG: "concurred-in-judgment",
    SS: "in-part",
    T: "dissented",
    R: "did-not-take-part",
  };
  const html = await container.renderToString(JusticeBench, {
    props: { authorCode: "AB", sides },
  });
  const seats = [
    ...html.matchAll(
      /<g class="seat ([\w-]+)[^>]*>\s*<title[^>]*>([^<]*)([\s\S]*?)<\/g>/g,
    ),
  ].map(([, position, title, drawing]) => ({
    position,
    title,
    filled: drawing?.match(/class="filled" d="([^"]*)"/)?.[1],
  }));
  expect(seats.map(({ position, title }) => [position, title])).toEqual([
    ["majority", "Barrett: in the majority"],
    ["concurred-in-judgment", "Gorsuch: concurred in the judgment"],
    ["in-part", "Sotomayor: agreed in part"],
    ["dissented", "Thomas: dissented"],
    ["did-not-take-part", "Roberts: did not take part"],
    ["unknown", "Alito"],
    ["unknown", "Kagan"],
    ["unknown", "Kavanaugh"],
    ["unknown", "Jackson"],
  ]);
  const shapes = seats.slice(0, 3).map(({ filled }) => filled);
  expect(new Set(shapes).size).toBe(3);
  expect(shapes).not.toContain(undefined);
  // The other two are hollow, and the stylesheet breaks the outline of the last.
  expect(seats.slice(3, 5).map(({ filled }) => filled)).toEqual([
    undefined,
    undefined,
  ]);
});
