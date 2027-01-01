import type { BillStage, BillType, Chamber } from "../db/schema";

// The rules are described in docs/wiki/data-model.md, under "Bill stages". Five-digit and
// four-digit action codes are the Library of Congress's. Codes that start with H or E are
// the House's and the ones for the president. The Senate's own records have no code.
//
// A pattern for a vote, or for a reply to the other chamber, matches only wording seen in
// recorded actions, most of them from the 116th to the 119th Congresses. It is anchored so
// that a mention of an event is not taken for the event. Unfamiliar wording never settles
// a stage.

export interface StageInput {
  type: BillType;
  title: string;
  /** Newest first, the order in which the API lists them. */
  actions: {
    actionDate: string;
    /** Null on some introductions, which the rules then read as an action that says nothing. */
    text: string | null;
    type: string | null;
    actionCode: string | null;
    sourceSystemCode: number | null;
  }[];
  laws: { type: string; number: string }[];
  congressEnded: boolean;
}

type Action = StageInput["actions"][number] & { text: string };

/** Whether the versions the two chambers passed are the same, as far as the record says. */
type Versions = "same" | "different" | "unknown";

type BillEvent =
  | { kind: "passed"; chamber: Chamber; versions: Versions }
  | { kind: "failed"; chamber: Chamber }
  | { kind: "passage-undone"; chamber: Chamber }
  | { kind: "failure-undone"; chamber: Chamber }
  | { kind: "versions"; versions: Versions }
  | { kind: "report-filed" }
  | { kind: "conference-report"; chamber: Chamber }
  | { kind: "conference-report-undone"; chamber: Chamber }
  | {
      kind: "president";
      stage: "to-president" | "law" | "vetoed" | "pocket-vetoed";
    }
  | { kind: "override"; chamber: Chamber };

