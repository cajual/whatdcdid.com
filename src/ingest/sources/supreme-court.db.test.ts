import { readFileSync } from "node:fs";
import { asc, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  courtArguments,
  courtJudgments,
  courtJusticePositions,
  courtOpinionRevisions,
  courtOpinions,
} from "../../db/schema";
import { JUDGMENT_RULES_VERSION } from "../../supreme-court/judgment";
import { lastUpdated } from "../freshness";
import { runSource } from "../run";
import { supremeCourt } from "./supreme-court";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const later = new Date("2026-12-31T12:30:00Z");
const minutesLeft = 20;

const minutesAfter = (time: Date, minutes: number) =>
  new Date(time.getTime() + minutes * 60_000);

const recorded = (name: string) =>
  readFileSync(
    new URL(
      `../../../test/fixtures/supreme-court/${name}.html`,
      import.meta.url,
    ),
    "utf8",
  );

const pages = {
  opinions2025: recorded("opinions.2025"),
  arguments2025: recorded("arguments.2025"),
  opinions2026: recorded("opinions.2026"),
  arguments2026: recorded("arguments.2026"),
  // What the site answers for a term that has not begun.
  opinions2027: new URL("https://www.supremecourt.gov/opinions/USReports.aspx"),
  arguments2027: recorded("arguments.2027.before-the-first"),
};
const addresses: Record<keyof typeof pages, string> = {
  opinions2025: "https://www.supremecourt.gov/opinions/slipopinion/25",
  arguments2025:
    "https://www.supremecourt.gov/oral_arguments/argument_transcript/2025",
  opinions2026: "https://www.supremecourt.gov/opinions/slipopinion/26",
  arguments2026:
    "https://www.supremecourt.gov/oral_arguments/argument_transcript/2026",
  opinions2027: "https://www.supremecourt.gov/opinions/slipopinion/27",
  arguments2027:
    "https://www.supremecourt.gov/oral_arguments/argument_transcript/2027",
};

function respond(answer: string | URL | null | undefined): Response {
  if (typeof answer === "string") return new Response(answer);
  return answer
    ? new Response(null, {
        status: 302,
        headers: { location: answer.pathname },
      })
    : new Response("", { status: 503 });
}

const dockets = "https://www.supremecourt.gov/docket/docketfiles/html/public/";
const isDocket = (address: string | number) =>
  String(address).startsWith(dockets);

/**
 * Runs the source once, with `changes` to the recorded pages. Null is a server error, and a URL
 * is a redirect to it. `clock` is given how many requests were sent. `docket` gives the answer
 * for a docket page; without it that is the recorded entry.
 */
async function run(
  changes: Partial<Record<keyof typeof pages, string | URL | null>> = {},
  at = now,
  clock: (requests: number) => Date = () => at,
  docket: (name: string) => Response = (name) => docketPage(name),
) {
  const answers = new Map(
    Object.entries({ ...pages, ...changes }).map(([key, answer]) => [
      addresses[key as keyof typeof pages],
      answer,
    ]),
  );
  const events: (string | number)[] = [];
  const result = await runSource(
    {
      db,
      clock: () =>
        clock(events.filter((event) => typeof event === "string").length),
      fetch: async (input) => {
        const address = String(input);
        events.push(address);
        return isDocket(address)
          ? docket(address.slice(dockets.length, -".html".length))
          : respond(answers.get(address));
      },
      delay: async (ms) => {
        events.push(ms);
      },
      // The source has no budget, so a request to Congress.gov would fail.
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      secrets: [],
      deadline: minutesAfter(at, minutesLeft),
    },
    supremeCourt,
  );
  return { ...result, events };
}

const stored = async () => ({
  opinions: await db
    .select()
    .from(courtOpinions)
    .orderBy(desc(courtOpinions.term), desc(courtOpinions.rNumber)),
  revisions: await db
    .select()
    .from(courtOpinionRevisions)
    .orderBy(asc(courtOpinionRevisions.revisedOn)),
  arguments: await db
    .select()
    .from(courtArguments)
    .orderBy(
      desc(courtArguments.term),
      asc(courtArguments.arguedOn),
      asc(courtArguments.docketNumber),
    ),
});

/** Replaces the first place where `from` stands. */
function change(html: string, from: string | RegExp, to: string): string {
  const changed = html.replace(from, () => to);
  expect(changed).not.toBe(html);
  return changed;
}

const emptyOpinions = (term: number) =>
  recorded("opinions.2025.before-the-first").replaceAll("2025", String(term));

beforeEach(async () => {
  await db.execute(
    "truncate table court_opinions, court_opinion_revisions, court_arguments, court_judgments, court_justice_positions, ingest_runs",
  );
});

afterAll(close);

test("a run stores both terms with four requests and asks for 20 docket pages, each more than a second after the last", async () => {
  const { status, error, summary, events } = await run(
    {},
    now,
    undefined,
    () => new Response("", { status: 404 }),
  );
  expect(error).toBeUndefined();
  expect(status).toBe("succeeded");
  // The term before comes first, and then the docket pages.
  expect(events.slice(0, 7)).toEqual([
    addresses.opinions2025,
    1100,
    addresses.arguments2025,
    1100,
    addresses.opinions2026,
    1100,
    addresses.arguments2026,
  ]);
  const ofDockets = events.slice(7);
  expect(ofDockets).toHaveLength(40);
  ofDockets.forEach((event, index) => {
    if (index % 2 === 0) expect(event).toBe(1100);
    else expect(isDocket(event)).toBe(true);
  });
  expect(summary).toEqual({
    opinionsStored: 76,
    revisionsStored: 1,
    argumentsStored: 79,
    requests: 24,
    listsMissing: [],
    docketRequests: 20,
    judgmentsListed: 76,
    judgmentsStored: 0,
    judgmentsReadAgain: 0,
    judgmentsRemoved: 0,
    judgmentsMissing: 0,
    judgmentsNotFound: 20,
    judgmentsSeveralEntries: 0,
    rosterNotChecked: 0,
    signedRefused: 0,
    signedRefusals: [],
    judgmentsFailed: 0,
    judgmentsPending: 56,
    judgmentsWaiting: 0,
    docketFailedRuns: 0,
    judgmentsStoppedBy: "budget",
    judgmentsUnresolved: expect.any(Array),
    judgmentsOnApplications: 0,
    positionsPlaced: 0,
    positionsRefused: 0,
    resultUnread: 0,
    partyUnread: 0,
    opinionsListed2026: 3,
    opinionsRejected2026: 0,
    decrees2026: 0,
    summariesMalformed2026: 0,
    citationsMalformed2026: 0,
    revisionsMalformed2026: 0,
    argumentsListed2026: 21,
    argumentsRejected2026: 0,
    opinionsListed2025: 73,
    opinionsRejected2025: 0,
    decrees2025: 1,
    summariesMalformed2025: 0,
    citationsMalformed2025: 0,
    revisionsMalformed2025: 0,
    argumentsListed2025: 58,
    argumentsRejected2025: 0,
  });
  const rows = await stored();
  expect(rows.opinions).toHaveLength(76);
  expect(rows.opinions[1]).toMatchObject({
    term: 2026,
    rNumber: 2,
    decidedOn: "2026-11-09",
    docketNumber: "26A560",
    caseName: "Mullin v. Friends of the Ruidosa Church",
    authorCode: "PC",
    citation: "610 U.S. 7",
    firstSeenAt: now,
    updatedAt: now,
  });
  expect(rows.revisions).toEqual([
    {
      term: 2026,
      rNumber: 3,
      revisedOn: "2026-12-10",
      diffUrl:
        "https://www.supremecourt.gov/opinions/26pdf/25-459diff_k5fm.pdf",
      firstSeenAt: now,
    },
  ]);
  expect(rows.arguments).toHaveLength(79);
  expect(rows.arguments[0]).toEqual({
    term: 2026,
    docketNumber: "25-170",
    arguedOn: "2026-10-05",
    caseName: "Suncor Energy (U.S.A.) Inc. v. Commissioners of Boulder County",
    transcriptUrl:
      "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/25-170_8m58.pdf",
    firstSeenAt: now,
    updatedAt: now,
  });
});

