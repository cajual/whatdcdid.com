import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import {
  billMilestones,
  deriveStage,
  MILESTONES_VERSION,
} from "../src/congress/bill-stage";
import { congressEnded, coveredCongresses } from "../src/congress/congresses";
import {
  type BillActionItem,
  type BillCosponsorItem,
  type BillDetail,
  type BillListItem,
  type BillSummaryItem,
  billActionsPage,
  billCosponsorsPage,
  billDetail,
  billListPage,
  billSummariesPage,
  memberDetail,
} from "../src/congress/schemas";
import type { StoredVote } from "../src/congress/votes";
import type { Db } from "../src/db/client";
import {
  billActions,
  billCosponsors,
  billCostEstimates,
  billSummaries,
  bills,
  courtArguments,
  courtJudgments,
  courtJusticePositions,
  courtOpinions,
  explainers,
  ingestRuns,
  memberParties,
  members,
  memberTerms,
  nominations,
  presidentialDocuments,
  treasuryDebt,
  treasuryMonths,
  treasuryOutlaysByFunction,
  votes,
} from "../src/db/schema";
import { documentsPage } from "../src/federal-register/schemas";
import { storeDocuments } from "../src/ingest/sources/presidential-documents";
import {
  storeArguments,
  storeOpinions,
} from "../src/ingest/sources/supreme-court";
import { storeTreasury } from "../src/ingest/sources/treasury";
import { storeVote } from "../src/ingest/sources/votes";
import { EXPLAINER_PROMPT_VERSION, opinionKey } from "../src/lib/explainers";
import { docketUrl } from "../src/supreme-court/docket";
import {
  JUDGMENT_RULES_VERSION,
  type JudgedCase,
  readJudgment,
} from "../src/supreme-court/judgment";
import { readArguments, readOpinions } from "../src/supreme-court/pages";
import { summarizeTerm } from "../src/supreme-court/summary";
import { explanation } from "../test/explainers";
import { treasuryRecords } from "../test/treasury";
import {
  dataUpdatedAt,
  e2eNow,
  hconres9006Actions,
  hconres9006Detail,
  hr139Actions,
  hres214Detail,
  hres9001Actions,
  hres9001Detail,
  hres9001Summaries,
  hres9002Actions,
  hres9002Cosponsors,
  hres9002Detail,
  hres9002Summaries,
  hres9003Actions,
  hres9003Cosponsors,
  hres9003Detail,
  hres9003ListedAction,
  hres9003Summaries,
  hres9004Detail,
  hres9004ListedAction,
  hres9005Actions,
  hres9005Cosponsors,
  hres9005Detail,
  hres9005Summaries,
  hres9007Detail,
  type MadeUpMember,
  madeUpBills,
  madeUpMembers,
  recorded,
  type SeedMember,
  seedMembers,
  windowBills,
} from "./fixtures";
import { requireE2eDatabase } from "./guard";
import { insertNominations, nominationsSummary } from "./nominations-fixtures";
import { seedVotes } from "./votes-fixtures";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A bill whose detail has been fetched. A list left out is empty. */
export type FetchedBill = {
  detail: BillDetail;
  actions?: BillActionItem[];
  cosponsors?: BillCosponsorItem[];
  summaries?: BillSummaryItem[];
  /**
   * The latest action that the bill list has given since. As in the ingest, it replaces the
   * one on the bill's row at once, and the rest waits for the detail.
   */
  listedSince?: { latestActionDate: string; latestActionText: string };
};

