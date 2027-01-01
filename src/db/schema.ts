import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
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
    // Whether a fetch last found a detail other than the stored one, and could not store it. The
    // stored actions are then known not to be all of them.
    newerDetailSeen: boolean("newer_detail_seen").notNull().default(false),
    // Whether `bill_cost_estimates` holds all that the detail lists. False for a bill whose detail
    // was stored before that table existed, and for one with an estimate that could not be read, so
    // that a page does not say it has no others.
    costEstimatesLoaded: boolean("cost_estimates_loaded")
      .notNull()
      .default(false),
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

// The cost estimates of the Congressional Budget Office that Congress.gov lists on a bill.
export const billCostEstimates = pgTable(
  "bill_cost_estimates",
  {
    billId: bigint("bill_id", { mode: "number" })
      .notNull()
      .references(() => bills.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    // As received, which can include HTML entities. `plainText` reads them.
    title: text().notNull(),
    // Most often the version of the bill that the estimate is for, and sometimes a remark.
    description: text(),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
    url: text().notNull(),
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

/** A dollar amount as Treasury publishes it, to the cent. */
const dollars = (name: string) => numeric(name, { precision: 20, scale: 2 });

/** Total public debt outstanding, one row for each business day Treasury published a figure. */
export const treasuryDebt = pgTable(
  "treasury_debt",
  {
    recordDate: date("record_date").primaryKey(),
    total: dollars("total").notNull(),
    // Treasury gives the two parts for few days before April 2005.
    heldByPublic: dollars("held_by_public"),
    intragovernmental: dollars("intragovernmental"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "treasury_debt_parts_check",
      sql`(${table.heldByPublic} is null) = (${table.intragovernmental} is null)`,
    ),
  ],
);

/**
 * Receipts, outlays and the deficit of one calendar month, as the newest Monthly Treasury
 * Statement that contains the month gives them. Treasury restates months, and this keeps only the
 * latest figures.
 */
export const treasuryMonths = pgTable(
  "treasury_months",
  {
    monthEnd: date("month_end").primaryKey(),
    fiscalYear: integer("fiscal_year").notNull(),
    receipts: dollars("receipts").notNull(),
    outlays: dollars("outlays").notNull(),
    // Outlays less receipts, so a surplus is negative.
    deficit: dollars("deficit").notNull(),
    // The last day of the month of the statement the figures come from.
    statementDate: date("statement_date").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("treasury_months_fiscal_year_idx").on(table.fiscalYear),
    check(
      "treasury_months_deficit_check",
      sql`${table.deficit} = ${table.outlays} - ${table.receipts}`,
    ),
  ],
);

/**
 * Outlays by purpose, from a Monthly Treasury Statement's table 9: one row for each purpose and
 * one for their total. The table's other lines, receipts by source and headings, are not stored.
 */
export const treasuryOutlaysByFunction = pgTable(
  "treasury_outlays_by_function",
  {
    statementDate: date("statement_date").notNull(),
    // Treasury's line number, which keeps its order.
    line: integer().notNull(),
    // Treasury's wording.
    name: text().notNull(),
    isTotal: boolean("is_total").notNull(),
    // An amount can be negative.
    monthAmount: dollars("month_amount").notNull(),
    fiscalYearToDateAmount: dollars("fytd_amount").notNull(),
    priorFiscalYearToDateAmount: dollars("prior_fytd_amount").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.statementDate, table.line] })],
);

/**
 * An opinion of the Supreme Court, as its list "Opinions of the Court" for an October Term gives
 * it. The Court numbers its other lists, such as opinions relating to orders, separately, and
 * they are not stored here.
 */
export const courtOpinions = pgTable(
  "court_opinions",
  {
    // The year the October Term began.
    term: integer().notNull(),
    // The Court's own number of the opinion within the term, its "R-" column.
    rNumber: integer("r_number").notNull(),
    decidedOn: date("decided_on").notNull(),
    // As printed. A list entry gives the lead docket number only.
    docketNumber: text("docket_number").notNull(),
    caseName: text("case_name").notNull(),
    // The Court's code for the author, such as "G" or "PC", kept as given.
    authorCode: text("author_code").notNull(),
    // As printed, such as "607 U. S. ___".
    citation: text(),
    // The Court's own one-sentence summary of the holding, where the list gives one.
    courtSummary: text("court_summary"),
    pdfUrl: text("pdf_url").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.term, table.rNumber] }),
    index("court_opinions_docket_idx").on(table.docketNumber),
    index("court_opinions_decided_idx").on(table.decidedOn),
  ],
);

