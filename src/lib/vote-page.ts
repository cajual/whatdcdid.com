import { formatCount } from "./format";
import type { Fact } from "./home-facts";
import type { CastGroup } from "./votes";

// The two highlights of a vote's own page. Both are arithmetic on the names in the vote's record,
// by the definitions in docs/wiki/party-votes.md.

type Side = "yes" | "no";

/** How the Democrats or the Republicans voted. Null unless more than half went one way. */
function sideOf(
  groups: CastGroup[],
  letter: "D" | "R",
): { side: Side; voted: number; others: number } | null {
  const countOf = (cast: string) =>
    groups
      .find(({ key }) => key === cast)
      ?.parties.find(({ party }) => party === letter)?.count ?? 0;
  const yes = countOf("yea");
  const no = countOf("nay");
  // Also when nobody of the party voted yes or no.
  if (yes === no) return null;
  return {
    side: yes > no ? "yes" : "no",
    voted: yes + no,
    others: Math.min(yes, no),
  };
}

export interface PartyFacts {
  /** Whether this was a party-line vote, and what makes it one or not. */
  sentence: string;
  /** How many voted differently from most of their party. Null when nobody did. */
  crossed: Fact | null;
}

/** Null when either party had no side, as in an election, or when it was split in half. */
export function partyFacts(groups: CastGroup[]): PartyFacts | null {
  const democrats = sideOf(groups, "D");
  const republicans = sideOf(groups, "R");
  if (!democrats || !republicans) return null;
  const most = (party: string) =>
    `more than half of the ${party} who voted yes or no`;
  const sentence =
    democrats.side === republicans.side
      ? `This was not a party-line vote: ${most("Democrats")} voted ${democrats.side}, and so did ${most("Republicans")}.`
      : `This was a party-line vote: ${most("Democrats")} voted ${democrats.side}, and ${most("Republicans")} voted ${republicans.side}.`;
  const crossed = democrats.others + republicans.others;
  return {
    sentence,
    crossed:
      crossed === 0
        ? null
        : {
            figure: formatCount(crossed),
            text: `of the ${formatCount(democrats.voted + republicans.voted)} Democrats and Republicans who voted yes or no voted differently from more than half of those in their party.`,
          },
  };
}
