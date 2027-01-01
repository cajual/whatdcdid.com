import { congressStartYear } from "../congress/congresses";
import type { VoteKind, VoteOutcome, VotePosition } from "../db/schema";
import type { VotesBehind } from "../ingest/freshness";
import type { VoteFilters, VoteRow } from "../queries/votes";
import {
  billLabel,
  chamberNames,
  formatCount,
  formatDate,
  formatDateRange,
  formatTime,
} from "./format";
import { isAgreedTo } from "./stages";

// The words of the pages about votes. Why each is worded so is in docs/wiki/votes-pages.md.

export const voteKindLabels: Record<VoteKind, string> = {
  passage: "Vote to pass",
  amendment: "Amendment",
  procedural: "Procedure",
  cloture: "Ending debate",
  nomination: "Nomination",
  "veto-override": "Veto override",
  quorum: "Attendance call",
  election: "Election",
  other: "Other",
};

export const voteKindSentences: Record<VoteKind, string | null> = {
  passage:
    "A vote on whether the chamber passes or agrees to the measure itself.",
  amendment:
    "A vote on a proposed change to a measure, not on the measure itself.",
  procedural:
    "A vote on how the chamber handles a measure, such as whether to take it up, set it aside, or send it back to a committee.",
  cloture:
    "A vote on whether to end debate on a matter so that the Senate can vote on it.",
  nomination:
    "A vote on whether the Senate confirms a person the president has named to a post.",
  "veto-override":
    "A vote on whether a bill becomes law although the president rejected it. It needs two thirds of those voting in each chamber.",
  quorum: "A call to record which members are present. Nothing is decided.",
  election:
    "A vote in which each member names a person for an office, such as Speaker of the House.",
  other: null,
};

/** In place of the sentence for a nomination when the vote is on several at once. */
const severalNominationsSentence =
  "A vote on whether the Senate confirms people the president has named to posts.";

/** What kind of vote this is, or null for one of no known kind. */
export function kindSentence({
  kind,
  requirement,
  subject,
}: Pick<VoteRow, "kind" | "requirement" | "subject">): string | null {
  if (kind === "nomination" && isOnSeveral(subject)) {
    return severalNominationsSentence;
  }
  const sentence = voteKindSentences[kind];
  // Not for every vote to end debate: one on a nomination needs only a majority.
  return kind === "cloture" && requirement === "3/5"
    ? `${sentence} It usually needs 60 of the 100 senators.`
    : sentence;
}

export const outcomeLabels: Record<VoteOutcome, string> = {
  passed: "Passed",
  failed: "Failed",
};

/** Null for an attendance call, which the House records as "Passed" although it decides nothing. */
export function outcomeLabel({
  kind,
  outcome,
  resultText,
}: Pick<VoteRow, "kind" | "outcome" | "resultText">): string | null {
  if (outcome) return outcomeLabels[outcome];
  return kind === "quorum" ? null : resultText;
}

export const castLabels: Record<Exclude<VotePosition, "other">, string> = {
  yea: "Yes",
  nay: "No",
  present: "Present",
  "not-voting": "Did not vote",
};

/**
 * What one member cast, beside a vote that has an outcome of its own. A bare "No" there could be
 * read as the outcome. Only an election has another cast, which is the name the member gave.
 */
export function castSentence(cast: VotePosition, castText: string): string {
  if (cast === "other") return `Voted for ${castText}`;
  const label = castLabels[cast];
  return cast === "not-voting" ? label : `Voted ${label.toLowerCase()}`;
}

/** The sources' everyday words for a cast, which add nothing to its label. */
const plainCasts = ["yea", "nay", "no", "present", "not voting"];

/** The source's word for a cast where it says more than the label, such as "Guilty". */
export function sourceCast(
  cast: VotePosition,
  castText: string,
): string | null {
  return cast === "other" || plainCasts.includes(castText.toLowerCase())
    ? null
    : castText;
}

/**
 * "House vote 74, 2026". The year is the session's, because the numbers start again with each
 * session, and one can run into the next January.
 */
export function voteShortName({
  chamber,
  number,
  congress,
  session,
}: Pick<VoteRow, "chamber" | "number" | "congress" | "session">): string {
  const year = congressStartYear(congress) + session - 1;
  return `${chamberNames[chamber]} vote ${number}, ${year}`;
}

/** A vote on several nominations at once. The Senate's title for one uses one of these. */
const severalNominations = /\ben bloc\b|\bcalendar nos\b/i;

export const isOnSeveral = (subject: string | null) =>
  severalNominations.test(subject ?? "");