test("a second run writes only what changed, and keeps when each was first seen", async () => {
  await run();
  const before = await stored();
  const same = await run({}, later);
  expect(same.summary).toMatchObject({
    opinionsStored: 0,
    revisionsStored: 0,
    argumentsStored: 0,
  });
  expect(await stored()).toEqual(before);

  await run(
    {
      opinions2026: change(pages.opinions2026, "610us1r01_gebh", "610us1r01_b"),
      arguments2026: change(pages.arguments2026, "25-170_8m58", "25-170_b"),
    },
    later,
  );
  const rows = await stored();
  expect(rows.opinions[2]).toMatchObject({
    pdfUrl: "https://www.supremecourt.gov/opinions/26pdf/610us1r01_b.pdf",
    firstSeenAt: now,
    updatedAt: later,
  });
  expect(rows.opinions[1]?.updatedAt).toEqual(now);
  expect(rows.arguments[0]).toMatchObject({
    transcriptUrl:
      "https://www.supremecourt.gov/oral_arguments/argument_transcripts/2026/25-170_b.pdf",
    firstSeenAt: now,
    updatedAt: later,
  });
});

test("a revision stays when its link is gone", async () => {
  await run();
  const before = (await stored()).revisions;
  expect(before).toHaveLength(1);
  const { status } = await run(
    {
      opinions2026: change(
        pages.opinions2026,
        /<br \/><br \/>\s*<b>Revisions<\/b>[\s\S]*?<br \/>/,
        "",
      ),
    },
    later,
  );
  expect(status).toBe("succeeded");
  expect((await stored()).revisions).toEqual(before);
});

test("two revisions of one day are one row with the newer link, in one list and across runs", async () => {
  await run({
    opinions2026: change(
      pages.opinions2026,
      ">12/10/26</a>",
      ">12/10/26</a>, <a href='/opinions/26pdf/second.pdf'>12/10/26</a>",
    ),
  });
  const row = {
    term: 2026,
    rNumber: 3,
    revisedOn: "2026-12-10",
    firstSeenAt: now,
  };
  const folder = "https://www.supremecourt.gov/opinions/26pdf/";
  expect((await stored()).revisions).toEqual([
    { ...row, diffUrl: `${folder}second.pdf` },
  ]);
  const { summary } = await run(
    { opinions2026: change(pages.opinions2026, "25-459diff_k5fm", "third") },
    later,
  );
  expect(summary).toMatchObject({ revisionsStored: 1, opinionsStored: 0 });
  expect((await stored()).revisions).toEqual([
    { ...row, diffUrl: `${folder}third.pdf` },
  ]);
});

test("records that cannot be read are left out and counted, and stored ones stay", async () => {
  const damaged = {
    opinions2026: change(pages.opinions2026, ">10/14/26</td>", ">soon</td>"),
    arguments2026: change(pages.arguments2026, ">10/05/26</td>", ">soon</td>"),
  };
  const first = await run(damaged);
  const counts = {
    opinionsListed2026: 3,
    opinionsRejected2026: 1,
    argumentsListed2026: 21,
    argumentsRejected2026: 1,
  };
  expect(first.summary).toMatchObject({
    ...counts,
    opinionsStored: 75,
    argumentsStored: 78,
  });
  await run();
  const before = await stored();
  // An unreadable argument is still listed, so the stored one is not missed.
  const { summary } = await run(damaged, later);
  expect(summary).toMatchObject(counts);
  expect(await stored()).toEqual(before);
});

test("a summary that cannot be read does not replace the one stored, and an empty or missing one does", async () => {
  await run();
  const before = await stored();
  const title = / title="The Fourth Circuit[^"]*"/;
  const damaged = await run(
    { opinions2026: change(pages.opinions2026, title, ' title="A "b" c"') },
    later,
  );
  expect(damaged.summary).toMatchObject({
    opinionsStored: 0,
    summariesMalformed2026: 1,
  });
  expect(await stored()).toEqual(before);
  for (const none of [' title=""', ""]) {
    await run();
    expect((await stored()).opinions[2]?.courtSummary).not.toBeNull();
    const { summary } = await run(
      { opinions2026: change(pages.opinions2026, title, none) },
      later,
    );
    expect(summary).toMatchObject({ summariesMalformed2026: 0 });
    expect((await stored()).opinions[2]).toMatchObject({
      rNumber: 1,
      courtSummary: null,
      updatedAt: later,
    });
  }
});

/** The row of 25-170, argued on October 5. */
const argumentRow =
  /<tr>\s*<td[^>]*><span[^>]*><a[^>]*>25-170<[\s\S]*?<\/tr>/.exec(
    pages.arguments2026,
  )?.[0] ?? "";
/** `arguments2026` with a change to that row. */
const changeArgument = (from: string | RegExp, to: string) =>
  change(pages.arguments2026, argumentRow, change(argumentRow, from, to));

test.each([
  ["day", "10/05/26", "10/06/26", { arguedOn: "2026-10-06" }],
  [
    "docket number, which now names a second case",
    ">25-170<",
    ">25-170, 25-171<",
    { docketNumber: "25-170, 25-171" },
  ],
])(
  "an argument with a corrected %s is the same row, and can change back",
  async (_, from, to, changed) => {
    await run();
    const before = await stored();
    const original = before.arguments.find(
      ({ docketNumber }) => docketNumber === "25-170",
    );
    const { error, summary } = await run(
      { arguments2026: changeArgument(from, to) },
      later,
    );
    expect(error).toBeUndefined();
    expect(summary).toMatchObject({ argumentsStored: 1 });
    const after = (await stored()).arguments;
    expect(after).toHaveLength(79);
    expect(after).toContainEqual({ ...original, ...changed, updatedAt: later });

    await run({}, later);
    expect((await stored()).arguments).toContainEqual({
      ...original,
      updatedAt: later,
    });
    expect((await stored()).arguments).toHaveLength(79);
  },
);

