import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { describe, expect, test } from "vitest";
import { allOf } from "../../lib/congress-param";
import { topics } from "../../lib/topics";
import type { HomePage } from "../../queries/home";
import type { VoteRow } from "../../queries/votes";
import Home from "./Home.astro";

// What the page says in each state of the data. The database tests have the numbers, and the
// browser tests have the drawings and the layout.

const container = await AstroContainer.create();
const now = new Date("2026-12-15T12:00:00Z");

const gaps: HomePage["gaps"] = {
  rejected: 0,
  malformed: 0,
  unlisted: 0,
  unknownSubtypes: 0,
  withoutPresident: 0,
  otherPresident: 0,
};

const days = Array.from({ length: 30 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 10, 16 + index)).toISOString().slice(0, 10),
  house: 0,
  senate: 0,
}));

/** What the page gets from a database without a record. */
const empty: HomePage = {
  congresses: allOf(119),
  normsCongress: 119,
  window: { from: "2026-11-16", to: "2026-12-15" },
  counted: [119],
  activity: {
    total: 0,
    byCongress: [{ congress: 119, total: 0 }],
    days,
    notLoaded: 0,
    awaitingUpdate: 0,
    hasBills: false,
  },
  counts: [],
  laws: [],
  votes: [],
  held: [],
  norms: [],
  topics: { counts: [], labels: { total: 0, labeled: 0, waiting: 0 } },
  orders: null,
  months: [],
  unnamed: 0,
  gaps,
  nominations: { stateCounts: [], updated: null },
  courts: {
    term: 2026,
    opinions: null,
    counts: null,
    missing: [],
    readAt: null,
    last: { term: 2025, opinions: [], counts: null },
    updated: null,
  },
  money: { debt: null, byYear: [], year: null },
  members: {
    byChamber: { house: [], senate: [] },
    loading: { notLoaded: 0, updatesWithoutTerm: 0 },
  },
  lastUpdated: null,
  sources: [],
  behind: [],
};

async function render(changes: Partial<HomePage> = {}, at = now) {
  return container.renderToString(Home, {
    props: { page: { ...empty, ...changes }, now: at },
  });
}

const textOf = (html: string) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replace(/\s+/g, " ")
    .replace(/ (?=[.,])/g, "");

/** The text of one chapter. */
const chapter = (html: string, name: string) =>
  textOf(
    new RegExp(`<section[^>]*id="${name}"[\\s\\S]*?</section>`).exec(
      html,
    )?.[0] ?? "",
  );

const stage = (name: string, count: number) =>
  ({ stage: name, count, awaitingUpdate: 0 }) as HomePage["counts"][number];

const vote = (fields: Partial<VoteRow> = {}): VoteRow => ({
  congress: 119,
  chamber: "house",
  session: 2,
  number: 7,
  votedOn: "2026-12-10",
  question: "On Passage",
  kind: "passage",
  outcome: "passed",
  resultText: "Passed",
  requirement: "1/2",
  tieBreakerBy: null,
  tieBreakerCast: null,
  bill: { congress: 119, type: "hr", number: 1, title: "A Title" },
  amendment: null,
  subject: null,
  yeas: 300,
  nays: 100,
  present: 0,
  notVoting: 33,
  ...fields,
});

const law = (
  number: number,
  date: string | null,
): HomePage["laws"][number] => ({
  congress: 119,
  type: "hr",
  number,
  title: `Title ${number}`,
  latestActionDate: date,
  displayStage: "law",
  pending: false,
  date,
});

