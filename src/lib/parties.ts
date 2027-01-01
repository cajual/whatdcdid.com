// How the marks of a party are ordered, coloured, and named, in the bars and in the seat charts.

/** `party` is what a member of it is called, or null for members whose party is not known. */
export type PartyCount = { party: string | null; count: number };

/** By name, so that the order says nothing about the counts. Those with no known party last. */
export function partiesInNameOrder(counts: PartyCount[]): PartyCount[] {
  return counts.toSorted((a, b) => {
    if (a.party === null || b.party === null) {
      return Number(a.party === null) - Number(b.party === null);
    }
    return a.party.localeCompare(b.party, "en-US");
  });
}

const lettersToNames: Record<string, string> = {
  D: "Democrat",
  I: "Independent",
  R: "Republican",
};

/** The parties that the bills list can be filtered by, by name. */
export const partyLetters = ["D", "I", "R"] as const;

export type SponsorParty = (typeof partyLetters)[number];

/** What a member with this letter in a vote's record is called. A letter we do not know stays. */
export function partyOfLetter(letter: string): string {
  return lettersToNames[letter] ?? letter;
}

/**
 * The filter for the members of a party, by its name and not its first letter, which two
 * parties can share. Null for a party the bills list has no filter for.
 */
export function sponsorPartyOf(party: string | null): SponsorParty | null {
  return partyLetters.find((letter) => partyOfLetter(letter) === party) ?? null;
}

/** What follows the count of those with this letter, such as "Democrats" after 2. */
export function letterLabel(letter: string, count: number): string {
  const party = lettersToNames[letter];
  return party ? partyLabel({ party, count }) : `listed as “${letter}”`;
}

/** A class and not a `style` attribute, which the Content-Security-Policy forbids. */
export function partyClass(party: string | null): string | undefined {
  if (party === "Democrat") return "democrat";
  if (party === "Republican") return "republican";
  return party === null ? "unknown" : undefined;
}

/** What follows a party's count, such as "Democrats" after 2. */
export function partyLabel({ party, count }: PartyCount): string {
  if (party === null) return "whose party is not known";
  return `${party}${count === 1 ? "" : "s"}`;
}