test("a case argued again has a second argument", async () => {
  await run();
  const row = changeArgument("10/05/26", "11/30/26").match(
    /<tr>\s*<td[^>]*><span[^>]*><a[^>]*>25-170<[\s\S]*?<\/tr>/,
  )?.[0];
  const { summary } = await run(
    { arguments2026: changeArgument(/<\/tr>/, `</tr>${row}`) },
    later,
  );
  expect(summary).toMatchObject({ argumentsStored: 1 });
  expect((await stored()).arguments).toHaveLength(80);
});

test.each([
  ["gone", "", ["2026-10-06"]],
  [
    "a second argument with its own transcript",
    argumentRow.replace("10/05/26", "11/30/26").replace("25-170_8m58", "b"),
    ["2026-10-06", "2026-11-30"],
  ],
  [
    "the same as the other",
    argumentRow.replace("10/05/26", "10/06/26"),
    ["2026-10-06"],
  ],
])(
  "a corrected day waits while another entry of the case cannot be read, until that one is %s",
  async (_, second, days) => {
    await run();
    const before = await stored();
    const corrected = argumentRow.replace("10/05/26", "10/06/26");
    const listWith = (entry: string) =>
      change(pages.arguments2026, argumentRow, corrected + entry);
    const unreadable = argumentRow.replace("10/05/26", "soon");
    for (let times = 0; times < 2; times += 1) {
      const { error, summary } = await run(
        { arguments2026: listWith(unreadable) },
        later,
      );
      expect(error).toBeUndefined();
      expect(summary).toMatchObject({
        argumentsStored: 0,
        argumentsListed2026: 22,
        argumentsRejected2026: 2,
      });
      expect(await stored()).toEqual(before);
    }
    const { error } = await run({ arguments2026: listWith(second) }, later);
    expect(error).toBeUndefined();
    const ofCase = (await stored()).arguments.filter(
      ({ docketNumber }) => docketNumber === "25-170",
    );
    expect(ofCase.map(({ arguedOn }) => arguedOn)).toEqual(days);
    // The first one is the stored row.
    expect(ofCase[0]?.firstSeenAt).toEqual(now);
  },
);

test("two stored arguments that are now one new entry fail the run with their names", async () => {
  const on = (...days: string[]) => ({
    arguments2026: change(
      pages.arguments2026,
      argumentRow,
      days.map((day) => argumentRow.replace("10/05/26", day)).join(""),
    ),
  });
  await run(on("10/05/26", "10/06/26"));
  const before = await stored();
  expect(before.arguments).toHaveLength(80);
  const { status, error } = await run(on("10/07/26"), later);
  expect(status).toBe("failed");
  expect(error).toBe(
    "supreme-court: the argument of 25-170 on 2026-10-06 is stored, but the list of arguments of 2026 no longer has it",
  );
  expect(await stored()).toEqual(before);
});

test("two stored revisions that are now one new entry fail the run with their names", async () => {
  const link = (day: string) =>
    `<a href='/opinions/26pdf/25-459diff_k5fm.pdf' target='_blank'>${day}</a>`;
  const on = (...days: string[]) => ({
    opinions2026: change(
      pages.opinions2026,
      link("12/10/26"),
      days.map(link).join(", "),
    ),
  });
  await run(on("12/10/26", "12/11/26"));
  const before = await stored();
  expect(before.revisions).toHaveLength(2);
  const { status, error } = await run(on("12/15/26"), later);
  expect(status).toBe("failed");
  expect(error).toBe(
    "supreme-court: the revisions of R-3 of 2026 on 2026-12-10 and 2026-12-11 are stored, but the list has their link only on 2026-12-15",
  );
  expect(await stored()).toEqual(before);
});

test("two entries of one case and day that differ do not change the one stored", async () => {
  await run();
  const before = await stored();
  const row =
    /<tr>\s*<td[^>]*><span[^>]*><a[^>]*>25-183<[\s\S]*?<\/tr>/.exec(
      pages.arguments2026,
    )?.[0] ?? "";
  const { error, summary } = await run(
    {
      arguments2026: change(
        pages.arguments2026,
        row,
        change(row, "25-183_dafi", "other") + row,
      ),
    },
    later,
  );
  expect(error).toBeUndefined();
  expect(summary).toMatchObject({
    argumentsStored: 0,
    argumentsListed2026: 22,
    argumentsRejected2026: 2,
  });
  expect(await stored()).toEqual(before);
});

test("a second argument of a case is stored beside one that is still listed, whatever else cannot be read", async () => {
  await run();
  const rows = ["10/05/26", "11/30/26", "soon"].map((day) =>
    argumentRow.replace("10/05/26", day),
  );
  const { summary } = await run(
    { arguments2026: change(pages.arguments2026, argumentRow, rows.join("")) },
    later,
  );
  expect(summary).toMatchObject({
    argumentsStored: 1,
    argumentsRejected2026: 1,
  });
});

test("a revision whose link is now listed under another day is the same row", async () => {
  await run();
  const { summary } = await run(
    {
      opinions2026: change(
        pages.opinions2026,
        ">12/10/26</a>",
        ">12/11/26</a>",
      ),
    },
    later,
  );
  expect(summary).toMatchObject({ revisionsStored: 1, opinionsStored: 0 });
  expect((await stored()).revisions).toEqual([
    {
      term: 2026,
      rNumber: 3,
      revisedOn: "2026-12-11",
      diffUrl:
        "https://www.supremecourt.gov/opinions/26pdf/25-459diff_k5fm.pdf",
      firstSeenAt: now,
    },
  ]);
});

test.each([
  ["that was listed beside it", true],
  ["that is new", false],
])(
  "a stored revision stays when the list has only another one, %s",
  async (_, wasListed) => {
    const first = "25-459diff_k5fm.pdf' target='_blank'>12/10/26</a>";
    const other = "b.pdf'>12/15/26</a>";
    const both = `${first}, <a href='/opinions/26pdf/${other}`;
    await run(
      wasListed
        ? { opinions2026: change(pages.opinions2026, first, both) }
        : {},
    );
    const opinions2026 = change(pages.opinions2026, first, other);
    // The second of these finds both stored.
    for (let times = 0; times < 2; times += 1) {
      const { error } = await run({ opinions2026 }, later);
      expect(error).toBeUndefined();
    }
    const { revisions } = await stored();
    expect(revisions.map(({ revisedOn }) => revisedOn)).toEqual([
      "2026-12-10",
      "2026-12-15",
    ]);
  },
);

test("a stored revision is not missed while one of its opinion cannot be read", async () => {
  await run();
  const before = (await stored()).revisions;
  const { status, summary } = await run(
    {
      opinions2026: change(pages.opinions2026, ">12/10/26</a>", ">soon</a>"),
    },
    later,
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ revisionsMalformed2026: 1 });
  expect((await stored()).revisions).toEqual(before);
});

test("a corrected docket number of an opinion replaces the one stored", async () => {
  await run();
  const { error, summary } = await run(
    {
      opinions2026: change(pages.opinions2026, ">26A476</td>", ">26A477</td>"),
    },
    later,
  );
  expect(error).toBeUndefined();
  expect(summary).toMatchObject({ opinionsStored: 1 });
  expect((await stored()).opinions[2]).toMatchObject({
    rNumber: 1,
    docketNumber: "26A477",
    firstSeenAt: now,
    updatedAt: later,
  });
});