/** What a vote is called, and the outcome when the headline does not say it. */
export function voteHeadline(
  vote: Pick<
    VoteRow,
    | "chamber"
    | "question"
    | "kind"
    | "outcome"
    | "resultText"
    | "subject"
    | "bill"
  >,
): { headline: string; outcome: string | null } {
  const { kind, outcome, bill, question } = vote;
  const chamber = `The ${chamberNames[vote.chamber]}`;
  const isPassed = outcome === "passed";
  if (
    kind === "passage" &&
    outcome &&
    bill?.title != null &&
    // Agreeing to a report is not the chamber's passage of the bill.
    !/\bconference report\b/i.test(question)
  ) {
    const [did, didNot] = isAgreedTo(bill.type)
      ? ["agreed to", "did not agree to"]
      : ["passed", "did not pass"];
    return {
      headline: `${chamber} ${isPassed ? did : didNot} ${billLabel(bill.type, bill.number)}`,
      outcome: null,
    };
  }
  if (kind === "nomination" && outcome) {
    const what = isOnSeveral(vote.subject)
      ? "a group of nominations"
      : "a nomination";
    return {
      headline: `The Senate ${isPassed ? "confirmed" : "did not confirm"} ${what}`,
      outcome: null,
    };
  }
  return {
    headline: question,
    outcome: kind === "election" ? null : outcomeLabel(vote),
  };
}

/** How many votes a bill's page lists. */
const BILL_VOTES = 10;

/**
 * The votes that a bill's page lists, of all that name it. Given and returned oldest first. When
 * there are too many, those to pass the bill come before others, and new ones before old.
 */
export function billVotesShown<Vote extends Pick<VoteRow, "kind">>(
  votes: Vote[],
): Vote[] {
  if (votes.length <= BILL_VOTES) return votes;
  const isToPass = ({ kind }: Vote) =>
    kind === "passage" || kind === "veto-override";
  const toPass = votes.filter(isToPass);
  const others = votes.filter((vote) => !isToPass(vote)).toReversed();
  const shown = new Set([...toPass, ...others].slice(0, BILL_VOTES));
  return votes.filter((vote) => shown.has(vote));
}

type Titled = Pick<VoteRow, "kind" | "subject" | "bill">;

/**
 * The title that a row shows for what was voted on, and whose words it is in. A vote to pass
 * is on the bill itself, and for any other vote the Senate's own title says more than the
 * bill's. The House gives its votes no title.
 */
export function voteTitle({
  kind,
  subject,
  bill,
}: Titled): { text: string; from: "bill" | "senate" } | null {
  const ofBill = bill?.title
    ? { text: bill.title, from: "bill" as const }
    : null;
  const own = subject ? { text: subject, from: "senate" as const } : null;
  return kind === "passage" ? (ofBill ?? own) : (own ?? ofBill);
}

/** Whose titles the rows of a list show. A bill's page leaves out the title of the bill. */
export function titlesNote(
  votes: Titled[],
  { onBillPage = false } = {},
): string | null {
  const shown = new Set(
    votes.map((vote) =>
      onBillPage ? vote.subject && "senate" : voteTitle(vote)?.from,
    ),
  );
  if (!shown.has("bill")) {
    return shown.has("senate")
      ? "The text under a Senate vote is the Senate's own title for it."
      : null;
  }
  const ofBills = "Titles of bills are the ones on Congress.gov.";
  return shown.has("senate")
    ? `${ofBills} Where a Senate vote shows other text, it is the Senate's own title.`
    : ofBills;
}

export function requirementLine(requirement: string | null): string | null {
  if (requirement === null) return null;
  if (requirement === "3/5") {
    return "Needed to pass: three fifths of all senators";
  }
  // Half is not enough: a tie that nobody breaks fails.
  const share = requirement === "1/2" ? "more than half" : requirement;
  return `Needed to pass: ${share} of those voting`;
}

export function tieLine({
  tieBreakerBy,
  tieBreakerCast,
}: Pick<VoteRow, "tieBreakerBy" | "tieBreakerCast">): string | null {
  if (tieBreakerBy === null) return null;
  const article = tieBreakerBy.startsWith("Vice President") ? "The " : "";
  return `${article}${tieBreakerBy} broke the tie, voting ${tieBreakerCast}.`;
}

/** The parties with a name on this site, in the order of the names. */
const namedLetters = ["D", "I", "R"];

/** The party letters of a vote's record, each once, those without a name last. */
export function partiesOfVote(positions: { party: string }[]): string[] {
  const place = (letter: string) =>
    namedLetters.includes(letter)
      ? namedLetters.indexOf(letter)
      : namedLetters.length;
  return [...new Set(positions.map(({ party }) => party))].toSorted(
    (a, b) => place(a) - place(b) || a.localeCompare(b, "en-US"),
  );
}