/** A revision the Court lists for an opinion. It stays after the Court removes the link. */
export const courtOpinionRevisions = pgTable(
  "court_opinion_revisions",
  {
    term: integer().notNull(),
    rNumber: integer("r_number").notNull(),
    // The day tells two revisions of one opinion apart. The link does not, because the Court
    // can rename a file. Two revisions made on one day are one row with the newer link: the
    // site shows the days an opinion was revised, which stays true.
    revisedOn: date("revised_on").notNull(),
    // The Court's link to what changed.
    diffUrl: text("diff_url").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.term, table.rNumber, table.revisedOn] }),
    foreignKey({
      name: "court_opinion_revisions_opinion_fk",
      columns: [table.term, table.rNumber],
      foreignColumns: [courtOpinions.term, courtOpinions.rNumber],
    }).onDelete("cascade"),
  ],
);

/** An oral argument the Supreme Court has posted a transcript for. */
export const courtArguments = pgTable(
  "court_arguments",
  {
    term: integer().notNull(),
    // As printed, which is why it is text.
    docketNumber: text("docket_number").notNull(),
    arguedOn: date("argued_on").notNull(),
    caseName: text("case_name").notNull(),
    transcriptUrl: text("transcript_url").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.term, table.docketNumber, table.arguedOn],
    }),
  ],
);

/**
 * What the Court's docket says happened to the case an opinion decided: the entry of the day
 * of the decision, word for word, and what the site reads from it.
 */
export const courtJudgments = pgTable(
  "court_judgments",
  {
    term: integer().notNull(),
    rNumber: integer("r_number").notNull(),
    entryOn: date("entry_on").notNull(),
    // The docket's entry as printed. It is the record; the columns after it are the site's
    // reading of it and are null wherever the rules do not recognise the wording.
    entryText: text("entry_text").notNull(),
    docketUrl: text("docket_url").notNull(),
    // What happened to the judgment of the court below.
    result: text(),
    isRemanded: boolean("is_remanded"),
    // The party a plain result favours: the one that brought the case when the judgment was
    // reversed, the other when it was affirmed. Null for every other result, a vacated
    // judgment included, because the court below can still rule either way.
    prevailingParty: text("prevailing_party"),
    // The justices who voted for the judgment, which is those who joined the opinion of the
    // Court and those who concurred only in the judgment, so it can be more than joined the
    // opinion. Against it, those who dissented. Both are null unless every justice who took
    // part was placed and none joined only in part.
    majorityCount: integer("majority_count"),
    dissentCount: integer("dissent_count"),
    // The version of the rules that read the columns above from the entry.
    rulesVersion: integer("rules_version").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.term, table.rNumber] }),
    foreignKey({
      name: "court_judgments_opinion_fk",
      columns: [table.term, table.rNumber],
      foreignColumns: [courtOpinions.term, courtOpinions.rNumber],
    }).onDelete("cascade"),
    check(
      "court_judgments_result_check",
      sql`${table.result} in ('affirmed', 'reversed', 'vacated', 'dismissed', 'mixed')`,
    ),
    check(
      "court_judgments_counts_check",
      sql`(${table.majorityCount} is null) = (${table.dissentCount} is null)`,
    ),
  ],
);

/**
 * Where a justice stood on an opinion, read from the docket's entry. An opinion has rows only
 * when the rules could place every justice the entry names; otherwise it has none, and the
 * site links to the docket.
 */
export const courtJusticePositions = pgTable(
  "court_justice_positions",
  {
    term: integer().notNull(),
    rNumber: integer("r_number").notNull(),
    // The Court's code for the justice, as in `court_opinions.author_code`.
    justiceCode: text("justice_code").notNull(),
    position: text().notNull(),
    // True for the justice who wrote the opinion of the Court.
    isAuthor: boolean("is_author").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.term, table.rNumber, table.justiceCode] }),
    foreignKey({
      name: "court_justice_positions_judgment_fk",
      columns: [table.term, table.rNumber],
      foreignColumns: [courtJudgments.term, courtJudgments.rNumber],
    }).onDelete("cascade"),
    check(
      "court_justice_positions_position_check",
      sql`${table.position} in ('majority', 'concurred-in-judgment', 'in-part', 'dissented', 'did-not-take-part')`,
    ),
  ],
);

/**
 * A plain-language explanation that a model wrote from a record. It is the one kind of text
 * on the site that is not a fixed template, so a row keeps what is needed to show where it
 * came from and to write it again: the model, the version of the instructions, and a hash of
 * the record's text it was given.
 */