test("a term without an opinion yet is loaded as such", async () => {
  const { status, summary } = await run({ opinions2026: emptyOpinions(2026) });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ opinionsListed2026: 0, opinionsStored: 73 });
});

/** The first Monday of October, on which the term of 2027 begins. */
const newTerm = new Date("2027-10-04T12:00:00Z");
const opinions2027 = emptyOpinions(2027);
/** A day after the arguments in `arguments2027`. */
const inNewTerm = new Date("2027-12-31T12:00:00Z");
/** The list of 2026 as one of 2027. */
const arguments2027 = pages.arguments2026
  .replaceAll("2026", "2027")
  .replace(/\/26<\/td>/g, "/27</td>");

test("from the first Monday of October a run asks for the new term, and loads the one before while the new lists are not there", async () => {
  const { status, error, summary, events } = await run({}, newTerm);
  expect(error).toBeUndefined();
  expect(status).toBe("succeeded");
  expect(events.filter((event) => event !== 1100 && !isDocket(event))).toEqual([
    addresses.opinions2026,
    addresses.arguments2026,
    addresses.opinions2027,
    addresses.arguments2027,
  ]);
  expect(summary).toMatchObject({
    opinionsStored: 3,
    argumentsStored: 21,
    listsMissing: ["opinions of 2027", "arguments of 2027"],
    opinionsListed2026: 3,
  });
  // The run has no count of a term it did not load.
  expect(summary).not.toHaveProperty("opinionsListed2027");
});

test.each([
  ["opinions", { arguments2027 }],
  ["arguments", { opinions2027 }],
])(
  "a new term of which only the %s are not there is not loaded, in run after run",
  async (what, changes) => {
    for (const argumentsStored of [21, 0]) {
      const { error, summary } = await run(changes, inNewTerm);
      expect(error).toBeUndefined();
      expect(summary).toMatchObject({
        argumentsStored,
        listsMissing: [`${what} of 2027`],
      });
      expect(summary).not.toHaveProperty("argumentsListed2027");
    }
    const rows = await stored();
    expect(rows.arguments.every(({ term }) => term === 2026)).toBe(true);
  },
);

test.each([
  ["opinions", { arguments2027 }],
  ["arguments", { opinions2027 }],
])(
  "the %s of a term that are gone after records of it were stored fail the run",
  async (what, changes) => {
    const first = await run({ opinions2027, arguments2027 }, inNewTerm);
    expect(first.error).toBeUndefined();
    expect(first.summary).toMatchObject({ argumentsListed2027: 21 });
    const before = await stored();
    const { status, error } = await run(changes, inNewTerm);
    expect(status).toBe("failed");
    expect(error).toContain(
      `the list of ${what} of 2027 is not there, but records of that term are stored`,
    );
    expect(await stored()).toEqual(before);
  },
);

test.each<[string, Parameters<typeof run>[0], string]>([
  [
    "a redirect to another page",
    { opinions2027: new URL("https://www.supremecourt.gov/error.aspx") },
    "slipopinion/27: 302",
  ],
  ["a server error", { opinions2027: null }, "slipopinion/27: 503"],
  [
    "arguments that were cut off",
    { arguments2027: pages.arguments2027.slice(0, -20) },
    "the list of arguments of 2027 cannot be used: it does not end",
  ],
  [
    "a redirect for the term before",
    { opinions2026: pages.opinions2027 },
    "the list of opinions of 2026 is not there",
  ],
  [
    "no list of arguments for the term before",
    { arguments2026: pages.arguments2027.replaceAll("2027", "2026") },
    "the list of arguments of 2026 is not there",
  ],
])(
  "at the start of a term, %s still fails the run",
  async (_, changes, error) => {
    const result = await run(changes, newTerm);
    expect(result.status).toBe("failed");
    expect(result.error).toContain(error);
    expect((await stored()).arguments).toEqual([]);
  },
);

/** The list of 2026 with only its first opinion, R-1. */
const onlyFirst = change(
  pages.opinions2026,
  /<tr>\s*<td[^>]*>3<\/td>[\s\S]*?(?=<tr>\s*<td[^>]*>1<\/td>)/,
  "",
);

test.each<[string, Parameters<typeof run>[0], string]>([
  ["the first page", { opinions2026: null }, "slipopinion/26: 503"],
  ["the last page", { arguments2025: null }, "argument_transcript/2025: 503"],
  [
    "a page with another layout",
    { opinions2026: pages.opinions2026.replace(">J.</th>", ">Author</th>") },
    "supreme-court: the list of opinions of 2026 cannot be used: the columns",
  ],
  [
    "a page of arguments that was cut off",
    { arguments2025: pages.arguments2025.slice(0, 9000) },
    "supreme-court: the list of arguments of 2025 cannot be used: it does not end",
  ],
  [
    "an unknown author",
    { opinions2026: pages.opinions2026.replace(">NG</td>", ">XX</td>") },
    'R-3 has the author code "XX"',
  ],
  [
    "another docket number and name for a stored opinion",
    {
      opinions2026: pages.opinions2026
        .replace(">26A476</td>", ">26A477</td>")
        .replace("FCC v. Brown", "FCC v. Green"),
    },
    "R-1 of 2026 was 26A476 and is now 26A477",
  ],
  [
    "another docket number and day for a stored opinion",
    {
      opinions2026: pages.opinions2026
        .replace(">26A476</td>", ">26A477</td>")
        .replace(">10/14/26</td>", ">10/15/26</td>"),
    },
    "R-1 of 2026 was 26A476 and is now 26A477",
  ],
  [
    "another docket number for a stored opinion that cannot be read",
    {
      opinions2026: pages.opinions2026
        .replace(">26A476</td>", ">26A477</td>")
        .replace(">10/14/26</td>", ">soon</td>"),
    },
    "R-1 of 2026 was 26A476 and is now 26A477",
  ],
  [
    "an argument that is now another case's",
    { arguments2026: changeArgument(">25-170<", ">25-171<") },
    "the argument of 25-170 on 2026-10-05 is stored, but the list of arguments of 2026 no longer has it",
  ],
  [
    "an argument that is gone",
    { arguments2026: changeArgument(/^[\s\S]*$/, "") },
    "the argument of 25-170 on 2026-10-05 is stored, but",
  ],
  [
    "an argument with two new days in place of one",
    {
      arguments2026: changeArgument(
        /^([\s\S]*)$/,
        ["10/06/26", "10/07/26"]
          .map((day) =>
            (
              /<tr>\s*<td[^>]*><span[^>]*><a[^>]*>25-170<[\s\S]*?<\/tr>/.exec(
                pages.arguments2026,
              )?.[0] ?? ""
            ).replace("10/05/26", day),
          )
          .join(""),
      ),
    },
    "the argument of 25-170 on 2026-10-05 is stored, but",
  ],
  [
    "a list that lost its newest opinion",
    { opinions2026: onlyFirst },
    "the list of opinions of 2026 goes up to R-1, but R-3 is stored",
  ],
  [
    "a list that is empty after opinions were stored",
    { opinions2026: emptyOpinions(2026) },
    "the list of opinions of 2026 goes up to R-0, but R-3 is stored",
  ],
  [
    "opinions of which none can be read",
    { opinions2026: pages.opinions2026.replaceAll("/opinions/26pdf", "/a") },
    "none of the 3 opinions of 2026 could be read",
  ],
  [
    "arguments of which none can be read",
    { arguments2026: pages.arguments2026.replaceAll("../argument", "../a") },
    "none of the 21 arguments of 2026 could be read",
  ],
])("%s fails the run and changes nothing", async (_, changes, error) => {
  expect((await run()).status).toBe("succeeded");
  const before = await stored();
  const result = await run(changes, later);
  expect(result.error).toContain(error);
  expect(result.status).toBe("failed");
  expect(await stored()).toEqual(before);
});

