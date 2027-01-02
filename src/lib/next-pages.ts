import { currentCongress } from "../congress/congresses";
import type { BillType, Chamber } from "../db/schema";
import { billsPath } from "./bills-list";
import { allOf, type Congresses } from "./congress-param";
import { courtsPath } from "./courts";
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

/**
 * The pages that cover a whole Congress. Each is of the Congress that is shown for its kind of
 * record. A single number stands for all, on the page of one record.
 */
export const pageLinks = (shown: number | Congresses) => {
  const congresses = typeof shown === "number" ? allOf(shown) : shown;
  return {
    bills: {
      label: "All bills",
      href: billsPath({ congress: congresses.bills }),
      icon: "bill",
      line: "Bills and resolutions, listed by their latest action.",
    },
    topics: {
      label: "Bills by topic",
      href: topicsPath(congresses.topics),
      icon: "topic",
      line: "Bills sorted by subject, from animals to water projects.",
    },
    partyBills: {
      label: "Bills by party",
      href: partyBillsPath({ congress: congresses.bills }),
      icon: "parties",
      line: "How many bills each party's members sponsored, and how far those got.",
    },
    votes: {
      label: "Roll-call votes",
      href: votesPath({ congress: congresses.votes }),
      icon: "vote",
      line: "Each vote and its result, the newest first.",
    },
    partyVotes: {
      label: "How the parties voted",
      href: partyVotesPath({ congress: congresses.votes }),
      icon: "parties",
      line: "How many votes were party-line votes.",
    },
    memberVotes: {
      label: "How each member voted",
      href: membersVotesPath({ congress: congresses.votes }),
      icon: "people",
      line: "Each member's votes, counted in one table.",
    },
    members: {
      label: "Members of Congress",
      href: membersPath({ congress: congresses.members }),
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
      href: nominationsPath({ congress: congresses.nominations }),
      icon: "agencies",
      line: "The president's nominations in this Congress, by outcome and by organization.",
    },
    agencies: {
      label: "Agencies",
      href: "/agencies",
      icon: "agencies",
      line: "What this page will show about the agencies. It is not built yet.",
    },
    courts: {
      label: "Courts",
      href: "/courts",
      icon: "courts",
      line: "The Supreme Court's opinions and arguments, term by term.",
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
  } satisfies Record<string, PageLink>;
};

/** The same for a page that reads no data. Without a Congress, each page chooses its own. */
export const pageLinksWithoutCongress = () => {
  const plain = (link: PageLink) => ({
    ...link,
    href: link.href.replace(/\?.*/, ""),
  });
  const links = pageLinks(0);
  return Object.fromEntries(
    Object.entries(links).map(([key, link]) => [key, plain(link)]),
  ) as typeof links;
};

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

/** How Congress.gov names the organization of judges in a nomination. */
export const JUDICIARY = "The Judiciary";

/** From the Supreme Court: its other term, nominations of judges, and where money begins. */
export function afterCourts(
  shown: Congresses,
  term: number,
  current: number,
  /** Whether the Congress shown for nominations has one under `JUDICIARY`. */
  hasJudges: boolean,
): PageLink[] {
  const { nominations, money } = pageLinks(shown);
  const other = term === current ? current - 1 : current;
  return [
    {
      label: `October Term ${other}`,
      href: courtsPath(other, current),
      icon: "courts",
      line: `The Supreme Court's opinions and arguments of the ${other === current ? "current term" : "term before"}.`,
    },
    hasJudges
      ? {
          ...nominations,
          label: "Nominations to the courts",
          href: nominationsPath({
            congress: shown.nominations,
            organization: JUDICIARY,
          }),
          line: `The president's nominations that Congress.gov lists under “${JUDICIARY}”.`,
        }
      : {
          ...nominations,
          // This page is of a term, so it names no Congress that "this Congress" could mean.
          line: "The president's nominations, by outcome and by organization.",
        },
    money,
  ];
}

/**
 * From a vote, as the stations of its line: its bill, or else the members of its chamber, then the
 * votes of that day, and the nominations, where the line meets the president's.
 */
export function afterVote(
  {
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
  },
  shown: Congresses,
): PageLink[] {
  const { memberVotes, nominations } = pageLinks(congress);
  return [
    bill
      ? {
          label: billLabel(bill.type, bill.number),
          href: billPath(bill.congress, bill.type, bill.number),
          icon: "bill",
          line: "The measure this vote names.",
        }
      : { ...memberVotes, href: membersVotesPath({ congress, chamber }) },
    {
      label: "Votes on the same day",
      href: votesPath({ congress, window: { from: votedOn, to: votedOn } }),
      icon: "calendar",
      line: "The roll-call votes in Congress that day.",
    },
    {
      ...nominations,
      // Those of the vote's own Congress, or of the one before while the site has none from it.
      href: nominationsPath({
        congress: Math.min(congress, shown.nominations),
      }),
      line: "The president's nominations, by outcome and by organization.",
    },
  ];
}

/**
 * From the nominations, as the stations of their line: who sent them, the agencies, and the
 * Senate's votes on them, where the line meets that of Congress.
 */
export function afterNominations(
  shown: Congresses,
  /** Whether the Congress shown for votes has a Senate vote on a nomination. */
  hasVotes: boolean,
): PageLink[] {
  const { votes, president, agencies } = pageLinks(shown);
  return [
    president,
    agencies,
    hasVotes
      ? {
          ...votes,
          label: "Senate votes on nominations",
          href: votesPath({
            congress: shown.votes,
            chamber: "senate",
            kind: "nomination",
          }),
        }
      : votes,
  ];
}

/**
 * From the list of bills: their topics, the votes, and the nominations, where the line meets the
 * president's. In the newest Congress that the reader named, a list can still be empty, so each page
 * then chooses its own Congress.
 */
export function afterBills(shown: Congresses, now: Date): PageLink[] {
  const isNewest = shown.named && shown.bills === currentCongress(now);
  const { topics, votes, nominations } = isNewest
    ? pageLinksWithoutCongress()
    : pageLinks(shown);
  return [
    topics,
    votes,
    {
      ...nominations,
      // They can be of another Congress than the bills.
      line: "The president's nominations, by outcome and by organization.",
    },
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

/**
 * From the page on money, as the stations of its line: the bills on the budget, every bill, and the
 * chapter after Money on the home page, where the line meets that of Congress.
 */
export function afterMoney(shown: Congresses): PageLink[] {
  const { bills } = pageLinks(shown);
  const budget = findTopic("budget-and-the-economy");
  return [
    ...(budget
      ? [
          {
            label: budget.label,
            href: topicPath(budget, { congress: shown.topics }),
            icon: "topic" as const,
            line: "The bills with this topic.",
          },
        ]
      : []),
    bills,
    {
      label: "Who is in Congress",
      href: "/#who",
      icon: "people",
      line: "The next part of the home page: the members of the House and the Senate by party.",
    },
  ];
}
