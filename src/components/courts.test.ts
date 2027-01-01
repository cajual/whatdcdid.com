import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import BenchKey from "./BenchKey.astro";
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
      updated: new Date("2026-12-15T11:30:00Z"),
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
    "Salazar v. Paramount Global December 9, 2026 Summary on the Court's website A “consumer” &amp; more. Opinion by Justice Gorsuch Barrett: position not shown Gorsuch: wrote the opinion Sotomayor: position not shown Thomas: position not shown Roberts: position not shown Alito: position not shown Kagan: position not shown Kavanaugh: position not shown Jackson: position not shown Opinion (PDF) (opens in a new tab) Argument of October 14, 2026 (PDF) (opens in a new tab) No. 25-459 Revised December 10, 2026",
  );
  expect(text).not.toMatch(/result|not loaded|unknown/i);
  expect(html).toMatch(
    /<blockquote[^>]*>A “consumer” &amp; more\.<\/blockquote>/,
  );
  expect(html).toContain(`href="${opinion.pdfUrl}"`);
  expect(html).toContain('id="opinion-2026-3"');
  expect(html).not.toMatch(/\sstyle=/);
});

test("a ruling on an application is labelled, and no summary is made up", async () => {
  const { html, text } = await render({ opinions: [unsigned] });
  expect(text).toContain(
    "Ruling on an application Mullin v. Friends December 9, 2026 Unsigned opinion (per curiam)",
  );
  expect(html).not.toContain("<blockquote");
  expect((await render({ opinions: [opinion] })).text).not.toContain(
    "Ruling on an application",
  );
});

test("the figures are those of the lists they link to, and their parts add up", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "3 Opinions listed by the Court 1 signed by a justice 2 unsigned (per curiam)",
  );
  expect(html).toContain('href="/courts?term=2026#opinions-2026-2026-12"');
  expect(text).toContain("December 2026: 3 opinions, 1 signed and 2 unsigned");
  expect(html).toContain('id="opinions-2026-2026-12"');
  // A month without an opinion leads nowhere, and one to come is not called zero.
  expect(text).toContain("November 2026: 0 opinions");
  expect(text).toContain("January 2027: still to come");
  expect(html).not.toContain("#opinions-2026-2026-11");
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
  expect(html).toContain('href="/courts?term=2026#opinion-2026-3"');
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
  expect(older.html).toContain('href="/courts?term=2025#opinion-2025-70"');
  expect(older.html).toContain('href="/courts?term=2026#opinion-2026-1"');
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
  // The list had one, and the site could not read it.
  const unread = await render({
    ...empty,
    counts: { ...counts, opinionsListed: 1, opinionsRejected: 1 },
  });
  expect(unread.text).toContain(
    "This site could not read any opinion in the Court's list for October Term 2026.",
  );
  expect(unread.text).not.toMatch(/list had no opinion|0 Opinions/);
  // The last run did not read the term.
  const unsaid = await render({ ...empty, counts: null });
  expect(unsaid.text).toContain(
    "This site has no opinion for October Term 2026 yet.",
  );
  expect(unsaid.text).not.toMatch(/list had no opinion|0 Opinions/);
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

