import { readFileSync } from "node:fs";
import { asc, desc } from "drizzle-orm";
import { afterAll, beforeEach, expect, test } from "vitest";
import { createCongressClient } from "../../congress/client";
import { createDb } from "../../db/client";
import {
  courtArguments,
  courtOpinionRevisions,
  courtOpinions,
} from "../../db/schema";
import { runSource } from "../run";
import { supremeCourt } from "./supreme-court";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const now = new Date("2026-12-31T12:00:00Z");
const later = new Date("2026-12-31T12:30:00Z");
const deadline = new Date("2026-12-31T12:50:00Z");

const recorded = (name: string) =>
  readFileSync(
    new URL(
      `../../../test/fixtures/supreme-court/${name}.html`,
      import.meta.url,
    ),
    "utf8",
  );

/** The pages in the order in which a run asks for them. */
const pages = {
  opinions2026: recorded("opinions.2026"),
  arguments2026: recorded("arguments.2026"),
  opinions2025: recorded("opinions.2025"),
  arguments2025: recorded("arguments.2025"),
};
const addresses = [
  "https://www.supremecourt.gov/opinions/slipopinion/26",
  "https://www.supremecourt.gov/oral_arguments/argument_transcript/2026",
  "https://www.supremecourt.gov/opinions/slipopinion/25",
  "https://www.supremecourt.gov/oral_arguments/argument_transcript/2025",
];

/** Runs the source once, with `changes` to the recorded pages. Null is a server error. */
async function run(
  changes: Partial<Record<keyof typeof pages, string | null>> = {},
  at = now,
  clock: () => Date = () => at,
) {
  const answers = Object.values({ ...pages, ...changes });
  const events: (string | number)[] = [];
  let requests = 0;
  const result = await runSource(
    {
      db,
      clock,
      fetch: async (input) => {
        events.push(String(input));
        const body = answers[requests];
        requests += 1;
        return typeof body === "string"
          ? new Response(body)
          : new Response("", { status: 503 });
      },
      delay: async (ms) => {
        events.push(ms);
      },
      // The source has no budget, so a request to Congress.gov would fail.
      createCongressClient: (budget) =>
        createCongressClient({ fetch, apiKey: "unused", budget }),
      secrets: [],
      deadline,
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
    "truncate table court_opinions, court_opinion_revisions, court_arguments, ingest_runs",
  );
});

afterAll(close);

test("a run stores both terms with four requests, each more than a second after the last", async () => {
  const { status, error, summary, events } = await run();
  expect(error).toBeUndefined();
  expect(status).toBe("succeeded");
  expect(events).toEqual(
    addresses.flatMap((address, index) =>
      index === 0 ? [address] : [1100, address],
    ),
  );
  expect(summary).toEqual({
    opinionsStored: 76,
    revisionsStored: 1,
    argumentsStored: 79,
    requests: 4,
    opinionsListed2026: 3,
    opinionsRejected2026: 0,
    decrees2026: 0,
    summariesMalformed2026: 0,
    citationsMalformed2026: 0,
    revisionsMalformed2026: 0,
    argumentsListed2026: 21,
    argumentsRejected2026: 0,
    argumentsUnlisted2026: 0,
    opinionsListed2025: 73,
    opinionsRejected2025: 0,
    decrees2025: 1,
    summariesMalformed2025: 0,
    citationsMalformed2025: 0,
    revisionsMalformed2025: 0,
    argumentsListed2025: 58,
    argumentsRejected2025: 0,
    argumentsUnlisted2025: 0,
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
    argumentsUnlisted2026: 0,
  };
  expect(first.summary).toMatchObject({
    ...counts,
    opinionsStored: 75,
    argumentsStored: 78,
  });
  await run();
  const before = await stored();
  // An unreadable argument is still listed, so the stored one is not counted as unlisted.
  const { summary } = await run(damaged, later);
  expect(summary).toMatchObject(counts);
  expect(await stored()).toEqual(before);
});

test("a summary that cannot be read does not replace the one stored, and an empty one does", async () => {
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
  await run(
    { opinions2026: change(pages.opinions2026, title, ' title=""') },
    later,
  );
  expect((await stored()).opinions[2]).toMatchObject({
    rNumber: 1,
    courtSummary: null,
    updatedAt: later,
  });
});

test("an argument that is no longer listed stays and is counted", async () => {
  await run();
  const { summary } = await run(
    { arguments2026: pages.arguments2026.replaceAll("25-170", "25-171") },
    later,
  );
  expect(summary).toMatchObject({
    argumentsListed2026: 21,
    argumentsUnlisted2026: 1,
    argumentsUnlisted2025: 0,
    argumentsStored: 1,
  });
  expect((await stored()).arguments).toHaveLength(80);
});

test("a term without an opinion yet is loaded as such", async () => {
  const { status, summary } = await run({ opinions2026: emptyOpinions(2026) });
  expect(status).toBe("succeeded");
  expect(summary).toMatchObject({ opinionsListed2026: 0, opinionsStored: 73 });
});

test("from the first Monday of October a run asks for the new term", async () => {
  const { events } = await run({}, new Date("2027-10-04T12:00:00Z"));
  expect(events).toEqual([
    "https://www.supremecourt.gov/opinions/slipopinion/27",
  ]);
});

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
    "another docket number for a stored opinion",
    {
      opinions2026: pages.opinions2026.replace(">26A476</td>", ">26A477</td>"),
    },
    "R-1 of 2026 was 26A476 and is now 26A477",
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

test("a run that reaches the deadline between two pages fails and stores nothing", async () => {
  const { status, error, events } = await run({}, now, () => deadline);
  expect(status).toBe("failed");
  expect(error).toContain("the deadline passed after 1 of 4 pages");
  expect(events).toEqual([
    "https://www.supremecourt.gov/opinions/slipopinion/26",
  ]);
  expect((await stored()).opinions).toEqual([]);
});
