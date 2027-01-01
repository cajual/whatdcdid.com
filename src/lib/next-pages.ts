import type { BillType, Chamber } from "../db/schema";
import { billsPath } from "./bills-list";
import { billLabel, billPath, memberPath, placeName } from "./format";
import type { IconName } from "./icons";
import { membersPath } from "./members";
import { nominationsPath } from "./nominations";
import { partyBillsPath } from "./party-bills";
import { membersVotesPath, partyVotesPath, votesPath } from "./site";
import { topicPath, topicsPath } from "./topic-pages";
import { findTopic, type Topic } from "./topics";

// Where a reader can go from a page. Every page ends with two to four of these, and the home page
// has its own. The lines say what the page holds and no more, so they need no approval.

export interface PageLink {
  label: string;
  href: string;
  icon: IconName;
  /** One line on what the reader will find. */
  line: string;
}

/** The pages that cover a whole Congress. */
export const pageLinks = (congress: number) =>
  ({
    bills: {
      label: "All bills",
      href: billsPath({ congress }),
      icon: "bill",
      line: "Bills and resolutions, listed by their latest action.",
    },
    topics: {
      label: "Bills by topic",
      href: topicsPath(congress),
      icon: "topic",
      line: "Bills sorted by subject, from animals to water projects.",
    },
    partyBills: {
      label: "Bills by party",
      href: partyBillsPath({ congress }),
      icon: "parties",
      line: "How many bills each party's members sponsored, and how far those got.",
    },
    votes: {
      label: "Roll-call votes",
      href: votesPath({ congress }),
      icon: "vote",
      line: "Each vote and its result, the newest first.",
    },
    partyVotes: {
      label: "How the parties voted",
      href: partyVotesPath({ congress }),
      icon: "parties",
      line: "How many votes were party-line votes.",
    },
    memberVotes: {
      label: "How each member voted",
      href: membersVotesPath({ congress }),
      icon: "people",
      line: "Each member's votes, counted in one table.",
    },
    members: {
      label: "Members of Congress",
      href: membersPath({ congress }),
      icon: "people",
      line: "The members of the House and the Senate in this Congress.",
    },
    president: {
      label: "President",
      href: "/president",
      icon: "president",
      line: "The documents the president signed in this term, by month and kind.",
    },
    nominations: {
      label: "Nominations",
      href: nominationsPath({ congress }),
      icon: "agencies",
      line: "The president's nominations in this Congress, by outcome and by organization.",
    },
    money: {
      label: "Money",
      href: "/money",
      icon: "money",
      line: "The national debt, and what the government took in and paid out.",
    },
    method: {
      label: "How this works",
      href: "/methodology",
      icon: "method",
      line: "Where the facts come from, and what each number counts.",
    },
  }) satisfies Record<string, PageLink>;

type Bill = { congress: number; type: BillType; number: number };

/** From a bill: its votes, its sponsor, its topic, and every bill. */
export function afterBill({
  bill,
  sponsor,
  topic,
  votes,
}: {
  bill: Bill;
  sponsor: { bioguideId: string; name: string } | null;
  topic: Topic | null | undefined;
  votes: number;
}): PageLink[] {
  const { congress } = bill;
  const label = billLabel(bill.type, bill.number);
  const links: PageLink[] = [];
  if (votes > 0) {
    links.push({
      label: `Votes on ${label}`,
      href: votesPath({ congress, bill }),
      icon: "vote",
      line: "Every roll-call vote that names it.",
    });
  }
  if (sponsor) {
    links.push({
      label: sponsor.name,
      href: memberPath(sponsor.bioguideId),
      icon: "person",
      line: `The sponsor of ${label}: who they are, and the bills they sponsored.`,
    });
  }
  if (topic) {
    links.push({
      label: topic.label,
      href: topicPath(topic, { congress }),
      icon: "topic",
      line: "The bills with this topic.",
    });
  }
  const { bills, topics, votes: allVotes } = pageLinks(congress);
  return [...links, bills, ...(links.length === 0 ? [topics, allVotes] : [])];
}

/** From the Supreme Court: the votes on the president's nominees, the president, and the method. */
export function afterCourts(congress: number): PageLink[] {
  const { votes, president, method } = pageLinks(congress);
  return [
    {
      ...votes,
      label: "Votes on nominations",
      href: votesPath({ congress, kind: "nomination" }),
      line: "Senate votes on the people the president chose.",
    },
    president,
    method,
  ];
}

/** From a vote: the bill, the votes of that day, and the ways to see every vote. */
export function afterVote({
  congress,
  votedOn,
  chamber,
  bill,
}: {
  congress: number;
  votedOn: string;
  chamber: Chamber;
  /** One that has a page. */
  bill: Bill | null;
}): PageLink[] {
  const { votes, memberVotes } = pageLinks(congress);
  const links: PageLink[] = [
    {
      label: "Votes on the same day",
      href: votesPath({ congress, window: { from: votedOn, to: votedOn } }),
      icon: "calendar",
      line: "The roll-call votes in Congress that day.",
    },
    { ...memberVotes, href: membersVotesPath({ congress, chamber }) },
    votes,
  ];
  if (!bill) return links;
  return [
    {
      label: billLabel(bill.type, bill.number),
      href: billPath(bill.congress, bill.type, bill.number),
      icon: "bill",
      line: "The measure this vote names.",
    },
    ...links,
  ];
}

/** From the nominations: the Senate's votes on them, its members, and who sent them. */
export function afterNominations(congress: number): PageLink[] {
  const { votes, memberVotes, president, method } = pageLinks(congress);
  return [
    {
      ...votes,
      label: "Senate votes on nominations",
      href: votesPath({ congress, chamber: "senate", kind: "nomination" }),
    },
    {
      ...memberVotes,
      label: "How each senator voted",
      href: membersVotesPath({ congress, chamber: "senate" }),
      line: "Each senator's votes, counted in one table.",
    },
    president,
    method,
  ];
}

/** From a member: their votes, the members of the same state, and every member. */
export function afterMember({
  bioguideId,
  name,
  stateCode,
  congress,
  votes,
}: {
  bioguideId: string;
  name: string;
  stateCode: string | null;
  congress: number;
  votes: number;
}): PageLink[] {
  const { members, memberVotes, votes: allVotes } = pageLinks(congress);
  const links: PageLink[] = [];
  if (votes > 0) {
    links.push({
      label: `Votes of ${name}`,
      href: votesPath({ congress, member: bioguideId }),
      icon: "vote",
      line: "The roll-call votes of this Congress that list this member.",
    });
  }
  if (stateCode) {
    links.push({
      label: `Members from ${placeName(stateCode)}`,
      href: `${membersPath({ congress, state: stateCode })}#list`,
      icon: "people",
      line: "The members of this Congress from the same place.",
    });
  }
  return [...links, memberVotes, members, ...(votes > 0 ? [] : [allVotes])];
}

/** From the page on money: the bills on the budget, and who votes and signs. */
export function afterMoney(congress: number): PageLink[] {
  const { votes, president, method } = pageLinks(congress);
  const budget = findTopic("budget-and-the-economy");
  return [
    ...(budget
      ? [
          {
            label: budget.label,
            href: topicPath(budget, { congress }),
            icon: "topic" as const,
            line: "The bills with this topic.",
          },
        ]
      : []),
    votes,
    president,
    method,
  ];
}