test("an empty list of the term before fails a first run", async () => {
  const { status, error } = await run({ opinions2025: emptyOpinions(2025) });
  expect(status).toBe("failed");
  expect(error).toContain("the list of opinions of 2025 is empty");
  expect((await stored()).opinions).toEqual([]);
});

test("a run that starts after the deadline sends nothing and fails, so the data looks no newer", async () => {
  await run();
  const before = await stored();
  const { status, error, events } = await run({}, later, () =>
    minutesAfter(later, minutesLeft),
  );
  expect(status).toBe("failed");
  expect(error).toBe(
    "supreme-court: the deadline had passed before the first request",
  );
  expect(events).toEqual([]);
  expect(await stored()).toEqual(before);
  expect(await lastUpdated(db, ["supreme-court"])).toEqual(now);
});

test("a run that has begun finishes its four requests past the deadline", async () => {
  const { status, summary, events } = await run({}, now, (requests) =>
    minutesAfter(now, requests === 0 ? minutesLeft - 1 : minutesLeft),
  );
  expect(status).toBe("succeeded");
  expect(events.filter((event) => event !== 1100)).toHaveLength(4);
  expect(summary).toMatchObject({ opinionsStored: 76 });
});

test("an opinion whose link has an odd number of quotation marks is counted, and the rest is stored", async () => {
  const opinions2026 = change(
    pages.opinions2026,
    / title="The Fourth Circuit[^"]*"/,
    ' title="6" pipe"',
  );
  const { status, summary } = await run({ opinions2026 });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    opinionsStored: 75,
    opinionsListed2026: 3,
    opinionsRejected2026: 1,
  });
});

test("the only argument of a new term can be one that cannot be read", async () => {
  const [session = "", rest = ""] = [
    /[\s\S]*?<\/table>/.exec(pages.arguments2026)?.[0],
    pages.arguments2026.split("</table>").at(-1),
  ];
  // The first session with one row, and no other session.
  const only = change(
    session + rest,
    /<tr>\s*<td[\s\S]*<\/tr>/,
    argumentRow.replace("10/05/26", "soon"),
  );
  const { error, summary } = await run({ arguments2026: only });
  expect(error).toBeUndefined();
  expect(summary).toMatchObject({
    opinionsStored: 76,
    argumentsStored: 58,
    argumentsListed2026: 1,
    argumentsRejected2026: 1,
  });
});

test("the only opinion of a new term can be one that cannot be read", async () => {
  const { status, summary } = await run({
    opinions2026: change(
      onlyFirst,
      / title="The Fourth Circuit[^"]*"/,
      ' title="6" pipe"',
    ),
  });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    opinionsStored: 73,
    opinionsListed2026: 1,
    opinionsRejected2026: 1,
  });
});

// The docket pages.

