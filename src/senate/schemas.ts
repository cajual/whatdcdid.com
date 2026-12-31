import { z } from "zod";
import { memberId } from "../congress/schemas";
import { castOf, VoteError } from "../congress/vote-rules";
import { countCasts, type StoredVote } from "../congress/votes";
import { billTypes } from "../db/schema";

// The Senate's XML files about roll-call votes. docs/wiki/integration-votes.md describes
// them. The client in ./client.ts has already turned each file into an object: an element's
// text is a string without the space around it, and an empty element is an empty string.

const filesRoot = "https://www.senate.gov/legislative";

export const memberDataUrl = `${filesRoot}/LIS_MEMBER/cvc_member_data.xml`;

export function menuUrl(congress: number, session: number): string {
  return `${filesRoot}/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
}

/** The address of a vote without its extension: .xml is the file, and .htm the page. */
function voteAddress(congress: number, session: number, number: number) {
  const digits = String(number).padStart(5, "0");
  return `${filesRoot}/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${digits}`;
}

export function voteFileUrl(congress: number, session: number, number: number) {
  return `${voteAddress(congress, session, number)}.xml`;
}

const wholeNumber = z.string().regex(/^\d+$/).transform(Number);
/** An empty element counts as 0. */
const count = z.string().regex(/^\d*$/).transform(Number);
const optionalText = z.string().default("");

/** The question, which in a vote on an amendment names it in an element inside the text. */
const question = z
  .union([
    z.string(),
    z
      .object({ "#text": optionalText, measure: optionalText })
      .transform((parts) => `${parts["#text"]} ${parts.measure}`.trim()),
  ])
  .default("");

/** What a list element holds: its items, or an empty string if it has none. */
function itemsOf<Name extends string, Item extends z.ZodType>(
  name: Name,
  item: Item,
) {
  const list: z.ZodType<z.output<Item>[]> = z.array(item);
  return z.union([
    z.literal("").transform((): z.output<Item>[] => []),
    z
      .record(z.string(), z.unknown())
      .transform((element) => element[name])
      .pipe(list),
  ]);
}

/** An element that a file can repeat, leave empty, or leave out. The empty ones are dropped. */
function orNone<Item extends z.ZodType>(item: Item) {
  return z
    .array(z.union([z.literal("").transform(() => null), item]))
    .default([])
    .transform((elements) => elements.filter((element) => element !== null));
}

const matter = z.object({
  issue: optionalText,
  question,
  result: optionalText,
});

const menuEntry = z
  .object({
    vote_number: wholeNumber.pipe(z.int().positive()),
    vote_date: z.string(),
    issue: optionalText,
    question,
    result: optionalText,
    vote_tally: z.object({ yeas: z.string(), nays: z.string() }),
    // One vote on many nominations ("en bloc"). They are listed here instead of in the three
    // fields above.
    en_bloc: itemsOf("matter", matter).optional(),
  })
  .transform((entry) => ({
    number: entry.vote_number,
    listStamp: [
      entry.vote_number,
      entry.vote_date,
      entry.issue,
      entry.question,
      entry.result,
      entry.vote_tally.yeas,
      entry.vote_tally.nays,
      ...(entry.en_bloc ?? []).flatMap((item) => [
        item.issue,
        item.question,
        item.result,
      ]),
    ].join("|"),
  }));

/** The votes of a session. A malformed entry is null, so that it costs one vote only. */
export const senateMenu = z
  .object({
    vote_summary: z.object({
      congress: wholeNumber,
      session: wholeNumber,
      votes: itemsOf(
        "vote",
        z
          .unknown()
          .transform((entry) => menuEntry.safeParse(entry).data ?? null),
      ),
    }),
  })
  .transform(({ vote_summary: { congress, session, votes } }) => ({
    congress,
    session,
    items: votes.map((entry) => entry && { congress, session, ...entry }),
  }));

export type SenateMenuItem = NonNullable<
  z.infer<typeof senateMenu>["items"][number]
>;

/** The Senate's own ID for a senator, such as "S428". */
export const lisIdPattern = /^\w+$/;

const senator = z.object({
  "@_lis_member_id": z.string().regex(lisIdPattern),
  bioguideId: memberId,
});

/**
 * The Bioguide ID for each of the Senate's own IDs. A senator without both is left out, as
 * one who has just taken office may be.
 */
export const senateMembers = z
  .object({ senators: itemsOf("senator", z.unknown()) })
  .transform(
    ({ senators }): ReadonlyMap<string, string> =>
      new Map(
        senators.flatMap((entry) => {
          const { data } = senator.safeParse(entry);
          return data ? [[data["@_lis_member_id"], data.bioguideId]] : [];
        }),
      ),
  )
  .refine((members) => members.size > 0, "no senator has both IDs");

export const senateVoteFile = z
  .object({
    roll_call_vote: z.object({
      congress: wholeNumber,
      session: wholeNumber,
      vote_number: wholeNumber,
      vote_date: z.string(),
      vote_question_text: question,
      question,
      vote_title: optionalText,
      majority_requirement: optionalText,
      vote_result: optionalText,
      // A vote on many nominations has one of each for every nomination.
      document: orNone(
        z.object({
          document_congress: optionalText,
          document_type: optionalText,
          document_number: optionalText,
          document_title: optionalText,
        }),
      ),
      amendment: orNone(
        z.object({
          amendment_number: optionalText,
          amendment_to_document_number: optionalText,
        }),
      ),
      count: z.object({
        yeas: count,
        nays: count,
        present: count,
        absent: count,
      }),
      tie_breaker: z
        .union([
          z.literal("").transform(() => null),
          z.object({ by_whom: optionalText, tie_breaker_vote: optionalText }),
        ])
        .default(null),
      members: itemsOf(
        "member",
        z.object({
          first_name: z.string(),
          last_name: z.string(),
          party: z.string(),
          state: z.string(),
          // Only this element is known to have attributes, on the cast of a live pair.
          vote_cast: z.union([
            z.string(),
            z
              .object({ "#text": z.string() })
              .transform((cast) => cast["#text"]),
          ]),
          // Checked against the pattern when it is used, because a vote is complete without it.
          lis_member_id: optionalText,
        }),
      ),
    }),
  })
  .transform(({ roll_call_vote: { vote_number, ...vote } }) => ({
    ...vote,
    number: vote_number,
  }));

export type SenateVoteFile = z.infer<typeof senateVoteFile>;

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The day in "December 20, 2026,  03:01 AM", as 2026-12-20. */
function readDay(voteDate: string): string {
  const [, month = "", day = "", year] =
    /^([A-Z][a-z]+)\s+(\d{1,2}),\s+(\d{4}),\s+\d{1,2}:\d{2}\s+[AP]M$/.exec(
      voteDate,
    ) ?? [];
  const monthNumber = String(months.indexOf(month) + 1).padStart(2, "0");
  const date = `${year}-${monthNumber}-${day.padStart(2, "0")}`;
  // Month 00 and February 30 fail here.
  if (!z.iso.date().safeParse(date).success) {
    throw new VoteError("the date is not in the usual form");
  }
  return date;
}

/** The bill with this type, as the Senate writes it, and number, or null if it is not one. */
function readBill(
  congress: string,
  typeText: string,
  number: string,
): StoredVote["bill"] {
  const type = billTypes.find(
    (billType) => billType === typeText.replaceAll(".", "").toLowerCase(),
  );
  const isNumber = (text: string) => /^[1-9]\d*$/.test(text);
  if (!type || !isNumber(congress) || !isNumber(number)) return null;
  return { congress: Number(congress), type, number: Number(number) };
}

/** The type and number in text such as "S.Con.Res. 33", or null if it has another form. */
function splitBillName(text: string): { type: string; number: string } | null {
  // The longest name of a bill is far shorter. The parts of the pattern share no character,
  // so it cannot try one text in many ways.
  if (text.length > 50) return null;
  const [, type, number] = /^([^\d\s]+)\s*(\d+)$/.exec(text) ?? [];
  return type && number ? { type, number } : null;
}

/** The bill voted on, or the one that the amendment voted on would change. */
function billOf(
  document: SenateVoteFile["document"][number] | null,
  amendment: SenateVoteFile["amendment"][number] | null,
): StoredVote["bill"] {
  if (document === null) return null;
  const { document_congress, document_type, document_number } = document;
  const amended = splitBillName(amendment?.amendment_to_document_number ?? "");
  return (
    readBill(document_congress, document_type, document_number) ??
    (amended && readBill(document_congress, amended.type, amended.number))
  );
}

/** The one element of the list. A vote on many nominations is on no single one of them. */
function only<Element>(elements: Element[]): Element | null {
  return elements.length === 1 ? (elements[0] ?? null) : null;
}

function readTieBreaker(
  element: SenateVoteFile["tie_breaker"],
): StoredVote["tieBreaker"] {
  if (element === null || element.by_whom === "") return null;
  const { by_whom, tie_breaker_vote } = element;
  if (tie_breaker_vote === "") {
    throw new VoteError("the tie-breaking vote is not given");
  }
  return { by: by_whom, cast: tie_breaker_vote };
}

type FileMember = SenateVoteFile["members"][number];

/**
 * The vote as it is stored. `findBioguideId` gives a senator's Bioguide ID, or null if it is
 * not known. Throws a VoteError if the file is incomplete or holds something unexpected.
 */
export function senateVote(
  item: SenateMenuItem,
  file: SenateVoteFile,
  findBioguideId: (member: FileMember) => string | null,
): StoredVote {
  const { congress, session, number } = file;
  // The long form also names the bill, or every one of many nominations.
  const asked = file.question || file.vote_question_text;
  if (asked === "") throw new VoteError("the question is missing");
  if (file.vote_result === "") throw new VoteError("the result is missing");

  const positions = file.members.map((member) => ({
    bioguideId: findBioguideId(member),
    name: `${member.first_name} ${member.last_name}`,
    party: member.party,
    state: member.state,
    cast: castOf(member.vote_cast),
    castText: member.vote_cast,
  }));
  if (positions.length === 0) throw new VoteError("no member's vote is given");
  const { yeas, nays, present, notVoting } = countCasts(positions);
  if (
    yeas !== file.count.yeas ||
    nays !== file.count.nays ||
    present !== file.count.present ||
    notVoting !== file.count.absent
  ) {
    throw new VoteError("the positions do not add up to the file's counts");
  }

  const document = only(file.document);
  const amendment = only(file.amendment);
  return {
    congress,
    chamber: "senate",
    session,
    number,
    votedOn: readDay(file.vote_date),
    // The file gives Washington's time without its offset, and we do not guess one.
    votedAt: null,
    question: asked,
    voteType: null,
    resultText: file.vote_result,
    requirement: file.majority_requirement || null,
    bill: billOf(document, amendment),
    amendment: amendment?.amendment_number || null,
    subject: file.vote_title || document?.document_title || null,
    tieBreaker: readTieBreaker(file.tie_breaker),
    sourceUrl: `${voteAddress(congress, session, number)}.htm`,
    listStamp: item.listStamp,
    positions,
  };
}