const fetchedBills: FetchedBill[] = [
  // Became law.
  {
    detail: billDetail.parse(recorded("bill.119.hr.1.json")),
    actions: billActionsPage.parse(recorded("bill.119.hr.1.actions.json"))
      .items,
    summaries: billSummariesPage.parse(recorded("bill.119.hr.1.summaries.json"))
      .items,
  },
  // Passed the House. It has a summary, and cosponsors from both parties.
  {
    detail: billDetail.parse(recorded("bill.119.hr.139.json")),
    actions: hr139Actions,
    cosponsors: billCosponsorsPage.parse(
      recorded("bill.119.hr.139.cosponsors.json"),
    ).items,
    summaries: billSummariesPage.parse(
      recorded("bill.119.hr.139.summaries.json"),
    ).items,
  },
  // A reserved number: it has no actions.
  { detail: billDetail.parse(recorded("bill.119.hr.16.reserved.json")) },
  // Agreed to.
  {
    detail: hres214Detail,
    actions: billActionsPage.parse(recorded("bill.119.hres.214.actions.json"))
      .items,
  },
  // Its newest action has no text, and neither does its summary.
  {
    detail: hres9001Detail,
    actions: hres9001Actions,
    summaries: hres9001Summaries,
  },
  // Loaded in full, with a newer update waiting.
  {
    detail: hres9003Detail,
    actions: hres9003Actions,
    cosponsors: hres9003Cosponsors,
    summaries: hres9003Summaries,
    listedSince: hres9003ListedAction,
  },
  // A reserved number when it was loaded, and used since.
  { detail: hres9004Detail, listedSince: hres9004ListedAction },
  // A latest action without any stored actions, and no update waiting.
  { detail: hres9007Detail },
  // Its summary has a table, which the page cannot show faithfully.
  {
    detail: hres9005Detail,
    actions: hres9005Actions,
    cosponsors: hres9005Cosponsors,
    summaries: hres9005Summaries,
  },
  // Its actions settle no stage, and its sponsor has no party record.
  {
    detail: hres9002Detail,
    actions: hres9002Actions,
    cosponsors: hres9002Cosponsors,
    summaries: hres9002Summaries,
  },
  // Agreed to by the House.
  { detail: hconres9006Detail, actions: hconres9006Actions },
  // In committee.
  ...madeUpBills,
  // What happened in the last 30 days and before.
  ...windowBills,
];

/** H.R. 647, which has been listed and still waits for its detail. */
const listedBills = billListPage
  .parse(recorded("bill-list.119.limit3.json"))
  .items.filter(({ type, number }) => type === "hr" && number === 647);

/** The recorded documents of the president, stored as the ingest does, without the reprint. */
const seedDocuments = documentsPage
  .parse(recorded("../federal-register/documents.shortened.json"))
  .items.filter((item) => item !== null)
  .filter(({ isCorrection }) => !isCorrection);

/** The recorded lists of the Supreme Court for both terms, read on the day of `e2eNow`. */
const courtTerms = [2026, 2025].map((term) => {
  const today = e2eNow.slice(0, 10);
  const argued = readArguments(recordedText("arguments", term), term, today);
  if (!argued) throw new Error(`the recorded arguments of ${term} are no list`);
  return {
    term,
    opinions: readOpinions(recordedText("opinions", term), term, today),
    argued,
  };
});

function recordedText(list: string, term: number): string {
  return readFileSync(
    new URL(
      `../test/fixtures/supreme-court/${list}.${term}.html`,
      import.meta.url,
    ),
    "utf8",
  );
}

/** Kevin Hern, who moved from the House to the Senate in 2026. */
const hern = memberDetail.parse(recorded("member.H001082.json"));

/**
 * Empties the data tables and loads the fixed set of rows the browser tests read, with `more`
 * bills and votes if given, and why the House's half of the last run of `votes` stopped. Refuses a database that is not the browser tests' own.
 */