test("without a record every part says so, and no number is shown", async () => {
  const html = await render();
  for (const [name, sentence] of [
    ["record", "this site has no records from it yet"],
    ["headlines", "This part of the site is not built yet."],
    ["congress", "this site has no bills from it yet"],
    ["president", "This site has none of the president's documents"],
    ["courts", "has not loaded the Court's lists for October Term 2025 yet"],
    ["money", "has loaded no figures from the US Treasury yet"],
  ] as const) {
    expect(chapter(html, name), name).toContain(sentence);
  }
  expect(html).not.toMatch(/class="[^"]*\bnum\b/);
  expect(html).not.toMatch(/id="(topics|norm)"/);
  expect(textOf(html)).not.toMatch(/\b0\b|Did you know|Important to know/);
});

test("there is no inline style, which the security policy forbids", async () => {
  expect(await render()).not.toMatch(/\sstyle=/);
});

describe("the newest law", () => {
  test("has a banner and a badge with its day", async () => {
    const html = await render({
      laws: [law(5, "2026-12-10"), law(4, "2026-12-09")],
    });
    expect(textOf(html)).toContain(
      "Newest law H.R. 5 became law on December 10, 2026.",
    );
    expect(chapter(html, "record")).toContain(
      "Important to know Congress December 10, 2026 H.R. 5 became law. Title 5 Read about H.R. 5",
    );
  });

  test("is one of the newest when two became law on one day", async () => {
    const html = await render({
      laws: [law(5, "2026-12-10"), law(4, "2026-12-10")],
    });
    expect(textOf(html)).toContain("One of the newest laws H.R. 5");
  });

  test("is not named without the day it became law", async () => {
    const text = textOf(await render({ laws: [law(5, null)] }));
    expect(text).not.toMatch(/newest law\b|became law\./i);
  });
});

describe("a vote's card", () => {
  const card = async (fields: Partial<VoteRow> = {}) =>
    chapter(await render({ votes: [vote(fields)] }), "record");

  test("has the site's sentence, the result as a word, and both counts", async () => {
    expect(await card()).toContain(
      "Congress December 10, 2026 The House passed H.R. 1 A Title Passed 300 yes 100 no Needed to pass: more than half of those voting",
    );
  });

  test("names the president's line too when it is on a nomination", async () => {
    expect(
      await card({ kind: "nomination", chamber: "senate", bill: null }),
    ).toContain("Congress President December 10, 2026");
  });

  test("of an attendance call or an election has no yes and no", async () => {
    const quorum = await card({ kind: "quorum", outcome: null, present: 400 });
    expect(quorum).toContain("400 present");
    expect(quorum).not.toMatch(/\d yes/);
    expect(await card({ kind: "election", outcome: null })).not.toMatch(
      /\d yes/,
    );
  });
});

describe("the numbers of Congress", () => {
  test("lead to their lists", async () => {
    const html = await render({
      counts: [stage("law", 272), stage("passed-house", 809)],
    });
    expect(chapter(html, "congress")).toContain(
      "272 New laws Became law, including over a veto, in the 119th Congress 809 Halfway there Passed one chamber, waiting on the other",
    );
    expect(html).toContain(
      'href="/bills?congress=119&amp;stage=became-law#list"',
    );
  });

  test("have no zero while bills are loading, because it may be a number that is missing", async () => {
    const text = chapter(
      await render({ counts: [stage("not-loaded", 500)] }),
      "congress",
    );
    expect(text).toContain("New laws No number to show yet.");
    expect(text).toContain("Halfway there No number to show yet.");
    expect(text).toContain("These numbers leave out 500 bills still loading.");
    expect(text).not.toMatch(/\b0\b/);
  });

  test("have a zero once every bill is loaded", async () => {
    const text = chapter(
      await render({ counts: [stage("introduced", 500)] }),
      "congress",
    );
    expect(text).toContain("0 New laws");
  });
});

