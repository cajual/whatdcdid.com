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