export async function seedDatabase(
  db: Db,
  more: {
    bills: FetchedBill[];
    votes: StoredVote[];
    stoppedBy: string | null;
  } = { bills: [], votes: [], stoppedBy: null },
): Promise<void> {
  await db.transaction(async (tx) => {
    await requireE2eDatabase(tx);
    // `cascade` also empties the tables that refer to these.
    await tx.execute(
      sql`truncate ${ingestRuns}, ${bills}, ${members}, ${votes}, ${presidentialDocuments}, ${nominations}, ${courtOpinions}, ${courtArguments}, ${explainers}, ${treasuryDebt}, ${treasuryMonths}, ${treasuryOutlaysByFunction} restart identity cascade`,
    );
    // Members first, because bills refer to them.
    for (const member of seedMembers) await insertSeedMember(tx, member);
    await insertHern(tx);
    for (const member of madeUpMembers) await insertMember(tx, member);
    for (const bill of [...fetchedBills, ...more.bills]) {
      await insertFetchedBill(tx, bill);
    }
    await insertListedBills(tx, listedBills);
    for (const vote of [...seedVotes, ...more.votes]) await storeVote(tx, vote);
    await storeDocuments(tx, seedDocuments, dataUpdatedAt);
    await insertNominations(tx);
    await seedCourts(tx);
    await storeTreasury(tx, treasuryRecords(), dataUpdatedAt);
    await tx.insert(ingestRuns).values(
      [
        "heartbeat",
        "members",
        "bills",
        "votes",
        "presidential-documents",
        "treasury",
        "nominations",
      ].map((source) => ({
        source,
        status: "succeeded" as const,
        startedAt: dataUpdatedAt,
        finishedAt: dataUpdatedAt,
        summary:
          source === "votes"
            ? { stoppedBy: more.stoppedBy, senateStoppedBy: null }
            : source === "nominations"
              ? nominationsSummary
              : {},
      })),
    );
  });
}

async function seedCourts(tx: Tx) {
  let summary = {};
  for (const { term, opinions, argued } of courtTerms) {
    const readable = opinions.items.flatMap(({ opinion }) => opinion ?? []);
    await storeOpinions(tx, term, readable, dataUpdatedAt);
    await storeArguments(tx, term, argued.items, dataUpdatedAt);
    summary = {
      ...summary,
      ...summarizeTerm(term, {
        opinionsListed: opinions.items.length,
        opinionsRejected: opinions.items.length - readable.length,
        decrees: opinions.decrees,
        summariesMalformed: 0,
        citationsMalformed: 0,
        revisionsMalformed: 0,
        argumentsListed: argued.items.length + argued.rejected.length,
        argumentsRejected: argued.rejected.length,
      }),
    };
  }
  await seedJudgments(tx);
  // One opinion has an explainer, and no other.
  await tx.insert(explainers).values({
    subjectKind: "court-opinion",
    subjectKey: opinionKey({ term: 2026, rNumber: 3 }),
    body: explanation,
    model: "claude-opus-5-6",
    promptVersion: EXPLAINER_PROMPT_VERSION,
    sourceHash: "seed",
    generatedAt: dataUpdatedAt,
  });
  await tx.insert(ingestRuns).values({
    source: "supreme-court",
    status: "succeeded",
    startedAt: dataUpdatedAt,
    finishedAt: dataUpdatedAt,
    summary,
  });
}

/**
 * The recorded entries of both terms, which have every position. Three are changed, because the
 * real ones of these terms have no such case: 25-R-1 has no entry, 25-R-2 has one whose result
 * cannot be read, and the docket of 25-R-8 does not say who brought the case.
 */
async function seedJudgments(tx: Tx) {
  const entries: (JudgedCase & {
    term: number;
    rNumber: number;
    entry: string;
  })[] = JSON.parse(
    readFileSync("test/fixtures/supreme-court/docket-entries.json", "utf8"),
  );
  for (const recorded of entries) {
    const { term, rNumber, decidedOn } = recorded;
    const key = `${term}-${rNumber}`;
    if (key === "2025-1") continue;
    const entryText =
      key === "2025-2"
        ? "Judgment SET ASIDE. Opinion per curiam."
        : recorded.entry;
    const { positions, refusal, refusalCode, ...judgment } = readJudgment(
      entryText,
      key === "2025-8" ? { ...recorded, filer: null } : recorded,
    );
    await tx.insert(courtJudgments).values({
      ...judgment,
      term,
      rNumber,
      entryOn: decidedOn,
      entryText,
      docketUrl: docketUrl(recorded.docketNumber) ?? "",
      rulesVersion: JUDGMENT_RULES_VERSION,
      fetchedAt: dataUpdatedAt,
    });
    if (positions) {
      await tx
        .insert(courtJusticePositions)
        .values(positions.map((each) => ({ ...each, term, rNumber })));
    }
  }
}

