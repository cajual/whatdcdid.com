import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";

/**
 * The condition for a check constraint that allows only `values`. A column's `enum`
 * option only narrows the TypeScript type; the constraint makes Postgres enforce it.
 */
function isOneOf(column: AnyPgColumn, values: readonly string[]) {
  return sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(", "))})`;
}

const runStatuses = ["running", "succeeded", "failed", "skipped"] as const;

export type RunStatus = (typeof runStatuses)[number];

export const ingestRuns = pgTable(
  "ingest_runs",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    source: text().notNull(),
    status: text({ enum: runStatuses }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    error: text(),
    summary: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    check("ingest_runs_status_check", isOneOf(table.status, runStatuses)),
    index("ingest_runs_source_status_finished_at_idx").on(
      table.source,
      table.status,
      table.finishedAt,
    ),
  ],
);

export const chambers = ["house", "senate"] as const;

export type Chamber = (typeof chambers)[number];

export const billTypes = [
  "hr",
  "s",
  "hjres",
  "sjres",
  "hconres",
  "sconres",
  "hres",
  "sres",
] as const;

export type BillType = (typeof billTypes)[number];

export const billStages = [
  "introduced",
  "in-committee",
  "passed-house",
  "passed-senate",
  "failed-house",
  "failed-senate",
  "chambers-disagree",
  "passed-both",
  "to-president",
  "law",
  "vetoed",
  "veto-overridden",
  "pocket-vetoed",
  "sent-to-states",
  "agreed-to",
  "died",
] as const;

export type BillStage = (typeof billStages)[number];

// The tables below are described in docs/wiki/data-model.md.

export const members = pgTable("members", {
  bioguideId: text("bioguide_id").primaryKey(),
  invertedOrderName: text("inverted_order_name").notNull(),
  sourceUrl: text("source_url").notNull(),
  listUpdateDate: text("list_update_date").notNull(),
  detailSyncedUpdateDate: text("detail_synced_update_date"),
  // Null until the detail is fetched.
  firstName: text("first_name"),
  lastName: text("last_name"),
  directOrderName: text("direct_order_name"),
  currentMember: boolean("current_member"),
  // When the latest attempt to fetch or store the detail failed. Null after a success.
  detailFailedAt: timestamp("detail_failed_at", { withTimezone: true }),
});

export const memberTerms = pgTable(
  "member_terms",
  {
    bioguideId: text("bioguide_id")
      .notNull()
      .references(() => members.bioguideId, { onDelete: "cascade" }),
    position: integer().notNull(),
    congress: integer().notNull(),
    chamber: text({ enum: chambers }).notNull(),
    memberType: text("member_type").notNull(),
    stateCode: text("state_code").notNull(),
    district: integer(),
    startYear: integer("start_year").notNull(),
    endYear: integer("end_year"),
  },
  (table) => [
    primaryKey({ columns: [table.bioguideId, table.position] }),
    check("member_terms_chamber_check", isOneOf(table.chamber, chambers)),
  ],
);

export const memberParties = pgTable(
  "member_parties",
  {
    bioguideId: text("bioguide_id")
      .notNull()
      .references(() => members.bioguideId, { onDelete: "cascade" }),
    position: integer().notNull(),
    partyAbbreviation: text("party_abbreviation").notNull(),
    partyName: text("party_name").notNull(),
    startYear: integer("start_year").notNull(),
  },
  (table) => [primaryKey({ columns: [table.bioguideId, table.position] })],
);

export const bills = pgTable(
  "bills",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    congress: integer().notNull(),
    type: text({ enum: billTypes }).notNull(),
    number: integer().notNull(),
    title: text().notNull(),
    originChamber: text("origin_chamber", { enum: chambers }).notNull(),
    introducedDate: date("introduced_date").notNull(),
    // Null for a reserved bill number, which has no actions.
    latestActionDate: date("latest_action_date"),
    latestActionText: text("latest_action_text"),
    listUpdateDate: text("list_update_date").notNull(),
    // Null or empty until the detail is fetched.
    sponsorBioguideId: text("sponsor_bioguide_id").references(
      () => members.bioguideId,
    ),
    policyArea: text("policy_area"),
    laws: jsonb()
      .$type<{ type: string; number: string }[]>()
      .notNull()
      .default([]),
    stage: text({ enum: billStages }),
    sourceUrl: text("source_url"),
    needsDetail: boolean("needs_detail").notNull().default(true),
    detailVersion: text("detail_version"),
    // When the latest attempt to fetch or store the detail failed. Null after a success.
    detailFailedAt: timestamp("detail_failed_at", { withTimezone: true }),
    // The dates of a bill's milestones, worked out from its actions when its detail is stored,
    // so that a window of days can be counted in SQL. docs/wiki/data-model.md says what each means.
    passedHouseOn: date("passed_house_on"),
    passedSenateOn: date("passed_senate_on"),
    becameLawOn: date("became_law_on"),
    failedHouseOn: date("failed_house_on"),
    failedSenateOn: date("failed_senate_on"),
    // The version of the rules that filled the five dates. Null until they are filled.
    milestonesVersion: integer("milestones_version"),
  },
  (table) => [
    unique().on(table.congress, table.type, table.number),
    // For the paged lists; docs/wiki/queries.md has the measurements.
    index("bills_congress_latest_action_idx").on(
      table.congress,
      table.latestActionDate.desc().nullsLast(),
      table.type,
      table.number,
    ),
    index("bills_sponsor_bioguide_id_idx").on(table.sponsorBioguideId),
    check("bills_type_check", isOneOf(table.type, billTypes)),
    check("bills_origin_chamber_check", isOneOf(table.originChamber, chambers)),
    check("bills_stage_check", isOneOf(table.stage, billStages)),
  ],
);

export const billActions = pgTable(
  "bill_actions",
  {
    billId: bigint("bill_id", { mode: "number" })
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    actionDate: date("action_date").notNull(),
    actionTime: text("action_time"),
    text: text(),
    type: text(),
    actionCode: text("action_code"),
    sourceSystemCode: integer("source_system_code"),
    sourceSystemName: text("source_system_name"),
    recordedVotes: jsonb("recorded_votes")
      .$type<Record<string, unknown>[]>()
      .notNull()
      .default([]),
  },
  (table) => [
    primaryKey({ columns: [table.billId, table.position] }),
    // For counting the bills with an action on each day of a window, on the home page.
    index("bill_actions_date_bill_idx").on(table.actionDate, table.billId),
  ],
);

export const billCosponsors = pgTable(
  "bill_cosponsors",
  {
    billId: bigint("bill_id", { mode: "number" })
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    bioguideId: text("bioguide_id")
      .notNull()
      .references(() => members.bioguideId),
    sponsorshipDate: date("sponsorship_date").notNull(),
    isOriginalCosponsor: boolean("is_original_cosponsor").notNull(),
    withdrawnDate: date("withdrawn_date"),
  },
  (table) => [
    primaryKey({ columns: [table.billId, table.position] }),
    index("bill_cosponsors_bioguide_id_idx").on(table.bioguideId),
  ],
);

export const billSummaries = pgTable(
  "bill_summaries",
  {
    billId: bigint("bill_id", { mode: "number" })
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    versionCode: text("version_code").notNull(),
    actionDate: date("action_date").notNull(),
    actionDesc: text("action_desc").notNull(),
    textHtml: text("text_html").notNull(),
    updateDate: text("update_date").notNull(),
  },
  (table) => [primaryKey({ columns: [table.billId, table.position] })],
);

export const voteKinds = [
  "passage",
  "amendment",
  "procedural",
  "cloture",
  "nomination",
  "veto-override",
  "quorum",
  // Members name a candidate instead of voting yea or nay, as for the Speaker.
  "election",
  "other",
] as const;

export type VoteKind = (typeof voteKinds)[number];

export const voteOutcomes = ["passed", "failed"] as const;

export type VoteOutcome = (typeof voteOutcomes)[number];

// "other" is a cast that is none of the rest, such as the candidate named in an election.
export const votePositions = [
  "yea",
  "nay",
  "present",
  "not-voting",
  "other",
] as const;

export type VotePosition = (typeof votePositions)[number];

/** A roll-call vote of one chamber. docs/wiki/data-model.md says what each column means. */
export const votes = pgTable(
  "votes",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    congress: integer().notNull(),
    chamber: text({ enum: chambers }).notNull(),
    session: integer().notNull(),
    number: integer().notNull(),
    // The day in Washington, which is the day the chamber records.
    votedOn: date("voted_on").notNull(),
    votedAt: timestamp("voted_at", { withTimezone: true }),
    // As the source words it.
    question: text().notNull(),
    kind: text({ enum: voteKinds }).notNull(),
    // The version of the rules that chose `kind` and `outcome`.
    rulesVersion: integer("rules_version").notNull(),
    resultText: text("result_text").notNull(),
    // Null when the result is neither, as for a quorum call.
    outcome: text({ enum: voteOutcomes }),
    requirement: text(),
    // Who broke a tie and how, in the source's words, such as the vice president in the
    // Senate. That vote is not among the positions or the totals.
    tieBreakerBy: text("tie_breaker_by"),
    tieBreakerCast: text("tie_breaker_cast"),
    // The bill voted on, if the source names one. Not a foreign key: a vote can name a bill
    // that is not stored.
    billCongress: integer("bill_congress"),
    billType: text("bill_type", { enum: billTypes }),
    billNumber: integer("bill_number"),
    amendment: text(),
    // The Senate's title for the vote. Null for the House, which gives none.
    subject: text(),
    yeas: integer().notNull(),
    nays: integer().notNull(),
    present: integer().notNull(),
    notVoting: integer("not_voting").notNull(),
    sourceUrl: text("source_url").notNull(),
    // What the source's list said when this vote was stored. A change means fetch it again.
    listStamp: text("list_stamp").notNull(),
  },
  (table) => [
    unique().on(table.congress, table.chamber, table.session, table.number),
    // For the list of votes, newest first, and for counting the votes of a window of days.
    index("votes_voted_on_idx").on(
      table.votedOn.desc(),
      table.chamber,
      table.number.desc(),
    ),
    index("votes_bill_idx").on(
      table.billCongress,
      table.billType,
      table.billNumber,
    ),
    check("votes_chamber_check", isOneOf(table.chamber, chambers)),
    check("votes_kind_check", isOneOf(table.kind, voteKinds)),
    check("votes_outcome_check", isOneOf(table.outcome, voteOutcomes)),
    check("votes_bill_type_check", isOneOf(table.billType, billTypes)),
  ],
);

/** A vote's totals for one party, counted from its positions. */
export const votePartyTotals = pgTable(
  "vote_party_totals",
  {
    voteId: bigint("vote_id", { mode: "number" })
      .notNull()
      .references(() => votes.id, { onDelete: "cascade" }),
    // The party's letter, as the source gives it.
    party: text().notNull(),
    yeas: integer().notNull(),
    nays: integer().notNull(),
    present: integer().notNull(),
    notVoting: integer("not_voting").notNull(),
  },
  (table) => [primaryKey({ columns: [table.voteId, table.party] })],
);

/** How one member voted. */
export const voteMemberPositions = pgTable(
  "vote_positions",
  {
    voteId: bigint("vote_id", { mode: "number" })
      .notNull()
      .references(() => votes.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    // The member's Bioguide ID when the source gives or links one. A senator the Senate's data
    // does not link is matched by a fixed rule on name, state, and Congress, or left null. Not
    // a foreign key: a vote can name a member who is not stored yet, and a page links only to
    // one who is.
    bioguideId: text("bioguide_id"),
    // The name, party letter, and state as the vote's own record gives them.
    name: text().notNull(),
    party: text().notNull(),
    state: text().notNull(),
    cast: text({ enum: votePositions }).notNull(),
    // As the source words it, such as "Aye" or "Guilty".
    castText: text("cast_text").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.voteId, table.position] }),
    // For a member's votes.
    index("vote_positions_bioguide_id_idx").on(table.bioguideId, table.voteId),
    check("vote_positions_cast_check", isOneOf(table.cast, votePositions)),
  ],
);

/** The Senate's own ID for a senator, with the Bioguide ID, kept so that one who leaves stays linked. */
export const senateLisIds = pgTable("senate_lis_ids", {
  lisMemberId: text("lis_member_id").primaryKey(),
  bioguideId: text("bioguide_id").notNull(),
});

export const presidentialDocumentKinds = [
  "executive-order",
  "proclamation",
  "memorandum",
  "determination",
  "notice",
  "presidential-order",
  "other",
] as const;

export type PresidentialDocumentKind =
  (typeof presidentialDocumentKinds)[number];

/**
 * A document the president signed, as published in the Federal Register.
 * docs/wiki/data-model.md says what each column means.
 */
export const presidentialDocuments = pgTable(
  "presidential_documents",
  {
    // The Federal Register's document number, such as "2026-25792".
    documentNumber: text("document_number").primaryKey(),
    kind: text({ enum: presidentialDocumentKinds }).notNull(),
    // The Federal Register's own name for the kind, kept as it gave it.
    subtype: text(),
    title: text().notNull(),
    // Only executive orders are numbered.
    executiveOrderNumber: integer("executive_order_number"),
    // The Federal Register leaves the signing date out of some documents.
    signedOn: date("signed_on"),
    publishedOn: date("published_on").notNull(),
    // The Federal Register's identifier and name for the president, such as "donald-trump".
    presidentId: text("president_id"),
    presidentName: text("president_name"),
    htmlUrl: text("html_url").notNull(),
    pdfUrl: text("pdf_url"),
    // What the Federal Register says of later documents that amend or revoke this one.
    dispositionNotes: text("disposition_notes"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("presidential_documents_kind_signed_idx").on(
      table.kind,
      table.signedOn,
    ),
    index("presidential_documents_published_idx").on(table.publishedOn),
    check(
      "presidential_documents_kind_check",
      isOneOf(table.kind, presidentialDocumentKinds),
    ),
  ],
);
