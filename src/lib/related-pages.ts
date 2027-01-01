import type { BillsList } from "./bills-list";
import { billsPath } from "./bills-list";
import type { Congresses } from "./congress-param";
import { type PageLink, pageLinks } from "./next-pages";
import { partyBillsPath } from "./party-bills";
import { uncountedKinds } from "./party-votes";
import { membersVotesPath, partyVotesPath, votesPath } from "./site";

// The pages that show the same records in different ways. The line across the top of each of them
// takes its addresses from here, which keep the filters, and the home page links to all but the
// lists.

export type RelatedPage = PageLink;

/** The pages about the bills of a Congress. Only the topics have no filter by type. */
export function billPages(
  { congress, type }: Pick<BillsList, "congress" | "type">,
  shown: Congresses,
): [list: RelatedPage, topics: RelatedPage, parties: RelatedPage] {
  const { bills, topics, partyBills } = pageLinks(shown);
  return [
    { ...bills, label: "List of bills", href: billsPath({ congress, type }) },
    topics,
    { ...partyBills, href: partyBillsPath({ congress, type }) },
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
  const { votes, partyVotes, memberVotes } = pageLinks(congress);
  return [
    {
      ...votes,
      label: "List of votes",
      href: votesPath({ congress, chamber, kind }),
    },
    {
      ...partyVotes,
      href: partyVotesPath({
        congress,
        chamber,
        kind: kind && uncountedKinds.includes(kind) ? undefined : kind,
      }),
    },
    {
      ...memberVotes,
      href: membersVotesPath({ congress, chamber }),
    },
  ];
}
