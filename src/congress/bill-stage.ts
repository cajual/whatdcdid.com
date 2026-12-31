import type { BillStage, BillType } from "../db/schema";

// The rules are described in docs/wiki/data-model.md, under "Bill stages". Five-digit and
// four-digit action codes are the Library of Congress's. Codes that start with H or E are
// the House's and the ones for the president. The Senate's own records have no code.

type Chamber = "house" | "senate";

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
  | { kind: "versions"; versions: Versions }
  | { kind: "conference-report"; chamber: Chamber }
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
  return /\bwithout amendment\b/.test(text) ? "same" : "unknown";
}

/** Reads a chamber's action on the other chamber's changes. */
function versionsAfterReply(text: string): BillEvent | null {
  // These leave the disagreement as it was.
  if (/\bFailed\b|\binstruct conferees\b|\bclose portions\b/.test(text)) {
    return null;
  }
  if (/\bdisagree\b|\bwith (an |portion of )?amendments?\b/i.test(text)) {
    return { kind: "versions", versions: "different" };
  }
  const accepted =
    /\b(agreed?|concur(red)?)\b.*\b(House|Senate) amendments?\b/i.test(text);
  return { kind: "versions", versions: accepted ? "same" : "unknown" };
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
    case "H37300":
      if (/^On .*?\bFailed by\b/.test(text)) {
        return { kind: "failed", chamber: "house" };
      }
      return /^On .*?\b(Passed|Agreed to)\b/.test(text)
        ? passed("house", text)
        : null;
    case "19500":
    case "20500":
    case "H41610":
      return versionsAfterReply(text);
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
  if (
    /^Message on House action .*\bHouse amendments? to Senate bill\b/.test(text)
  ) {
    return { kind: "versions", versions: "different" };
  }
  if (/^Passed Senate over veto\b/.test(text)) {
    return { kind: "override", chamber: "senate" };
  }
  if (/\bfailed of passage in Senate by\b/i.test(text)) {
    return { kind: "failed", chamber: "senate" };
  }
  if (
    /^(Passed Senate|Resolution agreed to in Senate)\b|^(Introduced|Received|Submitted) in the Senate,.* and (passed|agreed to)\b/.test(
      text,
    )
  ) {
    return passed("senate", text);
  }
  if (/^Senate (agreed|concurred)\b.*\bHouse amendments?\b/.test(text)) {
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
function isConstitutionalAmendment({ type, title }: StageInput): boolean {
  return (
    (type === "hjres" || type === "sjres") &&
    /\bproposing (\S+ ){0,4}amendments? to the constitution\b/i.test(title)
  );
}

/**
 * Returns null when the actions do not settle the stage; the page then shows the latest
 * action verbatim. Once the Congress has ended an unfinished bill is "died" instead, with
 * one exception: a bill that both chambers passed, when the record does not say whether in
 * the same text, stays null because it may still reach the president.
 */
export function deriveStage(input: StageInput): BillStage | null {
  const { type } = input;
  const isAmendment = isConstitutionalAmendment(input);
  const isSimple = type === "hres" || type === "sres";
  const isConcurrent = type === "hconres" || type === "sconres";
  const canBecomeLaw = !isAmendment && !isSimple && !isConcurrent;

  // Reading an event a second time changes nothing below, which is how an event that two
  // systems recorded counts once.
  const passedIn = new Set<Chamber>();
  const conferenceIn = new Set<Chamber>();
  const overriddenIn = new Set<Chamber>();
  let versions: Versions = "unknown";
  let failedIn: Chamber | null = null;
  let withPresident: BillStage | null = null;
  let beforeVote: BillStage | null = "introduced";

  for (const received of input.actions.toReversed()) {
    const action = { ...received, text: received.text ?? "" };
    const event = readEvent(action);
    switch (event?.kind) {
      case "passed":
        passedIn.add(event.chamber);
        failedIn = null;
        versions = event.versions;
        break;
      case "failed":
        failedIn = event.chamber;
        break;
      case "passage-undone":
        passedIn.delete(event.chamber);
        beforeVote = null;
        break;
      case "versions":
        versions = event.versions;
        break;
      case "conference-report":
        conferenceIn.add(event.chamber);
        if (conferenceIn.size === 2) versions = "same";
        break;
      case "president":
        withPresident = event.stage;
        break;
      case "override":
        overriddenIn.add(event.chamber);
        break;
      default:
        beforeVote = stageBeforeVote(beforeVote, action);
    }
  }

  if (canBecomeLaw) {
    if (overriddenIn.size === 2) return "veto-overridden";
    if (input.laws.length > 0) return "law";
    if (withPresident !== null) return withPresident;
  }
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