/** What passing a bill the Senate had already passed says about the two versions. */
function versionsAfterHousePassage(text: string): Versions {
  const motion = text.replace(
    /^(Passed\/agreed to in|Passed|Agreed to in) House:?\s+/,
    "",
  );
  if (/^On [^.(]*, as amended\b/.test(motion)) return "different";
  // That a motion without ", as amended" means the same text is observed, not documented.
  // For "agreeing to the resolution" it rests on the 15 Senate concurrent resolutions the
  // House agreed to in the 118th and 119th: none came back to the Senate as amended.
  if (
    /^On (motion to suspend the rules and (pass|agree to) the (bill|resolution)|agreeing to the resolution) Agreed to\b/.test(
      motion,
    )
  ) {
    return "same";
  }
  // "On passage Passed" is used for a changed bill and an unchanged one alike.
  return "unknown";
}

/** What passing a bill the House had already passed says about the two versions. */
function versionsAfterSenatePassage(text: string): Versions {
  if (
    /\bwith (an amendment|amendments)\b|\bamendment to the title\b|\bamended preamble\b/i.test(
      text,
    )
  ) {
    return "different";
  }
  return /\bwithout amendment( and with a preamble)? by\b/.test(text)
    ? "same"
    : "unknown";
}

// A chamber accepting the other's version in full.
const acceptances = [
  /^On motion (that )?the House (suspend the rules and )?agree to the Senate amendments?( to the House amendment)?( to the Senate amendment)? Agreed to\b/,
  /^On motion that the House suspend the rules and recede from the House amendment to the Senate amendment to H\.R\. \d+, and concur in the Senate amendment Agreed to\b/,
  /^Pursuant to the provisions of H\. ?Res\. \d+,? (the )?House agreed to (the )?Senate amendments?( to House amendment)?\.?( ?\(|$)/,
  /^Senate agreed(,( under the order of [\d/]+,)? having achieved 60 votes in the affirmative,)? to (the )?House amendments?( and amendment to the title)?( to (the )?Senate amendment)?( to (H\.R\.|S\.) ?\d+)?(, under the order of [\d/]+,( having achieved 60 votes in the affirmative,?)?)? by\b/i,
  // Recorded from the 110th to the 113th, such as S. 2371 of the 110th.
  /^Senate concurred in (the )?House amendments?( \(text and title\))?( to (the )?Senate (bill|amendment)| to (H\.R\.|S\.) ?\d+)?( by)? (Unanimous Consent|Yea-Nay Vote|Voice Vote)\b/i,
];

// A chamber changing the other's version again, or refusing it.
const refusals = [
  /^On motion that the House agree with an amendment to the Senate amendment Agreed to\b/,
  // "Portion of" is from H.R. 133 of the 116th, which the House took up in parts.
  /^On motion to (agree|concur) in (the )?Senate amendments? with (an |portion of )?amendment\b.* Agreed to\b/,
  /^(Pursuant to the provisions of H\. ?Res\. \d+, the )?House agreed to (the )?Senate amendments? with (an )?amendments?\b/,
  /^On motion that the House disagree to the Senate amendments?, and (request|agree to) a conference Agreed to\b/,
  /^On motion that the House insist upon its amendment, and request a conference Agreed to\b/,
  /^Senate disagreed to the amendment of the House\b/,
  /^Senate concurred in the House amendment( to (the )?Senate amendment( SA \d+)?)?( to (H\.R\.|S\.) ?\d+)? with an amendment\b/,
];

/** Reads a chamber's action on the other chamber's changes. */
function versionsAfterReply(text: string): BillEvent | null {
  const reply = text.replace(
    /^Resolving differences -- (House|Senate) actions: /,
    "",
  );
  // A motion that failed changes nothing, and neither does a motion about how a conference
  // is run. "Close portions" is from H.R. 6395 of the 116th and H.R. 2670 of the 118th.
  if (
    /^On motion .*\bFailed by\b|^On motion (that the House instruct conferees|to close portions of the conference) /.test(
      reply,
    )
  ) {
    return null;
  }
  if (acceptances.some((pattern) => pattern.test(reply))) {
    return { kind: "versions", versions: "same" };
  }
  const refused = refusals.some((pattern) => pattern.test(reply));
  return { kind: "versions", versions: refused ? "different" : "unknown" };
}

function passed(chamber: Chamber, text: string): BillEvent {
  const versions =
    chamber === "house"
      ? versionsAfterHousePassage(text)
      : versionsAfterSenatePassage(text);
  return { kind: "passed", chamber, versions };
}

function readCoded(code: string, text: string): BillEvent | null {
  switch (code) {
    case "8000":
      return passed("house", text);
    case "17000":
      return passed("senate", text);
    case "9000":
      return { kind: "failed", chamber: "house" };
    case "18000":
      return { kind: "failed", chamber: "senate" };
    // The House records a vote on passage under these codes whether it passed or failed.
    case "H37100":
    case "H37300": {
      const result =
        /^On (passage|agreeing to the resolution|motion to suspend the rules and (pass|agree to)( the (bill|resolution))?)(, as amended)? (Passed|Agreed to|Failed)\b/.exec(
          text,
        )?.[6];
      if (result === undefined) return null;
      return result === "Failed"
        ? { kind: "failed", chamber: "house" }
        : passed("house", text);
    }
    // The record does not name the vote being reconsidered, so this counts only while a
    // failed vote on the bill stands.
    case "H36610":
    case "H38310":
      return /^On motion to reconsider( the vote)? Agreed to\b/.test(text)
        ? { kind: "failure-undone", chamber: "house" }
        : null;
    // From H.J. Res. 28 of the 116th. "Proceedings on H.R. 397 are considered vacated" is
    // different: it withdraws a demand for a recorded vote.
    case "H8D000":
      return /^VITIATION OF EARLIER PROCEEDINGS - .* to vacate proceedings by which [^,]* was passed,.*Agreed to without objection\.$/.test(
        text,
      )
        ? { kind: "passage-undone", chamber: "house" }
        : null;
    case "19500":
    case "20500":
    case "H41610":
      return versionsAfterReply(text);
    case "20900":
    case "H25200":
      return { kind: "report-filed" };
    case "21000":
      return { kind: "conference-report", chamber: "house" };
    case "23000":
      return { kind: "conference-report", chamber: "senate" };
    case "28000":
    case "E20000":
      return { kind: "president", stage: "to-president" };
    case "30000":
      return { kind: "president", stage: "pocket-vetoed" };
    case "31000":
      return { kind: "president", stage: "vetoed" };
    case "32000":
      return { kind: "override", chamber: "house" };
    case "34000":
      return { kind: "override", chamber: "senate" };
    case "36000": // public law
    case "41000": // private law
    case "E40000":
      return { kind: "president", stage: "law" };
    // One code covers everything the president can do with a bill.
    case "E30000":
      if (/^Pocket Vetoed by President\b/.test(text)) {
        return { kind: "president", stage: "pocket-vetoed" };
      }
      if (/^Vetoed by President\b/.test(text)) {
        return { kind: "president", stage: "vetoed" };
      }
      return /^Signed by President\b|^Sent to Archivist of the United States unsigned\b/.test(
        text,
      )
        ? { kind: "president", stage: "law" }
        : null;
    default:
      return null;
  }
}

/** Reads the Senate's own records, which have neither an action code nor a source code. */
function readSenate(text: string): BillEvent | null {
  if (/^Senate vitiated previous passage\b/.test(text)) {
    return { kind: "passage-undone", chamber: "senate" };
  }
  // From S. 3084 of the 116th, where the action was accepting the House's version.
  if (/^Senate vitiated previous actions?\b/.test(text)) {
    return { kind: "versions", versions: "unknown" };
  }
  // From H.R. 889 of the 109th.
  if (
    /^Senate vitiated previous adoption of the conference report\b/.test(text)
  ) {
    return { kind: "conference-report-undone", chamber: "senate" };
  }
  if (
    /^Message on House action received in Senate and at desk: House amendments? to Senate bill\b/.test(
      text,
    ) ||
    /^Senate (insists on its amendment|disagrees to the amendment of the House|disagreed to House amendments?)\b/.test(
      text,
    )
  ) {
    return { kind: "versions", versions: "different" };
  }
  if (/^Passed Senate over veto\b/.test(text)) {
    return { kind: "override", chamber: "senate" };
  }
  if (
    /^(Failed|(Upon reconsideration, under|Under) the order of [\d/]+, (not having|having not) achieved 60 votes in the affirmative,( H\.R\. \d+)? failed) of passage in Senate by\b/.test(
      text,
    )
  ) {
    return { kind: "failed", chamber: "senate" };
  }
  if (
    /^Motion by Senator [^.]+ to reconsider the vote by which .+ failed of passage( \(Record Vote No\. \d+\))? agreed to in Senate by\b/.test(
      text,
    )
  ) {
    return { kind: "failure-undone", chamber: "senate" };
  }
  if (
    /^(Passed Senate|Resolution agreed to in Senate)\b|^(Introduced|Received) in the Senate, read twice, considered, read the third time, and passed\b|^(Received|Submitted) in the Senate, considered, and agreed to\b/.test(
      text,
    )
  ) {
    return passed("senate", text);
  }
  if (/^Senate (agreed|concurred)\b.*\bHouse amendments?\b/i.test(text)) {
    return versionsAfterReply(text);
  }
  if (/^Senate agreed to conference report\b/.test(text)) {
    return { kind: "conference-report", chamber: "senate" };
  }
  return null;
}

function readEvent({
  text,
  actionCode,
  sourceSystemCode,
}: Action): BillEvent | null {
  if (actionCode !== null) return readCoded(actionCode, text);
  return sourceSystemCode === null ? readSenate(text) : null;
}

const introductionCodes = new Set([
  "1000",
  "1025",
  "10000",
  "10025",
  "Intro-H",
  "Intro-S",
  "B00100", // a sponsor's remarks, which do not move the bill
]);

/** The stage of a bill that no chamber has voted on, after one more action. */
function stageBeforeVote(
  current: BillStage | null,
  action: Action,
): BillStage | null {
  const { type, text, actionCode, sourceSystemCode } = action;
  if (
    introductionCodes.has(actionCode ?? "") ||
    /^(Introduced|Submitted) in (House|Senate)$/.test(text)
  ) {
    return current;
  }
  const isInCommittee =
    (type === "IntroReferral" && /\breferred\b.*\bto the\b/i.test(text)) ||
    // Source 1 is the House committees' own records.
    (type === "Committee" &&
      (sourceSystemCode === 1 ||
        (actionCode === null &&
          /\b(Ordered to be reported|Hearings held)\b/.test(text))));
  // Anything else, such as a committee's report or a place on the calendar, means the
  // bill has left committee or did something these rules do not cover.
  return isInCommittee ? "in-committee" : null;
}

/**
 * A joint resolution that proposes a constitutional amendment. Titles vary: "Proposing an
 * amendment", "proposing amendments", "Proposing a balanced budget amendment".
 */
export function isConstitutionalAmendment(
  type: BillType,
  title: string,
): boolean {
  return (
    (type === "hjres" || type === "sjres") &&
    /\bproposing (\S+ ){0,4}amendments? to the constitution\b/i.test(title)
  );
}

/**
 * Reads the actions from oldest to newest and returns what stands after the last one. The
 * stage and the milestone dates both come from this, so they follow the same rules.
 */
function readActions({ type, actions }: Pick<StageInput, "type" | "actions">) {
  const firstChamber: Chamber = type.startsWith("h") ? "house" : "senate";
  // Reading an event a second time changes nothing below, which is how an event that two
  // systems recorded counts once.
  const passedIn = new Map<Chamber, string>(); // with the day of the latest passage
  const conferenceIn = new Set<Chamber>();
  const overriddenIn = new Set<Chamber>();
  const failedOn = new Map<Chamber, string>(); // the latest failed vote that stands
  let overriddenOn: string | null = null;
  let lawOn: string | null = null;
  let versions: Versions = "unknown";
  let failedIn: Chamber | null = null;
  let withPresident: BillStage | null = null;
  let beforeVote: BillStage | null = "introduced";

  for (const received of actions.toReversed()) {
    const action = { ...received, text: received.text ?? "" };
    const event = readEvent(action);
    switch (event?.kind) {
      case "passed":
        // Only the second chamber's wording compares the two versions. The first chamber
        // passing the bill again on a later day may be accepting the second's changes, as
        // the House did with H.R. 5641 of the 117th, and the wording does not say.
        if (event.chamber !== firstChamber) {
          versions = event.versions;
        } else if (
          passedIn.size === 2 &&
          passedIn.get(event.chamber) !== action.actionDate
        ) {
          versions = "unknown";
        }
        passedIn.set(event.chamber, action.actionDate);
        failedIn = null;
        failedOn.delete(event.chamber);
        break;
      case "failed":
        failedIn = event.chamber;
        failedOn.set(event.chamber, action.actionDate);
        break;
      case "failure-undone":
        failedOn.delete(event.chamber);
        // The bill is back where it was before the vote, with a new vote to come.
        if (failedIn === event.chamber) {
          failedIn = null;
          beforeVote = null;
        }
        break;
      case "passage-undone":
        passedIn.delete(event.chamber);
        beforeVote = null;
        break;
      case "versions":
        versions = event.versions;
        // What one chamber agreed to in a conference report is no longer on offer.
        conferenceIn.clear();
        break;
      case "report-filed":
        conferenceIn.clear();
        break;
      case "conference-report":
        conferenceIn.add(event.chamber);
        if (conferenceIn.size === 2) versions = "same";
        break;
      case "conference-report-undone":
        conferenceIn.delete(event.chamber);
        versions = "unknown";
        break;
      case "president":
        withPresident = event.stage;
        // The signing and the law's number are separate records, and the first one counts.
        // A later presentment does not clear it, because `laws` can still make this a law.
        if (event.stage === "law") lawOn ??= action.actionDate;
        break;
      case "override":
        overriddenIn.add(event.chamber);
        if (overriddenIn.size === 2) overriddenOn ??= action.actionDate;
        break;
      default:
        beforeVote = stageBeforeVote(beforeVote, action);
    }
  }

  return {
    passedIn,
    failedIn,
    failedOn,
    overriddenIn,
    overriddenOn,
    withPresident,
    lawOn,
    versions,
    beforeVote,
  };
}

/**
 * Returns null when the actions do not settle the stage; the page then shows the latest
 * action verbatim. Once the Congress has ended an unfinished bill is "died" instead, with
 * one exception: a bill that both chambers passed, when the record does not say whether in
 * the same text, stays null because it may still reach the president.
 */
export function deriveStage(input: StageInput): BillStage | null {
  const { type } = input;
  const isAmendment = isConstitutionalAmendment(type, input.title);
  const isSimple = type === "hres" || type === "sres";
  const isConcurrent = type === "hconres" || type === "sconres";
  const canBecomeLaw = !isAmendment && !isSimple && !isConcurrent;
  const {
    passedIn,
    failedIn,
    overriddenIn,
    withPresident,
    versions,
    beforeVote,
  } = readActions(input);

  // These two hold whatever the title says, because the title rule can be wrong.
  if (overriddenIn.size === 2) return "veto-overridden";
  if (input.laws.length > 0) return "law";
  if (canBecomeLaw && withPresident !== null) return withPresident;
  if (failedIn !== null) return `failed-${failedIn}`;
  if (isSimple && passedIn.size > 0) return "agreed-to";
  if (passedIn.size === 2) {
    // Both chambers passed the bill, so without knowing more we cannot say it died.
    if (versions === "unknown") return null;
    if (versions === "same") {
      if (isAmendment) return "sent-to-states";
      return isConcurrent ? "agreed-to" : "passed-both";
    }
  }

  if (input.congressEnded) return "died";
  if (passedIn.size === 2) return "chambers-disagree";
  if (passedIn.has("house")) return "passed-house";
  if (passedIn.has("senate")) return "passed-senate";
  return beforeVote;
}

/**
 * The days on which the bill was last sent to the president and last vetoed, read by the same rules
 * as the stage. They are not stored, and a page shows one only at a step that the stage reached.
 */
export function presidentDates(actions: StageInput["actions"]): {
  sentOn: string | null;
  vetoedOn: string | null;
} {
  const dayOf = (...stages: BillStage[]) =>
    actions.find((action) => {
      const event = readEvent({ ...action, text: action.text ?? "" });
      return event?.kind === "president" && stages.includes(event.stage);
    })?.actionDate ?? null;
  return {
    sentOn: dayOf("to-president"),
    vetoedOn: dayOf("vetoed", "pocket-vetoed"),
  };
}

/**
 * Raise this when anything that can change a date changes: `billMilestones`, `deriveStage`,
 * `readActions`, `readEvent`, or a pattern they use. The next ingest then fills every stored
 * bill again. Without that, the bills already stored keep their old dates.
 */
export const MILESTONES_VERSION = 1;

/**
 * The dates of the events that stand, as docs/wiki/data-model.md describes under "Milestone
 * dates". Each is null when there is none.
 */
export function billMilestones(bill: Omit<StageInput, "congressEnded">) {
  const { passedIn, failedOn, overriddenOn, lawOn } = readActions(bill);
  // The end of a Congress never makes a law or undoes one, so either value would do.
  const stage = deriveStage({ ...bill, congressEnded: false });
  let becameLawOn: string | null = null;
  if (stage === "veto-overridden") becameLawOn = overriddenOn;
  // Still null if only the list of laws says so, because the list has no dates.
  else if (stage === "law") becameLawOn = lawOn;
  return {
    passedHouseOn: passedIn.get("house") ?? null,
    passedSenateOn: passedIn.get("senate") ?? null,
    becameLawOn,
    failedHouseOn: failedOn.get("house") ?? null,
    failedSenateOn: failedOn.get("senate") ?? null,
  };
}