/** The members who cast the same vote, or named the same person in an election. */
export interface CastGroup {
  key: string;
  label: string;
  total: number;
  /** For every party in the vote, in the order of `partiesOfVote`. */
  parties: { party: string; count: number }[];
}

type Cast = { cast: VotePosition; castText: string };

/** What a group is known by in an address: the cast, or the person named. */
export const groupKey = ({ cast, castText }: Cast): string =>
  cast === "other" ? castText : cast;

/**
 * Everyone in the vote by what they cast, in the order a page shows it: the persons named,
 * by how often, then yes, no, present, and not voting. An election and an attendance call
 * have no yes and no.
 */
export function castGroups(
  kind: VoteKind,
  positions: (Cast & { party: string })[],
): CastGroup[] {
  const parties = partiesOfVote(positions);
  const byKey = Map.groupBy(positions, groupKey);
  const group = (key: string, label: string): CastGroup => {
    const members = byKey.get(key) ?? [];
    return {
      key,
      label,
      total: members.length,
      parties: parties.map((party) => ({
        party,
        count: members.filter((member) => member.party === party).length,
      })),
    };
  };
  const named = new Set(
    positions.filter(({ cast }) => cast === "other").map(groupKey),
  );
  const casts = Object.entries(castLabels).map(([cast, label]) =>
    group(cast, label),
  );
  const isUsed = ({ key, total }: CastGroup) => {
    if (total > 0) return true;
    if (kind === "election") return false;
    return kind !== "quorum" || key === "present" || key === "not-voting";
  };
  return [
    ...[...named]
      .map((name) => group(name, name))
      .toSorted(
        (a, b) => b.total - a.total || a.label.localeCompare(b.label, "en-US"),
      ),
    ...casts.filter(isUsed),
  ];
}

const sourceSites = [
  { start: "https://clerk.house.gov/", label: "clerk.house.gov" },
  { start: "https://www.senate.gov/", label: "senate.gov" },
];

/** The chamber's own page for a vote, or null for an address that is not on its site. */
export function sourceLink(
  url: string,
): { label: string; href: string } | null {
  const site = sourceSites.find(({ start }) => url.startsWith(start));
  return site ? { label: site.label, href: url } : null;
}

const EXCERPT_LENGTH = 160;

/** The start of a long text, cut after a word, or null when the text is short enough to show. */
export function excerpt(text: string): string | null {
  if (text.length <= EXCERPT_LENGTH) return null;
  const start = text.slice(0, EXCERPT_LENGTH);
  const lastSpace = start.lastIndexOf(" ");
  return `${start.slice(0, lastSpace > 0 ? lastSpace : undefined).trimEnd()}…`;
}

/** What limits a list besides its own filters, and the change that drops each limit. */
export function limitsOf(
  { bill, member, window }: VoteFilters,
  memberName: string | null,
): { sentence: string; without: Partial<VoteFilters> }[] {
  const limits = [];
  if (bill) {
    limits.push({
      sentence: `Showing only votes on ${billLabel(bill.type, bill.number)}.`,
      without: { bill: undefined },
    });
  }
  if (member) {
    limits.push({
      sentence: `Showing only votes whose record lists ${memberName ?? member}.`,
      without: { member: undefined },
    });
  }
  if (window) {
    const { from, to } = window;
    const days =
      from === to
        ? `on ${formatDate(from)}`
        : `from ${formatDateRange(from, to)}`;
    limits.push({
      sentence: `Showing only votes ${days}.`,
      without: { window: undefined },
    });
  }
  return limits;
}

/** For a page with this chamber's votes when the last run did not get them all. */
export function votesBehindSentence(half: VotesBehind): string {
  const name = chamberNames[half.chamber];
  if ("since" in half) {
    return half.since
      ? `${name} votes were last loaded without a stop on ${formatTime(half.since)}.`
      : `${name} votes may be behind.`;
  }
  const { pending, rejected } = half;
  return [
    pending > 0 &&
      `${formatCount(pending)} ${name} ${pending === 1 ? "vote" : "votes"} could not be loaded.`,
    rejected > 0 &&
      `${formatCount(rejected)} ${rejected === 1 ? "entry" : "entries"} in the ${name}'s list of votes could not be read.`,
  ]
    .filter(Boolean)
    .join(" ");
}

const publisherSites: Record<string, string> = {
  "Congress.gov": "https://www.congress.gov/",
  "Senate.gov": "https://www.senate.gov/",
  "Federal Register": "https://www.federalregister.gov/presidential-documents",
};

/** Links to the publishers that a page names. */
export function voteSources(
  names: string[],
): { label: string; href: string }[] {
  return names.flatMap((label) => {
    const href = publisherSites[label];
    return href ? [{ label, href }] : [];
  });
}
