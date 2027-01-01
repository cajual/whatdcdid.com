import type { BillsList } from "./bills-list";
import { billsPath } from "./bills-list";
import { partyBillsPath } from "./party-bills";
import { uncountedKinds } from "./party-votes";
import { membersVotesPath, partyVotesPath, votesPath } from "./site";
import { topicsPath } from "./topic-pages";

// The pages that show the same records in different ways. The pages themselves link to each
// other with these, and the home page to all but the lists.

export interface RelatedPage {
  label: string;
  href: string;
}

/** The pages about the bills of a Congress. Only the topics have no filter by type. */
export function billPages({
  congress,
  type,
}: Pick<BillsList, "congress" | "type">): [
  list: RelatedPage,
  topics: RelatedPage,
  parties: RelatedPage,
] {
  return [
    { label: "List of bills", href: billsPath({ congress, type }) },
    { label: "Bills by topic", href: topicsPath(congress) },
    { label: "Bills by party", href: partyBillsPath({ congress, type }) },
  ];
}

/**
 * The pages about the votes of a Congress. The members have no filter by kind, and the page on
 * the parties would have nothing to show for a kind it never counts.
 */
export function votePages({
  congress,
  chamber,
  kind,
}: Parameters<typeof partyVotesPath>[0]): [
  list: RelatedPage,
  parties: RelatedPage,
  members: RelatedPage,
] {
  return [
    { label: "List of votes", href: votesPath({ congress, chamber, kind }) },
    {
      label: "How the parties voted",
      href: partyVotesPath({
        congress,
        chamber,
        kind: kind && uncountedKinds.includes(kind) ? undefined : kind,
      }),
    },
    {
      label: "How each member voted",
      href: membersVotesPath({ congress, chamber }),
    },
  ];
}