interface RecordedEntry {
  docketNumber: string;
  decidedOn: string;
  filer: string | null;
  entry: string;
}
const recordedEntries: RecordedEntry[] = JSON.parse(
  readFileSync(
    new URL(
      "../../../test/fixtures/supreme-court/docket-entries.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const entryOf = (name: string) =>
  recordedEntries.find(
    ({ docketNumber }) => docketNumber.toLowerCase() === name,
  );

/** The recorded docket page of 25-459 as that of another case, with its recorded entry. */
function docketPage(name: string, entry = entryOf(name)): Response {
  if (!entry) return new Response("", { status: 404 });
  const [year, month, day] = entry.decidedOn.split("-");
  const monthName = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(
    " ",
  )[Number(month) - 1];
  const filer =
    entry.filer === "appellant"
      ? "Appellant"
      : entry.filer
        ? "Petitioner"
        : "Applicant";
  return new Response(
    [
      ["Docket for 25-459", `Docket for ${name.toUpperCase()}`],
      ["Salazar, Petitioner", `Salazar, ${filer}`],
      [">Dec 09 2026<", `>${monthName} ${day} ${year}<`],
      [/<td>Judgment REVERSED[\s\S]*?<br \/>/, `<td>${entry.entry} <br />`],
    ].reduce<string>(
      (page, [from, to]) => page.replace(from ?? "", () => String(to)),
      recorded("docket.25-459"),
    ),
  );
}

const runWith = (
  docket: (name: string) => Response,
  at = now,
  changes: Parameters<typeof run>[0] = {},
  clock?: Parameters<typeof run>[2],
) => run(changes, at, clock, docket);

const askedFor = (events: (string | number)[]) =>
  events
    .filter(isDocket)
    .map((address) => String(address).slice(dockets.length, -".html".length));

const judgments = () =>
  db
    .select()
    .from(courtJudgments)
    .orderBy(desc(courtJudgments.term), desc(courtJudgments.rNumber));
const positions = () =>
  db
    .select()
    .from(courtJusticePositions)
    .orderBy(
      desc(courtJusticePositions.term),
      desc(courtJusticePositions.rNumber),
      asc(courtJusticePositions.justiceCode),
    );

/** Of the 57 signed opinions, those whose entry places every justice. */
const placedCount = 49;

/** Runs until every entry is stored. */
async function loadAll() {
  for (let times = 0; times < 4; times += 1) await runWith(docketPage);
}

test("four runs load every entry, newest first, and a fifth asks for none", async () => {
  const first = await runWith(docketPage);
  expect(first.error).toBeUndefined();
  expect(askedFor(first.events).slice(0, 4)).toEqual([
    "25-459",
    "26a560",
    "26a476",
    "26a388",
  ]);
  expect(first.summary).toMatchObject({
    docketRequests: 20,
    judgmentsStored: 20,
    judgmentsPending: 56,
    judgmentsStoppedBy: "budget",
    judgmentsUnresolved: [],
  });
  await runWith(docketPage);
  await runWith(docketPage);
  const fourth = await runWith(docketPage);
  const state = {
    judgmentsListed: 76,
    judgmentsMissing: 0,
    judgmentsNotFound: 0,
    judgmentsFailed: 0,
    judgmentsPending: 0,
    judgmentsStoppedBy: null,
    judgmentsOnApplications: 10,
    positionsPlaced: placedCount,
    positionsRefused: 76 - placedCount,
    resultUnread: 0,
    partyUnread: 0,
    judgmentsSeveralEntries: 0,
    rosterNotChecked: 0,
    signedRefused: 8,
    signedRefusals: [
      "2025-65: partial-join",
      "2025-64: partial-join",
      "2025-63: application",
      "2025-60: unrecognised-sentence",
      "2025-54: placed-twice",
      "2025-12: unrecognised-clause",
      "2025-7: unrecognised-sentence",
      "2025-4: partial-join",
    ],
  };
  expect(fourth.summary).toMatchObject({
    ...state,
    docketRequests: 16,
    judgmentsStored: 16,
  });
  const before = await judgments();
  expect(before).toHaveLength(76);
  const fifth = await runWith(docketPage, later);
  // The counts of readings are of what is stored, so a run without work still has them.
  expect(fifth.summary).toMatchObject({
    ...state,
    requests: 4,
    docketRequests: 0,
    judgmentsStored: 0,
  });
  expect(await judgments()).toEqual(before);
});

test("an entry is stored word for word with what was read from it, and nothing else of the page", async () => {
  await loadAll();
  const [salazar, application] = await judgments();
  expect(salazar).toEqual({
    term: 2026,
    rNumber: 3,
    entryOn: "2026-12-09",
    entryText:
      "Judgment REVERSED and case REMANDED. Gorsuch, J., delivered the opinion for a unanimous Court. Barrett, J., filed a concurring opinion.",
    docketUrl: `${dockets}25-459.html`,
    result: "reversed",
    isRemanded: true,
    prevailingParty: "petitioner",
    majorityCount: 9,
    dissentCount: 0,
    rulesVersion: JUDGMENT_RULES_VERSION,
    fetchedAt: now,
  });
  expect(application).toMatchObject({
    docketUrl: `${dockets}26a560.html`,
    result: null,
    isRemanded: null,
    prevailingParty: null,
    majorityCount: null,
    dissentCount: null,
  });
  const rows = await positions();
  // Nine for each of the opinions whose justices were all placed.
  expect(rows).toHaveLength(placedCount * 9);
  expect(rows.filter(({ isAuthor }) => isAuthor)).toHaveLength(placedCount);
  expect(rows[0]).toEqual({
    term: 2026,
    rNumber: 3,
    justiceCode: "A",
    position: "majority",
    isAuthor: false,
  });
});

test("a page that gives no entry is counted by its reason, named, and tried last in the next run", async () => {
  const faulty = (name: string) => {
    if (name === "25-459") return new Response("", { status: 404 });
    if (name === "26a560") return new Response("<html>another page</html>");
    if (name === "26a476") return new Response("", { status: 403 });
    const entry = entryOf(name);
    return name === "26a388" && entry
      ? docketPage(name, { ...entry, entry: "Application referred." })
      : docketPage(name);
  };
  const { status, summary } = await runWith(faulty);
  expect(status).toBe("succeeded");
  const unresolved = [
    "2026-2: unreadable page; 1; 2026-12-31T12:00:00.000Z",
    "2025-73: no entry; 1; 2026-12-31T12:00:00.000Z",
    "2026-3: 404; 1; 2026-12-31T12:00:00.000Z",
    "2026-1: 403; 1; 2026-12-31T12:00:00.000Z",
  ];
  expect(summary).toMatchObject({
    judgmentsStored: 16,
    judgmentsNotFound: 1,
    judgmentsMissing: 1,
    judgmentsFailed: 2,
    judgmentsPending: 56,
    judgmentsUnresolved: unresolved,
  });
  const second = await runWith(docketPage, later);
  expect(askedFor(second.events)).not.toContain("25-459");
  // They wait, and are still named.
  expect(second.summary).toMatchObject({
    judgmentsPending: 40,
    judgmentsUnresolved: unresolved,
  });
  await runWith(docketPage, later);
  const last = await runWith(docketPage, later);
  expect(askedFor(last.events).slice(-4)).toEqual([
    "26a560",
    "26a388",
    "25-459",
    "26a476",
  ]);
  expect(last.summary).toMatchObject({
    judgmentsPending: 0,
    judgmentsUnresolved: [],
  });
});

test("five temporary failures in a row stop the docket pages, and the run stores the rest", async () => {
  let sent = 0;
  const { status, summary, events } = await runWith((name) => {
    sent += 1;
    return sent <= 3 ? docketPage(name) : new Response("", { status: 503 });
  });
  expect(status).toBe("succeeded");
  expect(askedFor(events)).toHaveLength(8);
  expect(summary).toMatchObject({
    opinionsStored: 76,
    judgmentsStored: 3,
    judgmentsFailed: 5,
    judgmentsPending: 68,
    judgmentsStoppedBy: "failures",
  });
  expect(await judgments()).toHaveLength(3);
});

test("the docket pages stop at the deadline", async () => {
  const { status, summary } = await runWith(docketPage, now, {}, (requests) =>
    minutesAfter(now, requests >= 6 ? minutesLeft : 0),
  );
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({
    docketRequests: 2,
    judgmentsStored: 2,
    judgmentsPending: 74,
    judgmentsStoppedBy: "deadline",
  });
});

/** Loads every entry but those of `names`, whose pages answer with `status` or `page`. */
async function loadAllBut(names: string[], page: number | string) {
  const answer = (name: string) => {
    if (!names.includes(name)) return docketPage(name);
    return typeof page === "number"
      ? new Response("", { status: page })
      : new Response(page);
  };
  for (let times = 0; times < 4; times += 1) await runWith(answer);
  return answer;
}
const hoursAfter = (time: Date, hours: number) =>
  minutesAfter(time, hours * 60);

test("a page that never gives an entry is asked for less and less often", async () => {
  // Its first failure is in the first of four runs, and its second in the last of them.
  const answer = await loadAllBut(["25-459"], 404);
  const asked = async (at: Date) => {
    const { summary, events } = await runWith(answer, at);
    return [askedFor(events).length, summary?.judgmentsWaiting];
  };
  expect(await asked(hoursAfter(now, 2.5))).toEqual([0, 1]);
  expect(await asked(hoursAfter(now, 3))).toEqual([1, 0]);
  expect(await asked(hoursAfter(now, 26.5))).toEqual([0, 1]);
  expect(await asked(hoursAfter(now, 27))).toEqual([1, 0]);
  expect(await asked(hoursAfter(now, 27 + 167.5))).toEqual([0, 1]);
  const week = await runWith(answer, hoursAfter(now, 27 + 168));
  expect(askedFor(week.events)).toEqual(["25-459"]);
  expect(week.status).toBe("succeeded");
  expect(week.summary).toMatchObject({
    judgmentsNotFound: 1,
    judgmentsUnresolved: ["2026-3: 404; 5; 2027-01-15T15:00:00.000Z"],
  });
  const found = await runWith(docketPage, hoursAfter(now, 27 + 336));
  expect(found.summary).toMatchObject({
    judgmentsStored: 1,
    judgmentsUnresolved: [],
  });
});

test("a correction of the opinion ends its wait", async () => {
  const answer = await loadAllBut(["25-459"], 404);
  const changes = {
    opinions2026: change(pages.opinions2026, "25-459_new", "25-459_b"),
  };
  const corrected = await runWith(answer, later, changes);
  expect(askedFor(corrected.events)).toEqual(["25-459"]);
  expect(corrected.summary).toMatchObject({
    judgmentsUnresolved: ["2026-3: 404; 1; 2026-12-31T12:30:00.000Z"],
  });
});

test("a correction ends the wait also if the run has no time to ask", async () => {
  const answer = await loadAllBut(["25-459"], 404);
  const changes = {
    opinions2026: change(pages.opinions2026, "25-459_new", "25-459_b"),
  };
  const stopped = await runWith(answer, later, changes, (requests) =>
    minutesAfter(later, requests >= 4 ? minutesLeft : 0),
  );
  expect(stopped.summary).toMatchObject({
    judgmentsPending: 1,
    judgmentsUnresolved: [],
  });
  const next = await runWith(answer, minutesAfter(later, 30), changes);
  expect(askedFor(next.events)).toEqual(["25-459"]);
});

test("a temporary failure does not make an opinion wait", async () => {
  const answer = await loadAllBut(["25-459"], 503);
  for (const minutes of [30, 60, 90]) {
    const { events, summary } = await runWith(
      answer,
      minutesAfter(now, minutes),
    );
    expect(askedFor(events)).toEqual(["25-459"]);
    expect(summary).toMatchObject({ judgmentsWaiting: 0 });
  }
});

test.each([401, 403, 429])(
  "three refusals in a row with %i stop the docket pages",
  async (refusal) => {
    let sent = 0;
    const answer = (name: string) => {
      sent += 1;
      // The third of these is an answer, so the count starts again after it.
      return sent === 3
        ? docketPage(name)
        : new Response("", { status: refusal });
    };
    const { status, summary } = await runWith(answer);
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({
      opinionsStored: 76,
      docketRequests: 6,
      judgmentsStored: 1,
      judgmentsFailed: 5,
      judgmentsPending: 70,
      judgmentsStoppedBy: "refusals",
    });
  },
);

test("three runs in a row whose docket pages are all refused end in a failed run with its writes, until one gives an entry", async () => {
  const refuse = () => new Response("", { status: 403 });
  const at = (runs: number) => minutesAfter(now, 30 * runs);
  for (const runs of [0, 1]) {
    const { status, summary } = await runWith(refuse, at(runs));
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({
      docketRequests: 3,
      docketFailedRuns: runs + 1,
    });
  }
  const third = await runWith(refuse, at(2), newLink);
  expect(third.status).toBe("failed");
  expect(third.error).toBe(
    "supreme-court: the site refused or failed every docket page, or none could be read, in 3 runs that asked for at least 3",
  );
  expect(third.summary).toMatchObject({
    opinionsStored: 1,
    docketFailedRuns: 3,
  });
  expect((await stored()).opinions[2]?.pdfUrl).toContain("610us1r01_b");
  expect(await lastUpdated(db, ["supreme-court"])).toEqual(at(1));

  const mended = await runWith(docketPage, at(3), newLink);
  expect(mended.status).toBe("succeeded");
  expect(mended.summary).toMatchObject({ docketFailedRuns: 0 });
});

/** The three newest opinions. */
const newest = ["25-459", "26a560", "26a476"];
const otherPage = "<html>another page</html>";
const withoutEntry = (name: string) => {
  const entry = entryOf(name);
  return entry
    ? docketPage(name, { ...entry, entry: "Application referred." })
    : docketPage(name);
};

test.each([
  ["403", () => new Response("", { status: 403 }), true],
  ["429", () => new Response("", { status: 429 }), true],
  ["503", () => new Response("", { status: 503 }), true],
  ["a page that is no docket page", () => new Response(otherPage), true],
  ["404", () => new Response("", { status: 404 }), false],
  ["a docket page without the entry", withoutEntry, false],
])(
  "three pages that always answer with %s, and nothing else due",
  async (_, answer, fails) => {
    await loadAllBut(newest, 503);
    const results = [];
    for (const hours of [0.5, 1, 4, 28, 196, 364]) {
      const { status, events } = await runWith(answer, hoursAfter(now, hours));
      results.push([askedFor(events).length, status]);
    }
    const later = [3, fails ? "failed" : "succeeded"];
    expect(results).toEqual([
      [3, "succeeded"],
      [3, "succeeded"],
      later,
      later,
      later,
      later,
    ]);
  },
);

test("one page that says the site works keeps the run from counting, and ends the count", async () => {
  await loadAllBut(newest, 503);
  const refuse = () => new Response("", { status: 503 });
  const mixed = (name: string) =>
    name === "25-459" ? new Response("", { status: 404 }) : refuse();
  const counts = [];
  for (const [minutes, answer] of [
    [30, refuse],
    [60, refuse],
    [90, mixed],
    [120, refuse],
  ] as const) {
    const { summary } = await runWith(answer, minutesAfter(now, minutes));
    counts.push(summary?.docketFailedRuns);
  }
  expect(counts).toEqual([1, 2, 0, 1]);
});

test("a run stays failed while the pages wait, and they are asked for again within a day", async () => {
  const answer = await loadAllBut(newest, otherPage);
  // The four runs gave entries of other opinions, so the count starts after them.
  for (const [hours, status, asked] of [
    [3, "succeeded", 3],
    [27, "succeeded", 3],
    [28, "succeeded", 0],
    [195, "failed", 3],
    [196, "failed", 0],
    [218.5, "failed", 0],
    [219, "failed", 3],
  ] as const) {
    const result = await runWith(answer, hoursAfter(now, hours));
    expect([hours, result.status, askedFor(result.events).length]).toEqual([
      hours,
      status,
      asked,
    ]);
  }
  const mended = await runWith(docketPage, hoursAfter(now, 243));
  expect(mended.status).toBe("succeeded");
  expect(mended.summary).toMatchObject({ judgmentsStored: 3 });
});

test("fewer than three opinions without an entry never fail a run", async () => {
  const answer = await loadAllBut(["25-459", "26a560"], 404);
  for (const days of [1, 2, 10, 20, 30]) {
    const { status, summary } = await runWith(
      answer,
      hoursAfter(now, 24 * days),
    );
    expect(status).toBe("succeeded");
    expect(summary).toMatchObject({ docketFailedRuns: 0 });
  }
});

const newLink = {
  opinions2026: change(pages.opinions2026, "610us1r01_gebh", "610us1r01_b"),
};

test("an opinion that changed is read again, also by a later run if the first could not", async () => {
  await loadAll();
  const edited = (name: string) => {
    const entry = entryOf(name);
    return docketPage(
      name,
      entry && { ...entry, entry: `${entry.entry} New.` },
    );
  };
  const unavailable = () => new Response("", { status: 503 });
  const before = await judgments();
  const failed = await runWith(unavailable, later, newLink);
  expect(askedFor(failed.events)).toEqual(["26a476"]);
  expect(failed.summary).toMatchObject({ judgmentsFailed: 1 });
  // The stored entry stays meanwhile.
  expect(await judgments()).toEqual(before);

  const latest = minutesAfter(later, 30);
  const second = await runWith(edited, latest, newLink);
  expect(askedFor(second.events)).toEqual(["26a476"]);
  expect(second.summary).toMatchObject({
    opinionsStored: 0,
    judgmentsStored: 1,
  });
  const [changed] = (await judgments()).filter(
    ({ term, rNumber }) => term === 2026 && rNumber === 1,
  );
  expect(changed?.entryText).toMatch(/ New\.$/);
  expect(changed?.fetchedAt).toEqual(latest);
  const third = await runWith(edited, minutesAfter(latest, 30), newLink);
  expect(askedFor(third.events)).toEqual([]);
});

test("a new entry that the rules cannot read takes the earlier positions away", async () => {
  await loadAll();
  const changes = {
    opinions2026: change(pages.opinions2026, "25-459_new", "25-459_b"),
  };
  const { summary } = await runWith(
    () =>
      docketPage("25-459", {
        docketNumber: "25-459",
        decidedOn: "2026-12-09",
        filer: "petitioner",
        entry:
          "Judgment REVERSED. Gorsuch, J., delivered the opinion of the Court, in a new way.",
      }),
    later,
    changes,
  );
  expect(summary).toMatchObject({
    judgmentsStored: 1,
    positionsPlaced: placedCount - 1,
  });
  expect((await judgments())[0]).toMatchObject({
    result: "reversed",
    isRemanded: false,
    majorityCount: null,
    dissentCount: null,
  });
  expect((await positions())[0]?.rNumber).not.toBe(3);
});

test("the entry of a case that is no longer the opinion's is removed at once", async () => {
  await loadAll();
  const { summary } = await runWith(
    () => new Response("", { status: 404 }),
    later,
    {
      opinions2026: change(pages.opinions2026, ">25-459</td>", ">25-460</td>"),
    },
  );
  expect(summary).toMatchObject({
    judgmentsRemoved: 1,
    judgmentsNotFound: 1,
    judgmentsUnresolved: ["2026-3: 404; 1; 2026-12-31T12:30:00.000Z"],
  });
  expect(await judgments()).toHaveLength(75);
  expect(await positions()).toHaveLength((placedCount - 1) * 9);
});

test.each([0, 99])(
  "an entry that rules of version %i read is read again without a request",
  async (rulesVersion) => {
    await loadAll();
    const before = {
      judgments: await judgments(),
      positions: await positions(),
    };
    // Callais is an appeal, which only the earlier reading says.
    await db
      .update(courtJudgments)
      .set({ rulesVersion, majorityCount: 1, dissentCount: 1 });
    await db
      .update(courtJusticePositions)
      .set({ position: "dissented", isAuthor: false });
    const { summary, events } = await runWith(docketPage, later);
    expect(askedFor(events)).toEqual([]);
    expect(summary).toMatchObject({
      judgmentsReadAgain: 76,
      judgmentsStored: 0,
      partyUnread: 0,
    });
    expect(await judgments()).toEqual(before.judgments);
    expect(await positions()).toEqual(before.positions);
    expect(
      before.judgments.filter(
        ({ prevailingParty }) => prevailingParty === "appellee",
      ),
    ).toHaveLength(1);
  },
);

test("a corrected author takes the earlier positions away, also when the page cannot be read", async () => {
  await loadAll();
  const { summary } = await runWith(
    () => new Response("", { status: 503 }),
    later,
    { opinions2026: change(pages.opinions2026, ">NG</td>", ">AB</td>") },
  );
  expect(summary).toMatchObject({
    judgmentsFailed: 1,
    judgmentsStored: 0,
    judgmentsReadAgain: 1,
    positionsPlaced: placedCount - 1,
    signedRefused: 9,
  });
  expect(summary?.signedRefusals).toContain("2026-3: author-mismatch");
  // The entry itself is still the case's.
  expect((await judgments())[0]).toMatchObject({
    result: "reversed",
    prevailingParty: "petitioner",
    majorityCount: null,
    fetchedAt: now,
  });
  expect(await positions()).toHaveLength((placedCount - 1) * 9);
});

// A cut through the middle of such a character leaves half of it, which Postgres does not store
// in the summary. The two lengths put the cut on either side.
test.each(["", "a"])(
  "a refused sentence with characters of two units, after %j, leaves only a code in the summary",
  async (before) => {
    const entry = entryOf("25-459");
    const { status, error, summary } = await runWith((name) =>
      docketPage(
        name,
        name === "25-459" && entry
          ? {
              ...entry,
              entry: `${entry.entry} Thomas, J., filed ${before}${"\u{1D54F}".repeat(200)}.`,
            }
          : entryOf(name),
      ),
    );
    expect(error).toBeUndefined();
    expect(status).toBe("succeeded");
    expect(summary?.signedRefusals).toContain("2026-3: unrecognised-sentence");
    expect(await judgments()).toHaveLength(20);
  },
);

test("a day with two judgments stores nothing and is counted", async () => {
  const { summary } = await runWith((name) =>
    name === "25-459"
      ? new Response(
          change(
            recorded("docket.25-459"),
            /<div class="card">\s*<table[^>]*>\s*<tr>\s*<td[^>]*>Dec 09/,
            '<div class="card"><table class="ProceedingItem"><tr><td class="ProceedingDate">Dec 09 2026</td><td>Judgment in No. 25-460 AFFIRMED.</td></tr></table></div><div class="card"><table class="ProceedingItem"><tr><td class="ProceedingDate">Dec 09',
          ),
        )
      : docketPage(name),
  );
  expect(summary).toMatchObject({
    judgmentsStored: 19,
    judgmentsMissing: 0,
    judgmentsSeveralEntries: 1,
    judgmentsUnresolved: [
      "2026-3: several entries; 1; 2026-12-31T12:00:00.000Z",
    ],
  });
});

test("a unanimous decision after the roster was checked is counted, and no justice is placed", async () => {
  const { summary } = await runWith(
    (name) => {
      const entry = entryOf(name);
      return docketPage(
        name,
        name === "25-459" && entry
          ? { ...entry, decidedOn: "2026-12-10" }
          : entry,
      );
    },
    now,
    {
      opinions2026: change(
        pages.opinions2026,
        ">12/09/26</td>",
        ">12/10/26</td>",
      ),
    },
  );
  expect(summary).toMatchObject({ judgmentsStored: 20, rosterNotChecked: 1 });
  expect((await positions()).some(({ term }) => term === 2026)).toBe(false);
});

test("without an earlier reading of who won, newer rules leave it out and count it", async () => {
  await loadAll();
  await db
    .update(courtJudgments)
    .set({ rulesVersion: 0, result: null, prevailingParty: null })
    .where(eq(courtJudgments.docketUrl, `${dockets}25-459.html`));
  const { summary } = await runWith(docketPage, later);
  expect(summary).toMatchObject({ judgmentsReadAgain: 1, partyUnread: 1 });
  expect((await judgments())[0]).toMatchObject({
    result: "reversed",
    prevailingParty: null,
  });
});

test("the entry and the positions go with an opinion that is deleted", async () => {
  await loadAll();
  await db
    .delete(courtOpinions)
    .where(sql`${courtOpinions.term} = 2026 and ${courtOpinions.rNumber} = 3`);
  expect(await judgments()).toHaveLength(75);
  expect(await positions()).toHaveLength((placedCount - 1) * 9);
});

test("a run that fails on a list asks for no docket page", async () => {
  const { status, events } = await runWith(docketPage, now, {
    arguments2026: null,
  });
  expect(status).toBe("failed");
  expect(askedFor(events)).toEqual([]);
  expect(await judgments()).toEqual([]);
});
