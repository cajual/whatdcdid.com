import { afterAll, beforeEach, expect, test } from "vitest";
import {
  addArgument,
  addExplainer,
  addJudgment,
  addOpinion,
} from "../../test/db/courts";
import { explanation } from "../../test/explainers";
import { createDb } from "../db/client";
import {
  courtOpinionRevisions,
  courtOpinions,
  explainers,
  ingestRuns,
} from "../db/schema";
import { EXPLAINER_PROMPT_VERSION } from "../lib/explainers";
import { JUDGMENT_RULES_VERSION } from "../supreme-court/judgment";
import { summarizeTerm } from "../supreme-court/summary";
import { courtsPage, courtsSummary } from "./courts";

// test/db/setup.ts has already checked that this is set and names a test database.
const { db, close } = createDb(process.env.TEST_DATABASE_URL ?? "");

const none = {
  opinionsListed: 0,
  opinionsRejected: 0,
  decrees: 0,
  summariesMalformed: 0,
  citationsMalformed: 0,
  revisionsMalformed: 0,
  argumentsListed: 0,
  argumentsRejected: 0,
};

async function addRun(
  day: number,
  summary: Record<string, unknown>,
  status: "succeeded" | "failed" = "succeeded",
) {
  const at = new Date(Date.UTC(2026, 11, day));
  await db.insert(ingestRuns).values({
    source: "supreme-court",
    status,
    startedAt: at,
    finishedAt: at,
    summary: summary as Record<string, number>,
  });
  return at;
}

beforeEach(async () => {
  await db.execute(
    "truncate table court_opinions, court_opinion_revisions, court_arguments, explainers, ingest_runs cascade",
  );
});

afterAll(close);

test("before the first run there is nothing, and no count that could read as none", async () => {
  expect(await courtsPage(db, 2026)).toEqual({
    opinions: [],
    arguments: [],
    counts: null,
    unreadOpinions: 0,
    missing: [],
    readAt: null,
    updated: null,
  });
});

test("the opinions are those of the term, newest first, with the days they were revised", async () => {
  await addOpinion(db, 2026, 1, { decidedOn: "2026-11-01" });
  await addOpinion(db, 2026, 2, {
    decidedOn: "2026-12-01",
    revisedOn: ["2027-01-05", "2026-12-10"],
  });
  // Later in the Court's numbers on the same day.
  await addOpinion(db, 2026, 10, { decidedOn: "2026-12-01" });
  await addOpinion(db, 2025, 2, { revisedOn: ["2026-02-02"] });
  const { opinions } = await courtsPage(db, 2026);
  expect(
    opinions.map(({ rNumber, revisedOn }) => [rNumber, revisedOn]),
  ).toEqual([
    [10, []],
    [2, ["2026-12-10", "2027-01-05"]],
    [1, []],
  ]);
  expect((await courtsPage(db, 2025)).opinions).toHaveLength(1);
});

test("the arguments are newest first, and those of one day go by docket number", async () => {
  await addArgument(db, 2026, "25-1003", "2026-11-04");
  await addArgument(db, 2026, "25-417", "2026-11-04");
  await addArgument(db, 2026, "25-9", "2026-11-09");
  await addArgument(db, 2025, "24-1", "2025-11-09");
  const { arguments: argued } = await courtsPage(db, 2026);
  expect(argued.map(({ docketNumber }) => docketNumber)).toEqual([
    "25-9",
    "25-417",
    "25-1003",
  ]);
});

