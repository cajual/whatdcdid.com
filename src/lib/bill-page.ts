import { type BillType, billStages } from "../db/schema";
import {
  type ScaleCount,
  type StepDates,
  stagesOf,
  type VoteParty,
} from "../queries/bills";
import type { VoteRow } from "../queries/votes";
import { formatCount, ordinal } from "./format";
import { partyOfLetter } from "./parties";
import {
  type DisplayStage,
  isAgreedTo,
  isConcurrent,
  type StageStep,
  stageLabel,
} from "./stages";

// What the page of one bill works out from its record. docs/wiki/bill-page.md says when each part
// is shown, and where its words come from.

// ---------- the title ----------

// How wide the heaviest cut of the font draws each, in parts of the type size.
const typeWidths: Record<BillType, number> = {
  hr: 2.07,
  s: 0.95,
  hjres: 4.13,
  sjres: 4.02,
  hconres: 5.48,
  sconres: 5.37,
  hres: 3.23,
  sres: 3.12,
};
const digitWidth = 0.62;
const spaceWidth = 0.15;
/** Wider than this, the number goes on a line of its own on a phone. */
const widestLine = 6;

/**
 * How wide a bill's name is, in parts of the type size and in halves, so that the stylesheet can
 * fit it to the page: `data-wide` on one line, and `data-phone` on the widest of two if it needs two.
 */
export function titleWidths({ type, number }: BillKeyPart): {
  "data-wide": string;
  "data-phone": string;
} {
  const name = typeWidths[type];
  const digits = digitWidth * String(number).length;
  const whole = name + spaceWidth + digits;
  const inHalves = (width: number) =>
    String(Math.min(Math.max(Math.ceil(width * 2) / 2, 2), 10));
  return {
    "data-wide": inHalves(whole),
    "data-phone": inHalves(whole > widestLine ? Math.max(name, digits) : whole),
  };
}

type BillKeyPart = { type: BillType; number: number };

// ---------- where the bill is ----------

export interface JourneyStep extends StageStep {
  /** What happened there, in the words of the stage. Null where the station's name says it. */
  what: string | null;
  /** The day, as YYYY-MM-DD, when the record has it. */
  day: string | null;
  /** How high the line is there. It climbs from the committee to the chambers to the president. */
  level: 0 | 1 | 2;
}

const levels: Record<string, 1 | 2> = {
  House: 1,
  Senate: 1,
  President: 2,
  Law: 2,
  States: 2,
};

/**
 * The steps of `stageSteps`, each with what the record says about it. A step that the stage does
 * not show as reached gets no words and no date, even when the record holds one: a chamber can take
 * its passage back.
 */
export function journeySteps(
  steps: StageStep[],
  {
    type,
    stage,
    introducedDate,
    dates,
  }: {
    type: BillType;
    stage: DisplayStage;
    introducedDate: string;
    dates: StepDates;
  },
): JourneyStep[] {
  // One chamber agrees to a simple resolution, and the station already names it.
  const isSimple = isAgreedTo(type) && !isConcurrent(type);
  const passed = (chamber: "house" | "senate") =>
    stageLabel(isSimple ? "agreed-to" : `passed-${chamber}`, type);
  const reached = ({ label, state }: StageStep) => {
    const ended = state === "ended";
    switch (label) {
      case "Introduced":
        return { what: null, day: introducedDate };
      case "House":
        return ended
          ? { what: null, day: dates.failedHouseOn }
          : { what: passed("house"), day: dates.passedHouseOn };
      case "Senate":
        return ended
          ? { what: null, day: dates.failedSenateOn }
          : { what: passed("senate"), day: dates.passedSenateOn };
      case "President":
        return ended
          ? { what: null, day: dates.vetoedOn }
          : { what: stageLabel("to-president"), day: dates.sentToPresidentOn };
      case "Law":
        return { what: stageLabel(stage, type), day: dates.becameLawOn };
      // The record gives a committee no single day.
      default:
        return { what: null, day: null };
    }
  };
  return steps.map((step) => {
    const { what, day } =
      step.state === "todo" ? { what: null, day: null } : reached(step);
    return {
      ...step,
      // Without its day, "Passed the House" would be this site's guess from a later stage.
      what: day === null ? null : what,
      day,
      level: levels[step.label] ?? 0,
    };
  });
}

// ---------- the votes ----------

