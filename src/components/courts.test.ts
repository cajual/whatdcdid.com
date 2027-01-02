import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { expect, test } from "vitest";
import { explanation } from "../../test/explainers";
import BenchKey from "./BenchKey.astro";
import CourtsListing from "./CourtsListing.astro";
import CourtsHead from "./courts/CourtsHead.astro";
import JusticeRow from "./courts/JusticeRow.astro";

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
  judgment: null,
  positions: [],
  explainer: null,
  arguments: [
    {
      arguedOn: "2026-10-14",
      transcriptUrl:
        "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/a.pdf",
    },
  ],
};
const judgment = {
  result: "reversed",
  isRemanded: true,
  prevailingParty: "petitioner",
  majorityCount: 7,
  dissentCount: 1,
  entryText: "Judgment REVERSED and case REMANDED.",
  docketUrl:
    "https://www.supremecourt.gov/docket/docketfiles/html/public/25-459.html",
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

/** The title of the page and everything under it. */
async function render(changes: Record<string, unknown> = {}) {
  const props = {
    term: 2026,
    unheld: null,
    current: 2026,
    opinions: [opinion, unsigned, { ...unsigned, rNumber: 1 }],
    arguments: [argument, waiting, { ...waiting, docketNumber: "25-2" }],
    counts,
    unreadOpinions: 0,
    missing: [],
    readAt: new Date("2026-12-15T11:30:00Z"),
    now: new Date("2026-12-15T12:00:00Z"),
    ...changes,
  };
  const html =
    (await container.renderToString(CourtsHead, { props })) +
    (await container.renderToString(CourtsListing, { props }));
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
    "December 9, 2026 No. 25-459 Salazar v. Paramount Global This site has no reading of the Court's docket entry for this opinion yet, so it shows no result and no votes. Opinion by Justice Gorsuch Summary on the Court's website A “consumer” &amp; more. Opinion (PDF) (opens in a new tab) Argument of October 14, 2026 (PDF) (opens in a new tab) Revised December 10, 2026",
  );
  expect(text).not.toMatch(/affirmed|reversed|winner|ruled for|unknown/i);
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
    "Ruling on an application December 9, 2026 No. 26A560 Mullin v. Friends This site has no reading of the Court's docket entry for this opinion yet, so it shows no result and no votes. Unsigned opinion (per curiam)",
  );
  expect(html).not.toContain("<blockquote");
  expect((await render({ opinions: [opinion] })).text).not.toContain(
    "Ruling on an application",
  );
});