test("arguments that could not be read are not a list without arguments", async () => {
  const none = await render({
    arguments: [],
    counts: { ...counts, argumentsListed: 0 },
  });
  expect(none.text).toContain("0 Arguments with a transcript posted");
  expect(none.text).toContain(
    "Argued cases The Court's list had no argument for October Term 2026 when this site last read it.",
  );
  const unread = await render({
    arguments: [],
    counts: { ...counts, argumentsListed: 1, argumentsRejected: 1 },
  });
  expect(unread.text).toContain(
    "Argued cases This site could not read any argument in the Court's list for October Term 2026.",
  );
  expect(unread.text).not.toMatch(/0 Arguments|list had no argument/);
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

test("a month that began after the last read has no number", async () => {
  const stale = {
    opinions: [{ ...opinion, decidedOn: "2026-10-14" }],
    updated: new Date("2026-11-03T12:00:00Z"),
  };
  const { text } = await render(stale);
  expect(text).toContain("November 2026: 0 opinions to November 3");
  expect(text).toContain("December 2026: not read yet");
  expect(text).toContain("January 2027: still to come");
  expect(text).toContain(
    "The Court's list was last read on November 3, 2026, so the months after that have no number yet.",
  );
  // The last run did not read this term.
  const unsaid = await render({ ...stale, counts: null });
  expect(unsaid.text).toContain("November 2026: not read yet");
  expect(unsaid.text).not.toContain("0 opinions");
  expect((await render()).text).not.toMatch(/not read yet|was last read/);
});

test("the month of an old last read has its number only to that day", async () => {
  const at = (readAt: string, decidedOn = "2026-10-14") =>
    render({
      opinions: [{ ...opinion, decidedOn }],
      updated: new Date(readAt),
      now: new Date("2026-12-20T12:00:00Z"),
    });
  const old = await at("2026-12-01T12:00:00Z");
  expect(old.text).toContain("December 2026: 0 opinions to December 1");
  expect(old.html).toMatch(/aria-hidden="true"[^>]*>to Dec 1</);
  expect(old.text).toContain(
    "The Court's list was last read on December 1, 2026, so a later opinion is not here yet.",
  );
  // A month before that was read to its end.
  expect(old.text).toMatch(/November 2026: 0 opinions(?! to)/);
  expect((await at("2026-12-10T12:00:00Z", "2026-12-09")).text).toContain(
    "December 2026: 1 opinion to December 10, 1 signed and 0 unsigned",
  );
  // A day old is fresh, and any more is not.
  const fresh = await at("2026-12-19T12:00:00Z");
  expect(fresh.text).toMatch(/December 2026: 0 opinions(?! to)/);
  expect(fresh.text).not.toContain("was last read");
  expect((await at("2026-12-19T11:59:59Z")).text).toContain(
    "December 2026: 0 opinions to December 19",
  );
});

test("a term that was read after its end is complete", async () => {
  const at = async (readAt: string) =>
    (
      await render({
        term: 2025,
        opinions: [{ ...opinion, decidedOn: "2026-06-30" }],
        updated: new Date(readAt),
        now: new Date("2026-12-20T12:00:00Z"),
      })
    ).text;
  expect(await at("2026-12-01T12:00:00Z")).not.toContain("was last read");
  // The term ended on October 4.
  expect(await at("2026-10-05T12:00:00Z")).not.toContain("was last read");
  expect(await at("2026-10-04T12:00:00Z")).toContain(
    "The Court's list was last read on October 4, 2026, so a later opinion is not here yet.",
  );
});

test("the drawing says that it shows no votes, and an unsigned opinion has none", async () => {
  const note =
    "The drawing marks who wrote the opinion. It does not show how the justices voted. Wrote the opinion Position not shown";
  const signed = await render({ opinions: [opinion] });
  expect(signed.text).toContain(note);
  expect(signed.html).toContain('aria-label="The nine seats');
  const none = await render({ opinions: [unsigned] });
  expect(none.text).not.toContain("The drawing");
  expect(none.html).not.toContain("The nine seats");
});

const sides = {
  AB: "majority",
  NG: "concurred-in-judgment",
  SS: "in-part",
  T: "dissented",
  R: "did-not-take-part",
};

/** Each seat's words, and what is drawn for it. */
async function seatsOf(props: Record<string, unknown>) {
  const html = await container.renderToString(JusticeBench, {
    props: { term: 2026, ...props },
  });
  return [
    ...html.matchAll(
      /<g transform[^>]*>\s*<title[^>]*>([^<]*)<\/title>([\s\S]*?<\/g>)/g,
    ),
  ].map(([, title, drawing]) => ({ title, drawing }));
}

test("the seats mark the author, and no position that is not known", async () => {
  const author = await seatsOf({ authorCode: "NG" });
  expect(author.map(({ title }) => title)).toEqual(
    [
      "Barrett",
      "Gorsuch",
      "Sotomayor",
      "Thomas",
      "Roberts",
      "Alito",
      "Kagan",
      "Kavanaugh",
      "Jackson",
    ].map((name) =>
      name === "Gorsuch"
        ? "Gorsuch: wrote the opinion"
        : `${name}: position not shown`,
    ),
  );
});

test("each position, and none, draws a seat of its own, whatever the colours", async () => {
  const seats = await seatsOf({ authorCode: "PC", sides });
  expect(seats.slice(0, 6).map(({ title }) => title)).toEqual([
    "Barrett: in the majority",
    "Gorsuch: concurred in the judgment",
    "Sotomayor: agreed in part",
    "Thomas: dissented",
    "Roberts: did not take part",
    "Alito: position not shown",
  ]);
  // The shapes are in the markup and not in the stylesheet.
  const drawings = seats.slice(0, 6).map(({ drawing }) => drawing);
  expect(new Set(drawings).size).toBe(6);
  expect(new Set(seats.slice(5).map(({ drawing }) => drawing)).size).toBe(1);
});

test("the key has only the marks in use", async () => {
  const keyOf = async (drawings: object[]) =>
    [
      ...(
        await container.renderToString(BenchKey, { props: { drawings } })
      ).matchAll(/<\/svg>([^<]+)<\/li>/g),
    ].map(([, words]) => words);
  expect(await keyOf([{ term: 2026, authorCode: "NG" }])).toEqual([
    "Wrote the opinion",
    "Position not shown",
  ]);
  expect(
    await keyOf([
      { term: 2026, authorCode: "PC", sides: { T: "dissented" } },
      { term: 2026, authorCode: "AB", sides },
    ]),
  ).toEqual([
    "Wrote the opinion",
    "In the majority",
    "Concurred in the judgment",
    "Agreed in part",
    "Dissented",
    "Did not take part",
    "Position not shown",
  ]);
});