async function insertMember(
  tx: Tx,
  { member, terms, parties, updateWaiting = false }: MadeUpMember,
) {
  const { bioguideId } = member;
  const updateDate = "2026-12-01T00:00:00Z";
  await tx.insert(members).values({
    ...member,
    sourceUrl: `https://bioguide.congress.gov/search/bio/${bioguideId}`,
    listUpdateDate: updateWaiting ? "2026-12-10T00:00:00Z" : updateDate,
    // Without a first name, the member was only listed.
    detailSyncedUpdateDate: member.firstName ? updateDate : null,
  });
  // Drizzle rejects an insert of no rows.
  if (terms.length > 0) {
    await tx
      .insert(memberTerms)
      .values(
        terms.map((term, position) => ({ ...term, bioguideId, position })),
      );
  }
  if (parties.length > 0) {
    await tx
      .insert(memberParties)
      .values(
        parties.map((party, position) => ({ ...party, bioguideId, position })),
      );
  }
}

async function insertSeedMember(tx: Tx, seedMember: SeedMember) {
  const { party, stateCode, district, ...names } = seedMember;
  await insertMember(tx, {
    member: { ...names, currentMember: true },
    terms: [
      {
        congress: 119,
        chamber: "house",
        memberType: "Representative",
        stateCode,
        district,
        startYear: 2025,
      },
    ],
    parties: party
      ? [
          {
            partyAbbreviation: party.letter,
            partyName: party.letter === "D" ? "Democratic" : "Republican",
            startYear: party.since,
          },
        ]
      : [],
  });
}

async function insertHern(tx: Tx) {
  const { terms, parties, ...names } = hern;
  await insertMember(tx, {
    member: {
      ...names,
      invertedOrderName: `${names.lastName}, ${names.firstName}`,
    },
    terms: terms.filter(({ congress }) =>
      coveredCongresses.some((covered) => covered === congress),
    ),
    parties,
  });
}

async function insertListedBills(tx: Tx, listed: BillListItem[]) {
  await tx.insert(bills).values(listed);
}

async function insertFetchedBill(tx: Tx, bill: FetchedBill) {
  const { detail, actions = [], cosponsors = [], summaries = [] } = bill;
  const {
    updateDate,
    actionCount,
    cosponsorCount,
    summaryCount,
    costEstimates,
    costEstimatesDropped,
    ...fields
  } = detail;
  const [row] = await tx
    .insert(bills)
    .values({
      ...fields,
      // The list gives only the day.
      listUpdateDate: updateDate.slice(0, 10),
      stage: deriveStage({
        ...fields,
        actions,
        congressEnded: congressEnded(detail.congress, new Date(e2eNow)),
      }),
      ...billMilestones({ ...fields, actions }),
      milestonesVersion: MILESTONES_VERSION,
      costEstimatesLoaded: costEstimatesDropped === 0,
      ...bill.listedSince,
      needsDetail: bill.listedSince !== undefined,
      detailVersion: [
        updateDate,
        actionCount,
        cosponsorCount,
        summaryCount,
      ].join("|"),
    })
    .returning({ id: bills.id });
  if (!row) throw new Error("The insert returned no row.");

  const toRow = <Item>(item: Item, position: number) => ({
    ...item,
    billId: row.id,
    position,
  });
  // Only cosponsors who are in the seed: a cosponsor has to be a stored member.
  const seededIds = new Set([
    ...seedMembers.map(({ bioguideId }) => bioguideId),
    ...madeUpMembers.map(({ member }) => member.bioguideId),
  ]);
  const cosponsorRows = cosponsors
    .map(toRow)
    .filter(({ bioguideId }) => seededIds.has(bioguideId));
  // Drizzle rejects an insert of no rows.
  if (actions.length > 0) {
    await tx.insert(billActions).values(actions.map(toRow));
  }
  if (cosponsorRows.length > 0) {
    await tx.insert(billCosponsors).values(cosponsorRows);
  }
  if (summaries.length > 0) {
    await tx.insert(billSummaries).values(summaries.map(toRow));
  }
  if (costEstimates.length > 0) {
    await tx.insert(billCostEstimates).values(costEstimates.map(toRow));
  }
}