test("an argument has the opinions under its docket number in its term or a later one", async () => {
  await addArgument(db, 2025, "24-1", "2025-11-09");
  await addArgument(db, 2025, "24-1", "2026-03-09");
  await addArgument(db, 2025, "24-2", "2025-11-09");
  await addArgument(db, 2025, "24-3", "2025-11-09");
  await addOpinion(db, 2025, 1, {
    docketNumber: "24-1",
    decidedOn: "2026-05-01",
  });
  await addOpinion(db, 2026, 1, {
    docketNumber: "24-2",
    decidedOn: "2026-11-01",
  });
  // Argued again after an opinion of the same term.
  await addArgument(db, 2025, "24-4", "2026-04-20");
  await addOpinion(db, 2025, 2, {
    docketNumber: "24-4",
    decidedOn: "2026-02-20",
  });
  // Decided on the day of the argument.
  await addArgument(db, 2025, "24-5", "2025-10-08");
  await addOpinion(db, 2025, 3, {
    docketNumber: "24-5",
    decidedOn: "2025-10-08",
  });
  // From before the argument's term.
  await addOpinion(db, 2024, 1, {
    docketNumber: "24-3",
    decidedOn: "2025-05-01",
  });
  const { arguments: argued } = await courtsPage(db, 2025);
  expect(
    argued.map(({ docketNumber, arguedOn, opinions }) => [
      docketNumber,
      arguedOn,
      opinions,
    ]),
  ).toEqual([
    ["24-4", "2026-04-20", []],
    [
      "24-1",
      "2026-03-09",
      [{ term: 2025, rNumber: 1, decidedOn: "2026-05-01" }],
    ],
    [
      "24-1",
      "2025-11-09",
      [{ term: 2025, rNumber: 1, decidedOn: "2026-05-01" }],
    ],
    [
      "24-2",
      "2025-11-09",
      [{ term: 2026, rNumber: 1, decidedOn: "2026-11-01" }],
    ],
    ["24-3", "2025-11-09", []],
    [
      "24-5",
      "2025-10-08",
      [{ term: 2025, rNumber: 3, decidedOn: "2025-10-08" }],
    ],
  ]);
});

test("an opinion has the arguments under its docket number from before it", async () => {
  await addOpinion(db, 2026, 1, {
    docketNumber: "24-1",
    decidedOn: "2026-12-01",
  });
  await addOpinion(db, 2026, 2, { docketNumber: "24-2" });
  await addArgument(db, 2026, "24-1", "2026-10-06");
  await addArgument(db, 2025, "24-1", "2026-03-09");
  // Argued again after this opinion.
  await addArgument(db, 2026, "24-1", "2026-12-09");
  const { opinions } = await courtsPage(db, 2026);
  expect(
    opinions.map(({ rNumber, arguments: argued }) => [
      rNumber,
      argued.map(({ arguedOn }) => arguedOn),
    ]),
  ).toEqual([
    [2, []],
    [1, ["2026-03-09", "2026-10-06"]],
  ]);
});

test("an argument and an opinion belong together if any of their docket numbers is the same", async () => {
  await addArgument(db, 2026, "25-1 and 25-2", "2026-10-06");
  await addArgument(db, 2026, "25-11", "2026-10-07");
  await addArgument(db, 2026, "141, Orig.", "2026-10-08");
  await addOpinion(db, 2026, 1, {
    docketNumber: "25-2",
    decidedOn: "2026-12-01",
  });
  await addOpinion(db, 2026, 2, {
    docketNumber: "25-2, 25-3",
    decidedOn: "2026-12-02",
  });
  // From before the argument.
  await addOpinion(db, 2026, 3, {
    docketNumber: "25-1",
    decidedOn: "2026-10-05",
  });
  // Another case, although both are of the Court's original docket.
  await addOpinion(db, 2026, 4, {
    docketNumber: "142, Orig.",
    decidedOn: "2026-12-03",
  });
  const page = await courtsPage(db, 2026);
  expect(
    page.arguments.map(({ docketNumber, opinions }) => [
      docketNumber,
      opinions.map(({ rNumber }) => rNumber),
    ]),
  ).toEqual([
    ["141, Orig.", []],
    ["25-11", []],
    ["25-1 and 25-2", [1, 2]],
  ]);
  expect(
    page.opinions.map(({ rNumber, arguments: argued }) => [
      rNumber,
      argued.map(({ arguedOn }) => arguedOn),
    ]),
  ).toEqual([
    [4, []],
    [2, ["2026-10-06"]],
    [1, ["2026-10-06"]],
    [3, []],
  ]);
});

test("a term whose lists were not there is told from one that no run has read", async () => {
  await addRun(1, { listsMissing: ["opinions of 2027"] });
  expect(await courtsPage(db, 2027)).toMatchObject({
    counts: null,
    missing: ["opinions"],
  });
  expect(await courtsPage(db, 2026)).toMatchObject({ missing: [] });
});