describe("the 30 days", () => {
  const busy = days.map((day, index) =>
    index === 4 ? { ...day, house: 3, senate: 1 } : day,
  );

  test("are a chart with every day in a table", async () => {
    const html = await render({
      activity: { ...empty.activity, hasBills: true, total: 4, days: busy },
    });
    const text = chapter(html, "congress");
    expect(text).toContain("Last 30 days in Congress, November 16 to");
    expect(html).toContain(
      "The busiest day was November 20, 2026: House bills 3, Senate bills 1.",
    );
    expect(text).toContain("November 20, 2026 3 1");
    expect(text).toContain("Every day in numbers");
  });

  test("have a sentence and no chart when there is nothing to count", async () => {
    const html = await render({
      activity: { ...empty.activity, hasBills: true, notLoaded: 9 },
    });
    const text = chapter(html, "congress");
    expect(text).toContain("no bill to count here on any of these 30 days");
    expect(text).toContain("leaves out 9 bills still loading");
    expect(text).not.toContain("Every day in numbers");
    expect(html).not.toContain("Bar chart");
  });
});

test("the topics stand from the most bills to the fewest, without those that have none", async () => {
  const [first, second, third] = topics;
  if (!first || !second || !third) throw new Error("too few topics");
  const count = (topic: typeof first, bills: number) => ({
    topic,
    count: bills,
    laws: 0,
    awaitingUpdate: 0,
  });
  const text = chapter(
    await render({
      topics: {
        counts: [count(first, 2), count(second, 50), count(third, 0)],
        labels: { total: 52, labeled: 52, waiting: 0 },
      },
    }),
    "topics",
  );
  expect(text).toContain(`${second.label} 50 ${first.label} 2 All 3 topics`);
  expect(text).not.toContain(`${third.label} 0`);
});

test("the member far from the norm is named with the median and without a reason", async () => {
  const member = {
    bioguideId: "A000001",
    isStored: true,
    name: "Member, A.",
    party: "I",
    state: "OK",
    votes: 745,
    yes: 518,
    no: 0,
    present: 0,
    notVoting: 227,
    withParty: null,
  };
  const text = chapter(
    await render({
      norms: [
        {
          chamber: "house",
          measure: "missed",
          member,
          others: 1,
          value: 227,
          median: 15,
        },
      ],
    }),
    "norm",
  );
  expect(text).toContain(
    "Member, A. Independent, Oklahoma House: votes missed Member, A. 227 Median for the House 15 Of 745 votes. 1 other is as far from the median.",
  );
  expect(text).toContain(
    "The median is the middle member when all of them are put in order, or halfway between the two in the middle.",
  );
  expect(text).toContain(
    "The record does not say why a member missed a vote, or why they voted as they did.",
  );
});

describe("the president", () => {
  const months = [
    { month: "2025-01", kind: "executive-order", count: 4 },
    { month: "2025-02", kind: "proclamation", count: 2 },
  ] as const;

  test("has the orders, every document, and each month", async () => {
    const text = chapter(
      await render({
        orders: 4,
        months: [...months],
        nominations: {
          stateCounts: [
            { state: "confirmed", count: 7 },
            { state: "returned", count: 3 },
          ],
          updated: now,
        },
      }),
      "president",
    );
    expect(text).toContain("4 Executive orders Signed since");
    expect(text).toContain("6 Documents");
    expect(text).toContain("January 2025 4 4 February 2025 0 2");
    expect(text).toContain(
      "10 civilian nominations sent to the Senate in the 119th Congress. Confirmed: 7.",
    );
  });

  test("has what may be wrong in the number of orders", async () => {
    const text = chapter(
      await render({
        orders: 4,
        months: [...months],
        gaps: { ...gaps, rejected: 2, unknownSubtypes: 1, otherPresident: 1 },
      }),
      "president",
    );
    for (const sentence of [
      "so the number of executive orders may be up to 2 too low.",
      "If it is one, the number of executive orders may be 1 too low.",
      "1 document from the current term names another president and is not counted",
    ]) {
      expect(text).toContain(sentence);
    }
  });

  test("has the reason for a missing number", async () => {
    const text = chapter(
      await render({ unnamed: 3, gaps: { ...gaps, rejected: 2 } }),
      "president",
    );
    expect(text).toContain("No number to show yet.");
    expect(text).toContain("3 documents from the current term are stored here");
    expect(text).not.toContain("This site has none");
  });
});

