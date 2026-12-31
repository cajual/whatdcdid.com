import type { MemberVoteTally } from "../queries/member-votes";
import { placeName } from "./format";
import { partyOfLetter } from "./parties";

// The columns and the order of the table of how each member voted. The rules are in
// docs/wiki/party-votes.md.

/** The columns of the table of members, by what `?sort=` calls them. */
export const memberColumns = {
  name: { label: "Name", isNumber: false },
  party: { label: "Party", isNumber: false },
  state: { label: "State", isNumber: false },
  votes: { label: "Votes", isNumber: true },
  yes: { label: "Yes", isNumber: true },
  no: { label: "No", isNumber: true },
  present: { label: "Present", isNumber: true },
  "not-voting": { label: "Did not vote", isNumber: true },
  "with-party": { label: "With own party", isNumber: true },
} as const;

export type MemberColumn = keyof typeof memberColumns;

export interface MemberSort {
  column: MemberColumn;
  descending: boolean;
}

/** `?sort=yes`, or `?sort=-yes` for the largest first. Anything else is by name. */
export function parseSort(value: string | null): MemberSort {
  const descending = value?.startsWith("-") ?? false;
  const column = (descending ? value?.slice(1) : value) ?? "";
  return Object.hasOwn(memberColumns, column)
    ? { column: column as MemberColumn, descending }
    : { column: "name", descending: false };
}

/** The order that the head of a column leads to. */
export function toggledSort(
  column: MemberColumn,
  current: MemberSort,
): MemberSort {
  return {
    column,
    descending:
      column === current.column
        ? !current.descending
        : memberColumns[column].isNumber,
  };
}

/** What a column is sorted by. The share is not rounded. */
function sortValue(
  member: MemberVoteTally,
  column: MemberColumn,
): string | number | null {
  switch (column) {
    case "party":
      return partyOfLetter(member.party);
    case "state":
      return placeName(member.state);
    case "not-voting":
      return member.notVoting;
    case "with-party":
      return member.withParty && member.withParty.part / member.withParty.whole;
    default:
      return member[column];
  }
}

const compare = (a: string | number, b: string | number) =>
  typeof a === "number" && typeof b === "number"
    ? a - b
    : String(a).localeCompare(String(b), "en-US");

/** Among equals by name, and those without a value last, whichever way the column goes. */
export function sortMembers(
  members: MemberVoteTally[],
  { column, descending }: MemberSort,
): MemberVoteTally[] {
  const byName = (a: MemberVoteTally, b: MemberVoteTally) =>
    compare(a.name, b.name) ||
    compare(a.state, b.state) ||
    compare(a.bioguideId ?? "", b.bioguideId ?? "");
  return members.toSorted((a, b) => {
    const [left, right] = [sortValue(a, column), sortValue(b, column)];
    if (left === null || right === null) {
      return Number(left === null) - Number(right === null) || byName(a, b);
    }
    return (
      (descending ? compare(right, left) : compare(left, right)) || byName(a, b)
    );
  });
}