test("the counts and the time are those of the last run that succeeded", async () => {
  await addRun(1, summarizeTerm(2026, { ...none, decrees: 5 }));
  const at = await addRun(2, {
    ...summarizeTerm(2026, { ...none, opinionsRejected: 2 }),
    ...summarizeTerm(2025, { ...none, opinionsRejected: 1, decrees: 1 }),
  });
  await addRun(3, {}, "failed");
  expect(await courtsPage(db, 2026)).toMatchObject({
    counts: { ...none, opinionsRejected: 2 },
    unreadOpinions: 2,
    updated: at,
  });
  // An opinion of the later term can belong to an argument of this one.
  expect(await courtsPage(db, 2025)).toMatchObject({
    counts: { ...none, opinionsRejected: 1, decrees: 1 },
    unreadOpinions: 3,
  });
  // A term that has just begun, and that no run has read.
  expect(await courtsPage(db, 2027)).toMatchObject({
    counts: null,
    unreadOpinions: 0,
  });
});

test("a run that stored the lists and then failed still says what was read, and when", async () => {
  const succeeded = await addRun(1, {
    opinionsStored: 0,
    ...summarizeTerm(2026, { ...none, decrees: 5 }),
  });
  const failed = await addRun(
    2,
    { opinionsStored: 1, ...summarizeTerm(2026, { ...none, decrees: 6 }) },
    "failed",
  );
  // A run that failed before it stored anything has no such summary.
  await addRun(3, {}, "failed");
  expect(await courtsPage(db, 2026)).toMatchObject({
    counts: { ...none, decrees: 6 },
    readAt: failed,
    updated: succeeded,
  });
  expect(await courtsSummary(db, 2026)).toMatchObject({
    counts: { ...none, decrees: 6 },
    updated: succeeded,
  });
});

test("the home page gets the term's number and every opinion of the term before", async () => {
  expect(await courtsSummary(db, 2026)).toEqual({
    term: 2026,
    opinions: null,
    counts: null,
    missing: [],
    last: { term: 2025, opinions: [], counts: null },
    readAt: null,
    updated: null,
  });
  await addOpinion(db, 2026, 1);
  await addOpinion(db, 2026, 2);
  await addOpinion(db, 2024, 1);
  await addOpinion(db, 2025, 1, { decidedOn: "2026-06-30" });
  await addOpinion(db, 2025, 2, { decidedOn: "2026-01-14" });
  await addJudgment(db, 2025, 1, { majorityCount: 8, dissentCount: 1 });
  const at = await addRun(1, summarizeTerm(2025, { ...none, decrees: 5 }));
  await addRun(2, {}, "failed");
  expect(await courtsSummary(db, 2026)).toMatchObject({
    opinions: 2,
    readAt: at,
    updated: at,
    last: {
      term: 2025,
      counts: { decrees: 5 },
      opinions: [
        {
          decidedOn: "2026-01-14",
          docketNumber: "2025-2",
          judgment: null,
        },
        {
          decidedOn: "2026-06-30",
          docketNumber: "2025-1",
          judgment: {
            result: "reversed",
            isRemanded: false,
            majorityCount: 8,
            dissentCount: 1,
          },
        },
      ],
    },
  });
});

test("the home page gets a zero only for a list that had none", async () => {
  await addRun(1, {
    ...summarizeTerm(2026, {
      ...none,
      opinionsListed: 0,
      argumentsListed: 1,
      argumentsRejected: 1,
    }),
    listsMissing: ["arguments of 2027"],
  });
  expect(await courtsSummary(db, 2026)).toMatchObject({
    opinions: 0,
  });
  expect(await courtsSummary(db, 2027)).toMatchObject({
    opinions: null,
    missing: ["arguments"],
  });
});

test("a judgment that older rules read is not shown, nor its positions", async () => {
  await addOpinion(db, 2026, 1);
  await addJudgment(db, 2026, 1, {
    rulesVersion: JUDGMENT_RULES_VERSION - 1,
    positions: { KJ: "dissented" },
  });
  const { opinions } = await courtsPage(db, 2026);
  expect(opinions[0]).toMatchObject({ judgment: null, positions: [] });
  const { last } = await courtsSummary(db, 2027);
  expect(last.opinions[0]).toMatchObject({ judgment: null });
});