type Ranked = Pick<VoteRow, "kind">;

/**
 * The vote that the page shows largest: the last one to pass the bill, or the last one of any kind.
 * `votes` is oldest first, and so are the rest.
 */
export function leadVote<Vote extends Ranked>(
  votes: Vote[],
): { lead: Vote | null; others: Vote[] } {
  const lead =
    votes.findLast(
      ({ kind }) => kind === "passage" || kind === "veto-override",
    ) ??
    votes.at(-1) ??
    null;
  return { lead, others: votes.filter((vote) => vote !== lead) };
}

export interface PartyShare {
  letter: string;
  cast: "yes" | "no";
  count: number;
  /** Where the part starts and how wide it is, in percent of the bar. */
  x: number;
  width: number;
}

/**
 * The yes and the no votes by party, along the same bar as the two of them together: the yes votes
 * from the left, the no votes up to the right. Empty when the parties do not add up to the result.
 */
export function partyShares(
  parties: VoteParty[],
  { yeas, nays }: Pick<VoteRow, "yeas" | "nays">,
  { yes, no }: { yes: number; no: number },
): PartyShare[] {
  const sum = (key: "yeas" | "nays") =>
    parties.reduce((total, party) => total + party[key], 0);
  if (sum("yeas") !== yeas || sum("nays") !== nays) return [];
  const inOrder = parties.toSorted((a, b) =>
    partyOfLetter(a.party).localeCompare(partyOfLetter(b.party), "en-US"),
  );
  const along = (
    cast: PartyShare["cast"],
    key: "yeas" | "nays",
    start: number,
    whole: number,
  ) => {
    const total = sum(key);
    let x = start;
    return inOrder
      .filter((party) => party[key] > 0)
      .map((party) => {
        const width = (whole * party[key]) / total;
        const share = {
          letter: party.party,
          cast,
          count: party[key],
          x,
          width,
        };
        x += width;
        return share;
      });
  };
  return [
    ...along("yes", "yeas", 0, yes),
    ...along("no", "nays", 100 - no, no),
  ];
}

// ---------- what it would cost ----------

const washingtonDay = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "America/New_York",
});

/** The day an estimate came out, where the office is. Some come out after midnight in UTC. */
export const estimateDay = (publishedAt: Date): string =>
  washingtonDay.format(publishedAt);

export const amountSentence =
  "This site does not show the amount, which is in the estimate itself.";

/** To follow the estimates of a bill when one that Congress.gov lists could not be read. */
export const missingEstimatesSentence =
  "Congress.gov lists others that this site could not load.";

/**
 * For a bill without a stored estimate. `isComplete` is false when this site has not read the list,
 * or could not read all of it.
 */
export function noEstimateSentence(
  label: string,
  { isComplete, asOf }: { isComplete: boolean; asOf?: string | undefined },
): string {
  if (!isComplete) {
    return `This site has not loaded every cost estimate that Congress.gov may list for ${label}.`;
  }
  return asOf
    ? `Congress.gov listed no cost estimate for ${label} ${asOf}.`
    : `Congress.gov lists no cost estimate for ${label}.`;
}

// ---------- for scale ----------

export interface Fact {
  /** What the page shows large. */
  figure: string;
  text: string;
}

const isStage = (stage: DisplayStage) =>
  billStages.some((each) => each === stage);

/** At a stage that says how far it got, unlike one that the end of its Congress left unfinished. */
const isSetAgainstOthers = (stage: DisplayStage) =>
  isStage(stage) && stage !== "died";

const sumOf = (counts: ScaleCount[], key: "count" | "sameTopic" | "labeled") =>
  counts.reduce((total, each) => total + each[key], 0);

const counted = "bills and resolutions";

const isLaw = (stage: DisplayStage) => stagesOf("became-law").includes(stage);

/**
 * Where most bills are, to follow a sentence on the bill's own stage. "Most" is said only of more
 * than half of all bills, with those still waiting to be loaded among them.
 */
function mostSentence(stage: DisplayStage, counts: ScaleCount[]): string {
  const total = sumOf(counts, "count");
  const most = counts.find(
    (each) => isStage(each.stage) && each.count > total / 2,
  );
  if (!most) return "";
  return most.stage === stage
    ? " That is more than half."
    : ` Most, ${formatCount(most.count)}, are at the stage “${stageLabel(most.stage)}”.`;
}