describe("the courts", () => {
  type Judgment = HomePage["courts"]["last"]["opinions"][number]["judgment"];
  const opinion = (judgment: Judgment) => ({
    decidedOn: "2026-06-30",
    docketNumber: "25-1",
    judgment,
  });
  const judged = (
    result: NonNullable<Judgment>["result"],
    majorityCount: number | null,
    dissentCount: number | null,
  ) => opinion({ result, isRemanded: false, majorityCount, dissentCount });
  const counts = {
    opinionsListed: 3,
    opinionsRejected: 0,
    decrees: 0,
    summariesMalformed: 0,
    citationsMalformed: 0,
    revisionsMalformed: 0,
    argumentsListed: 0,
    argumentsRejected: 0,
  };
  /** Both terms were read half an hour ago, and all of them. */
  const withLast = (
    opinions: HomePage["courts"]["last"]["opinions"],
    changes: Partial<HomePage["courts"]> = {},
    lastCounts: typeof counts | null = counts,
  ) => ({
    courts: {
      ...empty.courts,
      opinions: 3,
      counts,
      readAt: new Date("2026-12-15T11:30:00Z"),
      last: { ...empty.courts.last, opinions, counts: lastCounts },
      ...changes,
    },
  });
  const inJune = { readAt: new Date("2026-06-10T12:00:00Z") };
  const two = [opinion(null), opinion(null)];
  const oneRejected = { ...counts, opinionsRejected: 1 };

  test("show only what the stored results support", async () => {
    const text = chapter(
      await render(withLast([opinion(null), opinion(null)])),
      "courts",
    );
    expect(text).toContain("2 Supreme Court opinions in the last complete");
    expect(text).toContain("3 Opinions this term");
    expect(text).not.toMatch(/How the justices split|Reversed/);
  });

  test("give the splits and the results with the number they are counted from", async () => {
    const html = await render(
      withLast([
        judged("reversed", 6, 3),
        judged("affirmed", 9, 0),
        judged("reversed", null, null),
        opinion(null),
      ]),
    );
    const text = chapter(html, "courts");
    expect(text).toContain(
      "These are the 2 opinions with a count of the votes, of 4 on this site.",
    );
    expect(text).toContain("The other opinions can differ from these");
    expect(html).toContain(
      "Opinions by how the justices split: 1 at 9 to 0, 1 at 6 to 3.",
    );
    expect(text).toContain("Reversed: 2 of the 3 results this site has read");
    expect(text).toContain("The result of 1 more is not known to this site.");
  });

  test("give a number for the last term only if the site has all of it", async () => {
    const whole = textOf(await render(withLast(two)));
    expect(whole).toContain("2 Supreme Court opinions in the last complete");
    expect(whole).toContain("2 of the 2 opinions in October Term 2025 came");
    expect(whole).toMatch(/Last complete term 2 opinions(?! so far)/);
    expect(whole).not.toMatch(/so far from|last read/);
    for (const partial of [
      withLast(two, inJune),
      withLast(two, {}, oneRejected),
      withLast(two, {}, null),
      // The term ended on October 4, and a read on that day can miss an opinion of it.
      withLast(two, { readAt: new Date("2026-10-04T20:00:00Z") }),
    ]) {
      const text = textOf(await render(partial));
      expect(text).toContain(
        "2 Supreme Court opinions this site has so far from the last complete term",
      );
      expect(text).toContain(
        "2 of the 2 opinions this site has so far from October Term 2025 came",
      );
      expect(text).toContain("Last complete term 2 opinions so far");
      expect(text).not.toMatch(/opinions in (the last complete|October) term/i);
    }
  });

  test("say once how far an old read goes, for the last term and the current one", async () => {
    const old = (day: string) =>
      `The Court's list was last read on ${day}, so a later opinion is not here yet.`;
    for (const [readAt, day] of [
      [inJune.readAt, "June 10, 2026"],
      // The last term is whole by then, and the current one is not.
      [new Date("2026-11-20T12:00:00Z"), "November 20, 2026"],
    ] as const) {
      const text = chapter(await render(withLast(two, { readAt })), "courts");
      expect(text.split(old(day))).toHaveLength(2);
    }
    expect(
      chapter(
        await render(
          withLast(two, {
            opinions: null,
            readAt: new Date("2026-11-20T12:00:00Z"),
          }),
        ),
        "courts",
      ),
    ).not.toContain("last read");
  });

  // The days of the last read: the last term ended on October 4, 2026.
  const reads = [
    { read: "2026-06-10T12:00:00Z", at: now, isOld: true, hasEnded: false },
    { read: "2026-11-20T12:00:00Z", at: now, isOld: true, hasEnded: true },
    {
      read: "2026-10-04T20:00:00Z",
      at: new Date("2026-10-05T12:00:00Z"),
      isOld: false,
      hasEnded: false,
    },
    { read: "2026-12-15T11:30:00Z", at: now, isOld: false, hasEnded: true },
  ];
  test.each(
    reads.flatMap((each) =>
      [0, 1].flatMap((opinionsRejected) =>
        [3, null].map((opinions) => ({ ...each, opinionsRejected, opinions })),
      ),
    ),
  )(
    "read on $read with $opinionsRejected rejected and $opinions this term, give the day of an old read only if a number can grow",
    async ({ read, at, isOld, hasEnded, opinionsRejected, opinions }) => {
      const text = chapter(
        await render(
          withLast(
            two,
            { opinions, readAt: new Date(read) },
            { ...counts, opinionsRejected },
          ),
          at,
        ),
        "courts",
      );
      const canGrow = !hasEnded || opinions !== null;
      expect(text.includes("so a later opinion is not here yet")).toBe(
        isOld && canGrow,
      );
    },
  );

  test("put an unread opinion of the current term beside that term's number", async () => {
    const text = chapter(
      await render(withLast(two, { counts: oneRejected })),
      "courts",
    );
    expect(text).toContain(
      "3 Opinions this term Listed by the Court since the term began on October 5, 2026. 1 opinion in the Court's list could not be read, so the number of opinions may be up to 1 too low.",
    );
    expect(text.match(/could not be read/g)).toHaveLength(1);
  });

  test("say why the current term has no number beside that of the last one", async () => {
    const current = async (changes: Partial<HomePage["courts"]>) =>
      chapter(
        await render(withLast(two, { opinions: null, ...changes })),
        "courts",
      );
    const unread = await current({
      counts: { ...counts, opinionsListed: 2, opinionsRejected: 2 },
    });
    expect(unread).toContain("2 Supreme Court opinions in the last complete");
    expect(unread).toContain(
      "This site could not read any opinion in the Court's list for October Term 2026.",
    );
    expect(unread).not.toMatch(/Opinions this term|too low/);
    expect(await current({ counts: null })).toContain(
      "This site has not loaded the Court's lists for October Term 2026 yet.",
    );
    expect(
      await current({ counts: null, missing: ["opinions", "arguments"] }),
    ).toContain(
      "The Court had not posted its lists of opinions and arguments for October Term 2026 when this site last looked.",
    );
  });

  test("do not say that a list was not loaded when its opinions could not be read", async () => {
    const text = chapter(
      await render(
        withLast([], { opinions: null, counts: oneRejected }, oneRejected),
      ),
      "courts",
    );
    for (const term of [2025, 2026]) {
      expect(text).toContain(
        `This site could not read any opinion in the Court's list for October Term ${term}.`,
      );
    }
    expect(text).not.toContain("has not loaded");
  });
});