test("an opinion has its own judgment and positions, or none", async () => {
  await addOpinion(db, 2026, 1);
  await addOpinion(db, 2026, 2);
  await addOpinion(db, 2026, 3);
  // The same number in another term.
  await addOpinion(db, 2025, 1);
  await addJudgment(db, 2025, 1, { positions: { T: "dissented" } });
  await addJudgment(db, 2026, 1, {
    majorityCount: 8,
    dissentCount: 1,
    positions: { KJ: "dissented", NG: "majority" },
  });
  // An application has an entry without a result.
  await addJudgment(db, 2026, 2, {
    result: null,
    isRemanded: null,
    prevailingParty: null,
  });
  const { opinions } = await courtsPage(db, 2026);
  const byNumber = opinions.toSorted((a, b) => a.rNumber - b.rNumber);
  expect(byNumber.map(({ judgment }) => judgment)).toEqual([
    {
      result: "reversed",
      isRemanded: false,
      prevailingParty: "petitioner",
      majorityCount: 8,
      dissentCount: 1,
      entryText: "Judgment REVERSED.",
      docketUrl:
        "https://www.supremecourt.gov/docket/docketfiles/html/public/2026-1.html",
    },
    expect.objectContaining({ result: null, entryText: "Judgment REVERSED." }),
    null,
  ]);
  expect(byNumber[0]?.positions).toHaveLength(2);
  expect(byNumber[0]?.positions).toEqual(
    expect.arrayContaining([
      { justiceCode: "KJ", position: "dissented" },
      { justiceCode: "NG", position: "majority" },
    ]),
  );
  expect(byNumber.slice(1).map(({ positions }) => positions)).toEqual([[], []]);
});

const explainersOf = async (term: number) =>
  (await courtsPage(db, term)).opinions
    .toSorted((a, b) => a.rNumber - b.rNumber)
    .map(({ explainer }) => explainer);

test("an opinion has the explainer of its own term and number, or none", async () => {
  await addOpinion(db, 2026, 1, { revisedOn: ["2026-12-10", "2026-12-05"] });
  await addOpinion(db, 2026, 2);
  await addOpinion(db, 2025, 2);
  const generatedAt = new Date("2026-12-31T12:00:00Z");
  await addExplainer(db, 2026, 1, { generatedAt });
  expect(await explainersOf(2026)).toEqual([
    { body: explanation, model: "claude-opus-5-6", generatedAt },
    null,
  ]);
  expect(await explainersOf(2025)).toEqual([null]);
});

test("an explainer written under other instructions is not shown", async () => {
  await addOpinion(db, 2026, 1);
  await addExplainer(db, 2026, 1, {
    promptVersion: EXPLAINER_PROMPT_VERSION - 1,
  });
  expect(await explainersOf(2026)).toEqual([null]);
});

test("an explainer of an opinion that the Court has revised since is not shown", async () => {
  await addOpinion(db, 2026, 1);
  await addExplainer(db, 2026, 1);
  await db.insert(courtOpinionRevisions).values({
    term: 2026,
    rNumber: 1,
    revisedOn: "2026-12-20",
    diffUrl: "https://www.supremecourt.gov/opinions/diff.pdf",
    firstSeenAt: new Date("2026-12-20T12:00:00Z"),
  });
  expect(await explainersOf(2026)).toEqual([null]);
});

test.each([
  ["address", { pdfUrl: "https://www.supremecourt.gov/opinions/new.pdf" }],
  ["summary", { courtSummary: "Other words." }],
])(
  "an explainer is not shown once its opinion has another %s",
  async (_, change) => {
    await addOpinion(db, 2026, 1);
    await addExplainer(db, 2026, 1);
    await db.update(courtOpinions).set(change);
    expect(await explainersOf(2026)).toEqual([null]);
  },
);

test("a case that gets the number of another does not get its explainer", async () => {
  await addOpinion(db, 2026, 1);
  await addExplainer(db, 2026, 1);
  await db.delete(courtOpinions);
  await addOpinion(db, 2026, 1, {
    caseName: "Second v. Case",
    docketNumber: "25-900",
  });
  expect(await explainersOf(2026)).toEqual([null]);
  // The row is still there, and the page does not delete it.
  expect(await db.$count(explainers)).toBe(1);
});