/**
 * How many bills are at the same stage. Null for a bill at no stage, or left unfinished. The count
 * has measures of every type, so the stage has the label that the site uses for all of them.
 */
export function stageFact(
  label: string,
  { congress, stage }: { congress: number; stage: DisplayStage },
  counts: ScaleCount[],
): Fact | null {
  const here = counts.find((each) => each.stage === stage);
  // How many became law is a fact of its own, below.
  if (!here || !isSetAgainstOthers(stage) || isLaw(stage)) return null;
  const where = `of the ${formatCount(sumOf(counts, "count"))} ${counted} in the ${ordinal(congress)} Congress`;
  const at = `at the stage “${stageLabel(stage)}”`;
  const first =
    here.count === 1
      ? `${where} is ${at}: ${label}.`
      : `${where} are ${at}, and ${label} is one of them.`;
  return {
    figure: formatCount(here.count),
    text: `${first}${mostSentence(stage, counts)}`,
  };
}

/** How many bills became law out of all. Null when a zero could be a law that is not loaded yet. */
export function lawsFact(
  congress: number,
  stage: DisplayStage,
  counts: ScaleCount[],
): (Fact & { share: number }) | null {
  const total = sumOf(counts, "count");
  const laws = sumOf(
    counts.filter((each) => isLaw(each.stage)),
    "count",
  );
  const isLoading = counts.some((each) => each.stage === "not-loaded");
  if (total === 0 || (laws === 0 && isLoading)) return null;
  return {
    figure: `${formatCount(laws)} of ${formatCount(total)}`,
    text: `${counted} in the ${ordinal(congress)} Congress ${laws === 1 ? "has" : "have"} become law.${isLaw(stage) ? mostSentence(stage, counts) : ""}`,
    share: (100 * laws) / total,
  };
}

/** What the page sets a bill against. Null when the chapter is left out. */
export function scaleFacts(
  label: string,
  bill: { congress: number; stage: DisplayStage },
  counts: ScaleCount[],
): {
  atStage: ReturnType<typeof stageFact>;
  laws: ReturnType<typeof lawsFact>;
} | null {
  if (!isSetAgainstOthers(bill.stage)) return null;
  const atStage = stageFact(label, bill, counts);
  const laws = lawsFact(bill.congress, bill.stage, counts);
  return atStage || laws ? { atStage, laws } : null;
}

/** One dot for each bill up to this many. Above it, one for every ten. */
const mostDots = 400;

export type DotGroup = {
  kind: "here" | "committee" | "law" | "other";
  label: string;
  count: number;
  dots: number;
};

/**
 * The bills of one topic as a field of dots, in groups by stage. A group that has bills has at least
 * one dot. The bill's own group comes first, so that its first dot can stand for the bill.
 */
export function dotField(
  stage: DisplayStage,
  counts: ScaleCount[],
): { each: 1 | 10; total: number; groups: DotGroup[] } {
  const total = sumOf(counts, "sameTopic");
  const each = total > mostDots ? 10 : 1;
  const group = (
    kind: DotGroup["kind"],
    label: string,
    has: (stage: DisplayStage) => boolean,
  ): DotGroup => {
    const count = sumOf(
      counts.filter((row) => has(row.stage)),
      "sameTopic",
    );
    return { kind, label, count, dots: Math.ceil(count / each) };
  };
  const isElsewhere = (other: DisplayStage) => other !== stage;
  const isOtherLaw = (other: DisplayStage) =>
    isElsewhere(other) && isLaw(other);
  const isInCommittee = (other: DisplayStage) =>
    isElsewhere(other) && other === "in-committee";
  const groups = [
    group("here", stageLabel(stage), (other) => other === stage),
    group("committee", stageLabel("in-committee"), isInCommittee),
    group(
      "other",
      "At another stage or at none",
      (other) =>
        isElsewhere(other) && !isOtherLaw(other) && !isInCommittee(other),
    ),
    group("law", stageLabel("law"), isOtherLaw),
  ];
  return { each, total, groups: groups.filter(({ count }) => count > 0) };
}

/** What one dot stands for, and which of them is the bill's. */
export function dotSentence(each: 1 | 10, label: string): string {
  return each === 1
    ? `One dot is one bill. The one with a ring is ${label}.`
    : `One dot is ten bills, or what is left of ten. ${label} is in the one with a ring.`;
}