test("the money has the debt with its day, and the deficit", async () => {
  const debt = { recordDate: "2026-12-14", total: "40813138718473.76" };
  const html = await render({
    money: {
      debt,
      byYear: [{ recordDate: "2025-12-31", total: "38000000000000.00" }, debt],
      year: { fiscalYear: 2026, deficit: "1988325772072.35" },
    },
  });
  const text = chapter(html, "money");
  expect(text).toContain("$40.81 trillion National debt on December 14, 2026");
  expect(text).toContain("$1.99 trillion Deficit in fiscal year 2026");
  expect(text).toContain("December 31, 2025 $38.00 trillion");
  expect(html).toContain("Area chart of the national debt");
});

test("the facts of the strip are links once, and the copy that fills the gap is hidden", async () => {
  const html = await render({
    counts: [stage("law", 272)],
    held: [{ chamber: "house", kind: "passage", count: 5 }],
  });
  const strip = /<div class="strip"[\s\S]*?<\/div>/.exec(html)?.[0] ?? "";
  const [read = "", copy = ""] = strip.split(/(?=<ul aria-hidden)/);
  expect(read.match(/<a /g)).toHaveLength(3);
  expect(copy).not.toContain("<a ");
  expect(textOf(copy)).toContain("272 new laws in the 119th Congress");
});