test("the figures are those of the lists they link to, and their parts add up", async () => {
  const { html, text } = await render();
  expect(text).toContain(
    "3 Opinions listed by the Court 1 signed by a justice, 2 unsigned (per curiam)",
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
  expect(html).toContain('id="opinions"');
  expect(html).toContain('id="arguments"');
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

test("a term without an opinion says when its list was last read, if that was long ago", async () => {
  const at = (readAt: string) =>
    render({
      opinions: [],
      counts: { ...counts, opinionsListed: 0 },
      readAt: new Date(readAt),
    });
  expect((await at("2026-10-07T12:00:00Z")).text).toContain(
    "The Court's list had no opinion for October Term 2026 when this site last read it. The Court's list was last read on October 7, 2026, so a later opinion is not here yet.",
  );
  expect((await at("2026-12-15T11:30:00Z")).text).not.toContain(
    "was last read",
  );
});

test("arguments that could not be read are not a list without arguments", async () => {
  const none = await render({
    arguments: [],
    counts: { ...counts, argumentsListed: 0 },
  });
  expect(none.text).toContain("0 Arguments with a transcript posted");
  expect(none.text).toContain(
    "The Court's list had no argument for October Term 2026 when this site last read it.",
  );
  const unread = await render({
    arguments: [],
    counts: { ...counts, argumentsListed: 1, argumentsRejected: 1 },
  });
  expect(unread.text).toContain(
    "This site could not read any argument in the Court's list for October Term 2026.",
  );
  expect(unread.text).not.toMatch(/0 Arguments|list had no argument/);
});

test("what the last run left out stands beside the figure it concerns", async () => {
  const { text } = await render({
    counts: { ...counts, decrees: 1, argumentsRejected: 2 },
    unreadOpinions: 1,
  });
  expect(text).toMatch(
    /3 Opinions listed by the Court 1 signed by a justice, 2 unsigned \(per curiam\) The Court's list also has 1 decree, which is not counted here\./,
  );
  expect(text).toMatch(
    /with no opinion listed under the docket number 2 arguments in the Court's list could not be read/,
  );
  expect(text).toContain("an argument may be shown without an opinion");
});

test("without a judgment the page claims no votes, no winner, and nothing about orders it does not have", async () => {
  const { text } = await render();
  expect(text).not.toMatch(
    /unanimous|split|dissent|majority|\bwon\b|\blost\b|conservative|liberal|cases decided/i,
  );
  expect(text).toContain("These lists leave out the Court's orders");
});

test("a month that began after the last read has no number", async () => {
  const stale = {
    opinions: [{ ...opinion, decidedOn: "2026-10-14" }],
    readAt: new Date("2026-11-03T12:00:00Z"),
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
      readAt: new Date(readAt),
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
        readAt: new Date(readAt),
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

test("without a position the page has no seats and no key", async () => {
  const { html, text } = await render({ opinions: [opinion] });
  expect(text).not.toContain("where each justice stood");
  expect(html).not.toContain('aria-label="Key to the seats"');
  expect(text).not.toMatch(/In the majority|Dissented/);
});

const positions = [
  { justiceCode: "NG", position: "majority" },
  { justiceCode: "R", position: "majority" },
  { justiceCode: "T", position: "concurred-in-judgment" },
  { justiceCode: "KJ", position: "dissented" },
  { justiceCode: "A", position: "did-not-take-part" },
];
const judged = { ...opinion, judgment, positions };

/** The words of the only card on the page. */
async function cardOf(opinion: object) {
  const { html, text } = await render({ opinions: [opinion], arguments: [] });
  const [, card = ""] = text.split(/ December 2026 1 opinion /);
  return {
    html,
    card: card.split(/ Argued cases | Who signed the opinions /)[0] ?? "",
    text,
  };
}

test("a card has the result, who won, the votes, and where each justice stood", async () => {
  const { html, card } = await cardOf(judged);
  expect(card).toContain(
    "Reversed December 9, 2026 No. 25-459 Salazar v. Paramount Global Who won at the Supreme Court Salazar The Court ruled for the petitioner, the side that asked it to review the case. Reversed, and sent back to the court below. The Court overturned the judgment of the court below. 7 to 1 7 justices voted for the judgment and 1 against it. Opinion by Justice Gorsuch In the majority",
  );
  expect(card).toMatch(
    /In the majority Roberts Gorsuch wrote the opinion Concurred in the judgment Thomas Dissented Jackson Did not take part Alito Summary on/,
  );
  expect(html).toContain(`href="${judgment.docketUrl}"`);
  expect(card).not.toMatch(/could not|another case/);
});

test("a card without a count says nothing of one but why", async () => {
  const { card } = await cardOf({
    ...judged,
    judgment: { ...judgment, majorityCount: null, dissentCount: null },
    positions: [...positions, { justiceCode: "SS", position: "in-part" }],
  });
  expect(card).not.toMatch(/\d to \d|voted for/);
  expect(card).toContain(
    "This site gives no count, because at least one justice agreed with only part of the Court's opinion or of the outcome.",
  );
  expect(card).toContain("Agreed in part Sotomayor");
});

test("a card says what it does not know", async () => {
  const unplaced = await cardOf({
    ...judged,
    positions: [],
    judgment: { ...judgment, majorityCount: null, dissentCount: null },
  });
  expect(unplaced.card).toContain(
    "This site could not read from the docket where every justice stood.",
  );
  expect(unplaced.card).toContain("Opinion by Justice Gorsuch");
  const application = await cardOf({
    ...unsigned,
    decidedOn: "2026-12-09",
    judgment: {
      ...judgment,
      result: null,
      isRemanded: null,
      prevailingParty: null,
      majorityCount: null,
      dissentCount: null,
    },
  });
  expect(application.card).toContain("An application asks for an order");
  expect(application.card).not.toMatch(/winner|\bwon\b|ruled for/i);
  const vacated = await cardOf({
    ...judged,
    judgment: {
      ...judgment,
      result: "vacated",
      prevailingParty: null,
      entryText: "Judgment VACATED. VIDED.",
    },
  });
  expect(vacated.card).toContain("This site names no winner");
  expect(vacated.card).not.toMatch(/\bwon\b/i);
  expect(vacated.card).toContain("This is from the docket of No. 25-459.");
});

test("the sentence above the cards and the key follow what the cards show", async () => {
  const { text } = await cardOf(judged);
  expect(text).toContain(
    "Each opinion shows where each justice stood if this site could read that from the Court's docket",
  );
  expect(text).toContain("Dissented : Disagreed with the outcome.");
  expect(text).not.toContain("Agreed in part : Agreed");
});

test("the term's results and votes each say of how many they are", async () => {
  const { html, text } = await render({
    opinions: [
      judged,
      {
        ...judged,
        rNumber: 2,
        judgment: {
          ...judgment,
          result: "vacated",
          majorityCount: null,
          dissentCount: null,
        },
      },
      {
        ...unsigned,
        rNumber: 1,
        judgment: {
          ...judgment,
          result: null,
          majorityCount: null,
          dissentCount: null,
        },
      },
      { ...unsigned, rNumber: 4, docketNumber: "25-7" },
    ],
  });
  expect(text).toContain(
    "These are the 2 opinions whose result this site has read, of 4 on this site.",
  );
  expect(text).toMatch(
    /Affirmed 0 The Court left .* Reversed 1 The Court .* Vacated 1 The Court/,
  );
  expect(text).toContain("1 opinion on an application has no such result.");
  expect(text).toContain("The result of 1 more is not known to this site.");
  expect(text).toContain(
    "This is the 1 opinion with a count of the votes, of 4 on this site.",
  );
  expect(text).toContain("The other opinions can differ");
  expect(html).toContain(
    'aria-label="Opinions by how the justices split: 1 at 7 to 1."',
  );
  expect(text).toContain(
    "which has to act on it in line with the Supreme Court's decision. That can mean ending the case. Opinions here that sent a case back: 2.",
  );
  // Nothing is left out if the only opinion has a count.
  expect((await render({ opinions: [judged] })).text).not.toContain(
    "The other opinions",
  );
  // Without any, there is no chart of zeros.
  expect((await render()).text).not.toMatch(/whose result|count of the votes/);
});

test("each position draws a seat of its own, whatever the colours, and the author has a pointer", async () => {
  const html = await container.renderToString(JusticeRow, {
    props: {
      authorCode: "R",
      positions: [
        { justiceCode: "KJ", position: "did-not-take-part" },
        { justiceCode: "T", position: "dissented" },
        { justiceCode: "SS", position: "in-part" },
        { justiceCode: "NG", position: "concurred-in-judgment" },
        { justiceCode: "AB", position: "majority" },
        { justiceCode: "R", position: "majority" },
      ],
    },
  });
  // The shapes are in the markup and not in the stylesheet.
  const seats = [
    ...html.matchAll(
      /<dd[^>]*>\s*<svg[^>]*>([\s\S]*?)<\/svg>\s*<span[^>]*>(\w+)/g,
    ),
  ].map(([, drawing, name]) => ({ drawing, name }));
  expect(seats.map(({ name }) => name)).toEqual([
    "Roberts",
    "Barrett",
    "Gorsuch",
    "Sotomayor",
    "Thomas",
    "Jackson",
  ]);
  expect(new Set(seats.map(({ drawing }) => drawing)).size).toBe(6);
  expect(html.match(/wrote the opinion/g)).toHaveLength(1);
});

test("the key has the positions it is given", async () => {
  const html = await container.renderToString(BenchKey, {
    props: { positions: ["majority", "dissented"] },
  });
  expect(
    [...html.matchAll(/<b[^>]*>([^<]+)<\/b>/g)].map(([, words]) => words),
  ).toEqual(["In the majority", "Dissented"]);
});

test("an explainer stands on the card of its opinion with its label, and nothing on a card without one", async () => {
  const label =
    "Plain-language summary written by an AI model from the Court's opinion. It can be wrong: the opinion is the record.";
  const explainer = {
    body: explanation,
    model: "claude-opus-5-6",
    generatedAt: new Date("2026-12-31T12:00:00Z"),
  };
  const { html, text } = await render({
    opinions: [{ ...opinion, explainer }, unsigned],
  });
  expect(text.split(label)).toHaveLength(2);
  expect(text.indexOf(label)).toBeLessThan(
    text.indexOf(explanation.inOneSentence),
  );
  // On the first card, and before the second.
  expect(text.indexOf(label)).toBeLessThan(text.indexOf("Mullin v. Friends"));
  expect(html).not.toMatch(/<h[1-3][^>]*>What this means/);
  expect((await render()).text).not.toMatch(/AI model|What this means/);
});

/** A term with enough opinions for a share. */
const term = Array.from({ length: 12 }, (_, index) => ({
  ...judged,
  rNumber: index + 1,
  decidedOn: "2026-12-09",
  positions: [
    { justiceCode: "R", position: "majority" },
    { justiceCode: "NG", position: "majority" },
    { justiceCode: "KJ", position: index < 6 ? "dissented" : "majority" },
  ],
}));

test("the callouts count the term, and a short one has none of them", async () => {
  const { text } = await render({ opinions: term });
  expect(text).toContain("Reversed: 12 of the 12 results this site has read");
  expect(text).toContain(
    "Did you know 7 to 1 was the most common split, in 12 of the 12 opinions with a count of the votes on this site.",
  );
  expect(text).toContain(
    "Did you know 12 of the 12 opinions this site has so far from October Term 2026 came in December 2026.",
  );
  expect(text).toContain(
    "Justice Jackson was the furthest from the median: in the majority in 6 of 12 opinions.",
  );
  expect(text).toContain("The record does not say why.");
  expect(text).toContain(
    "These are the 12 opinions for which this site has read where every justice stood, of 12 on this site.",
  );
  const short = await render({ opinions: term.slice(0, 9) });
  expect(short.text).not.toMatch(
    /Did you know|Far from the norm|Important to know/,
  );
});

/** The term before the current one, with twelve opinions of May 2026. */
const earlier = (changes: Record<string, unknown> = {}) =>
  render({
    term: 2025,
    opinions: term.map((each) => ({ ...each, decidedOn: "2026-05-20" })),
    counts: { ...counts, opinionsListed: 12 },
    readAt: new Date("2026-12-15T11:30:00Z"),
    ...changes,
  });
const readInJune = { readAt: new Date("2026-06-10T12:00:00Z") };
const oneRejected = {
  counts: { ...counts, opinionsListed: 13, opinionsRejected: 1 },
};

test("the count of the busiest month is final only for a term that was read whole and after its end", async () => {
  const whole =
    "Did you know 12 of the 12 opinions in October Term 2025 came in May 2026.";
  const partial =
    "Did you know 12 of the 12 opinions this site has so far from October Term 2025 came in May 2026.";
  expect((await earlier()).text).toContain(whole);
  for (const changes of [readInJune, oneRejected, { counts: null }]) {
    const { text } = await earlier(changes);
    expect(text).toContain(partial);
    expect(text).not.toContain(whole);
  }
  // The term ended on October 4, and a read on that day can miss an opinion of it.
  const now = new Date("2026-10-05T12:00:00Z");
  const onTheLastDay = new Date("2026-10-04T20:00:00Z");
  expect((await earlier({ now, readAt: onTheLastDay })).text).toContain(
    partial,
  );
});

test("the figure in the title and the heading of a month say how far an old read goes", async () => {
  const old = await earlier(readInJune);
  expect(old.text).toMatch(
    /12 Opinions listed by the Court 12 signed by a justice, 0 unsigned \(per curiam\) The Court's list was last read on June 10, 2026, so a later opinion is not here yet\./,
  );
  expect(old.text).toMatch(/May 2026 12 opinions(?! to)/);
  const cut = await earlier({ readAt: new Date("2026-05-20T22:00:00Z") });
  expect(cut.text).toContain("May 2026 12 opinions to May 20");
  const { text } = await earlier();
  expect(text).not.toMatch(/last read|opinions to/);
});

test("no part counts from what the Court listed when the site has less of it", async () => {
  for (const changes of [readInJune, oneRejected]) {
    const { text } = await earlier(changes);
    expect(text).not.toMatch(/of 12 listed/);
    expect(text).toContain("with a count of the votes, of 12 on this site.");
    expect(text).toContain("this site has read, of 12 on this site.");
    expect(text).toContain("every justice stood, of 12 on this site.");
    expect(text).toContain("These are the 12 signed opinions on this site.");
  }
  const { text } = await render();
  expect(text).toContain("This is the 1 signed opinion on this site.");
});

test("the arguments say how old the last read is while it can leave something out", async () => {
  const both =
    "The Court's lists were last read on June 10, 2026, so a later transcript or opinion is not here yet.";
  expect((await earlier(readInJune)).text).toContain(both);
  const none = await earlier({
    ...readInJune,
    arguments: [],
    counts: { ...counts, argumentsListed: 0 },
  });
  expect(none.text).toContain(both);
  // After the end of the term only an opinion can come, for a case that has none.
  const afterTheEnd = { readAt: new Date("2026-11-10T12:00:00Z") };
  expect((await earlier(afterTheEnd)).text).toContain(
    "The Court's lists were last read on November 10, 2026, so a later opinion is not here yet.",
  );
  const decided = await earlier({ ...afterTheEnd, arguments: [argument] });
  expect(decided.text).not.toContain("last read");
  expect((await earlier()).text).not.toContain("last read");
});

test("the median's words hold for an even number, and a justice left out is mentioned", async () => {
  const words =
    "The median is the middle justice when all of them are put in order, or halfway between the two in the middle.";
  const leftOut =
    "A justice who took part in fewer than 10 of these opinions is not shown.";
  const all = await render({ opinions: term });
  expect(all.text).toContain(words);
  expect(all.text).not.toContain(leftOut);
  const without = await render({
    opinions: term.map((each) => ({
      ...each,
      positions: [
        ...each.positions,
        { justiceCode: "T", position: "did-not-take-part" },
      ],
    })),
  });
  expect(without.text).toContain(leftOut);
});

test("nobody is called far from the norm when two are equally far", async () => {
  const { text } = await render({
    opinions: term.map((each) => ({
      ...each,
      positions: [
        { justiceCode: "R", position: "majority" },
        { justiceCode: "KJ", position: "dissented" },
      ],
    })),
  });
  expect(text).toContain("Median of the justices");
  expect(text).not.toMatch(/Far from the norm|furthest from the median:|why\./);
});

test("the line comes out of the ground as often as it goes in, whatever the site has", async () => {
  const states = {
    nothing: { opinions: [], arguments: [], counts: null },
    "no opinion": { opinions: [] },
    "no argument": { arguments: [] },
    "no votes": {},
    "a few": { opinions: [judged, unsigned] },
    "a result without votes": {
      opinions: [
        {
          ...judged,
          judgment: { ...judgment, majorityCount: null, dissentCount: null },
        },
      ],
    },
    "votes without a result": {
      opinions: [{ ...judged, judgment: { ...judgment, result: null } }],
    },
    "a term": { opinions: term },
  };
  for (const [name, changes] of Object.entries(states)) {
    const { html } = await render(changes);
    const into = html.match(/class="port into"/g)?.length ?? 0;
    const out = html.match(/class="port out"/g)?.length ?? 0;
    // One more comes out: the line starts under the title.
    expect(out, name).toBe(into + 1);
    expect(html.match(/class="metro-lane[^"]*back/g)?.length ?? 0, name).toBe(
      (html.match(/class="metro-lane/g)?.length ?? 0) / 2,
    );
  }
});

test("a list without arguments has no sentence on what its arguments may lack", async () => {
  const { text } = await render({
    arguments: [],
    counts: { ...counts, argumentsListed: 1, argumentsRejected: 1 },
    unreadOpinions: 1,
  });
  expect(text).toContain("This site could not read any argument");
  expect(text).not.toMatch(/an argument may be shown|number of arguments/);
});

test("an explainer is text and never markup, right after its label", async () => {
  const hostile = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  const { html } = await render({
    opinions: [
      {
        ...opinion,
        explainer: {
          body: {
            inOneSentence: hostile,
            whatHappened: [hostile, hostile],
            whatTheCourtDecided: [hostile, hostile],
            whatItMeans: [hostile],
            precedent: hostile,
            overruled: [hostile],
            termsExplained: [{ term: hostile, meaning: hostile }],
          },
          model: hostile,
          generatedAt: new Date("2026-12-31T12:00:00Z"),
        },
      },
    ],
  });
  expect(html).not.toMatch(/<img src=x|<script>alert/);
  expect(html.match(/&lt;script&gt;/g)).toHaveLength(11);
  // Nothing stands between the label and the first sentence.
  expect(html).toMatch(
    /<div class="label"[^>]*>(?:(?!<\/div>)[\s\S])*opinion is the record\.(?:(?!<\/div>)[\s\S])*<\/div>\s*<p class="lead"/,
  );
});

test("the key says why a month has no number, and only if one has none", async () => {
  const keyOf = async (changes: Record<string, unknown>) =>
    (await render(changes)).html
      .match(/aria-label="Key to the bars"[\s\S]*?<\/ul>/)?.[0]
      .match(/Not read yet, or still to come|Not read yet|Still to come/)?.[0];
  const ofOctober = { opinions: [{ ...opinion, decidedOn: "2026-10-14" }] };
  const readInNovember = new Date("2026-11-03T12:00:00Z");
  const now = new Date("2027-10-10T12:00:00Z");
  expect(await keyOf({})).toBe("Still to come");
  expect(await keyOf({ ...ofOctober, readAt: readInNovember })).toBe(
    "Not read yet, or still to come",
  );
  expect(await keyOf({ ...ofOctober, now, readAt: readInNovember })).toBe(
    "Not read yet",
  );
  expect(
    await keyOf({
      ...ofOctober,
      now,
      readAt: new Date("2027-10-09T12:00:00Z"),
    }),
  ).toBeUndefined();
});

test("the chart of months says that an opinion could not be read", async () => {
  const sentence =
    "1 opinion in the Court's list could not be read, so the number of opinions may be up to 1 too low.";
  const { text } = await render({
    counts: { ...counts, opinionsListed: 4, opinionsRejected: 1 },
  });
  // Beside the large number, and beside the bars.
  expect(text.split(sentence)).toHaveLength(3);
});