export const explainers = pgTable(
  "explainers",
  {
    // What is explained, such as `court-opinion`, and that record's key, such as `2026-3`.
    subjectKind: text("subject_kind").notNull(),
    subjectKey: text("subject_key").notNull(),
    // The explanation, in parts the page lays out: see src/lib/explainers.ts.
    body: jsonb().notNull(),
    model: text().notNull(),
    promptVersion: integer("prompt_version").notNull(),
    // Of the source text the model was given. A different hash means the record changed and
    // the explanation has to be written again.
    sourceHash: text("source_hash").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.subjectKind, table.subjectKey] })],
);

const nominationOutcomes = [
  "confirmed",
  "rejected",
  "withdrawn",
  "returned",
] as const;

export type NominationOutcome = (typeof nominationOutcomes)[number];

/**
 * A nomination the president sent to the Senate, from Congress.gov. One nomination can name one
 * person or a list of many, and the Senate can split one into parts.
 */
export const nominations = pgTable(
  "nominations",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    congress: integer().notNull(),
    number: integer().notNull(),
    // 0 for a nomination that has not been split.
    partNumber: integer("part_number").notNull(),
    // As Congress.gov writes it, such as "PN123-2".
    citation: text().notNull(),
    isMilitary: boolean("is_military").notNull(),
    // Whether it names a list of people. Null until the detail is loaded.
    isList: boolean("is_list"),
    // The list leaves the organization out of some military nominations, and the description
    // out of lists.
    organization: text(),
    description: text(),
    receivedOn: date("received_on").notNull(),
    // Congress.gov can leave the latest action out, as it does for bills.
    latestActionOn: date("latest_action_on"),
    latestActionText: text("latest_action_text"),
    // What the Senate's actions show became of it. Null while it is pending or not yet read.
    outcome: text({ enum: nominationOutcomes }),
    outcomeOn: date("outcome_on"),
    // The Senate roll call the action names, and its session, which is the key of a Senate vote
    // within a Congress. Not a foreign key: the vote may not be stored. Both are null when the
    // outcome came without a roll call.
    outcomeVoteSession: integer("outcome_vote_session"),
    outcomeVoteNumber: integer("outcome_vote_number"),
    // The version of the rules that read the outcome from the actions. Null until the detail is
    // loaded.
    rulesVersion: integer("rules_version"),
    // Congress.gov's `updateDate` as its list gives it, kept as text like those of members and
    // bills, so that comparing it with the list is an exact match.
    listUpdateDate: text("list_update_date").notNull(),
    needsDetail: boolean("needs_detail").notNull(),
    detailFailedAt: timestamp("detail_failed_at", { withTimezone: true }),
  },
  (table) => [
    unique("nominations_congress_number_part_key").on(
      table.congress,
      table.number,
      table.partNumber,
    ),
    index("nominations_received_idx").on(table.receivedOn),
    index("nominations_outcome_on_idx").on(table.outcomeOn),
    index("nominations_organization_idx").on(table.organization),
    check(
      "nominations_outcome_check",
      isOneOf(table.outcome, nominationOutcomes),
    ),
    check(
      "nominations_outcome_on_check",
      sql`(${table.outcome} is null) = (${table.outcomeOn} is null)`,
    ),
    check(
      "nominations_outcome_vote_check",
      sql`(${table.outcomeVoteSession} is null) = (${table.outcomeVoteNumber} is null)`,
    ),
  ],
);

/**
 * A post that a nomination names, from its detail. Congress.gov calls the entries `nominees`,
 * but each is a post, or a list of people for one, and a nomination can have several.
 */
export const nominationPositions = pgTable(
  "nomination_positions",
  {
    nominationId: bigint("nomination_id", { mode: "number" })
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    // Congress.gov's own number of the entry within the nomination.
    ordinal: integer().notNull(),
    positionTitle: text("position_title"),
    organization: text(),
    // The sentence that introduces a list of people.
    introText: text("intro_text"),
    nomineeCount: integer("nominee_count"),
  },
  (table) => [primaryKey({ columns: [table.nominationId, table.ordinal] })],
);

/** An action on a nomination, in the order Congress.gov gives them. */
export const nominationActions = pgTable(
  "nomination_actions",
  {
    nominationId: bigint("nomination_id", { mode: "number" })
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    actionCode: text("action_code"),
    actedOn: date("acted_on").notNull(),
    // Congress.gov can leave the text out, as it does for a bill's action.
    text: text(),
    type: text(),
  },
  (table) => [primaryKey({ columns: [table.nominationId, table.position] })],
);