test("once the next Congress has begun, each part names the Congress its records are from, and the top says why", async () => {
  const at = new Date("2027-01-10T12:00:00Z");
  const html = await render(
    {
      congresses: {
        ...allOf(120),
        laws: 119,
        votes: 119,
        nominations: 119,
        named: false,
      },
      counted: [119, 120],
      counts: [stage("law", 272)],
      held: [{ chamber: "house", kind: "passage", count: 5 }],
    },
    at,
  );
  const text = textOf(html);
  expect(text).toContain(
    "The 120th Congress began on January 3, 2027. This site has no laws, votes, or civilian nominations from it yet, so those on this page are from the 119th Congress.",
  );
  expect(chapter(html, "congress")).toContain("in the 119th Congress");
  expect(html).toContain('href="/votes?congress=119"');
  expect(html).toContain('href="/members?congress=120"');
  const named = await render({ congresses: allOf(119), counted: [119] }, at);
  expect(textOf(named)).not.toContain("so those on this page");
});

describe("the explanations", () => {
  test("of a joint resolution stand in the banner of the newest law only", async () => {
    const short = "H.J.Res. is short for House joint resolution.";
    const joint = { ...law(5, "2026-12-10"), type: "hjres" } as const;
    expect(chapter(await render({ laws: [joint] }), "record")).toContain(short);
    expect(
      textOf(await render({ laws: [law(5, "2026-12-10"), joint] })),
    ).not.toContain(short);
  });

  test("of a vote to end debate say what it needed once", async () => {
    const text = chapter(
      await render({
        votes: [
          vote({
            chamber: "senate",
            kind: "cloture",
            requirement: "3/5",
            outcome: "failed",
            yeas: 56,
            nays: 42,
          }),
        ],
      }),
      "record",
    );
    expect(text).toContain(
      "Debate has to end before the Senate can vote on the next step.",
    );
    expect(text).toContain("so it failed with 56 yes votes.");
    expect(text).not.toContain("Needed to pass");
  });

  test("of a deficit are left out for a year with a surplus", async () => {
    const money = (deficit: string) =>
      render({
        money: { ...empty.money, year: { fiscalYear: 2026, deficit } },
      });
    expect(textOf(await money("5.00"))).toContain("A deficit is what");
    expect(textOf(await money("-5.00"))).not.toContain("A deficit is what");
  });

  test("are not there without the record they explain", async () => {
    expect(textOf(await render())).not.toMatch(
      /An action is|Debate has to|The president nominates|Both chambers have|The median is|An opinion is|A deficit is|is short for/,
    );
  });
});
