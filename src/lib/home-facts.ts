import type { HomePage } from "../queries/home";
import { toCents } from "../treasury/cents";
import { billsPath } from "./bills-list";
import { courtsPath, hasWholeTerm, monthOf } from "./courts";
import { formatCount, ordinal } from "./format";
import { trackers } from "./home";
import { balanceLabel, formatMoney } from "./money";
import { countOf, formatMonth, presidentPath } from "./president";
import { votesPath } from "./site";

// "Did you know" on the home page, and its moving strip. Each is one fact counted from stored
// records, and one that the records cannot settle is left out.

export interface Fact {
  /** The number that the sentence starts with. */
  figure: string;
  text: string;
}

/** The only one with the largest count, or null if there is none or a tie. */
function largestOf<Item>(
  items: Item[],
  count: (item: Item) => number,
): Item | null {
  const [first, second] = items.toSorted((a, b) => count(b) - count(a));
  if (first === undefined || count(first) === 0) return null;
  return second !== undefined && count(second) === count(first) ? null : first;
}

/** How many of the roll-call votes were on people the president chose. */
export function nominationVotesFact(
  congress: number,
  held: HomePage["held"],
): Fact | null {
  const sum = (rows: HomePage["held"]) =>
    rows.reduce((total, { count }) => total + count, 0);
  const some = sum(held.filter(({ kind }) => kind === "nomination"));
  return some < 2
    ? null
    : {
        figure: formatCount(some),
        text: `of the ${formatCount(sum(held))} roll-call votes in the ${ordinal(congress)} Congress were on nominations.`,
      };
}

/** The topic with the most new laws. */
export function topicLawsFact(
  congress: number,
  topics: HomePage["topics"]["counts"],
): Fact | null {
  const most = largestOf(topics, ({ laws }) => laws);
  return !most || most.laws < 2
    ? null
    : {
        figure: formatCount(most.laws),
        text: `new laws of the ${ordinal(congress)} Congress have the topic “${most.topic.label}”. No other topic has as many.`,
      };
}

/** The month with the most executive orders. */
export function ordersMonthFact(months: HomePage["months"]): Fact | null {
  const orders = months.filter(({ kind }) => kind === "executive-order");
  const most = largestOf(orders, ({ count }) => count);
  return !most || most.count < 2
    ? null
    : {
        figure: formatCount(most.count),
        text: `executive orders were signed in ${formatMonth(most.month)}. No other month of this term has as many.`,
      };
}

/** What a count of a term's opinions is of. Unless the site has the whole term, the Court can have more. */
const ofTerm = (term: number, isWhole: boolean) =>
  `${isWhole ? "in" : "this site has so far from"} October Term ${term}`;

/** The month in which the Court decided the most cases of a term. */
export function opinionsMonthFact(
  { term, opinions }: Pick<HomePage["courts"]["last"], "term" | "opinions">,
  isWhole: boolean,
): Fact | null {
  const months = Map.groupBy(opinions, ({ decidedOn }) => monthOf(decidedOn));
  const most = largestOf([...months], ([, decided]) => decided.length);
  return !most || most[1].length < 2
    ? null
    : {
        figure: formatCount(most[1].length),
        text: `of the ${formatCount(opinions.length)} opinions ${ofTerm(term, isWhole)} came in ${formatMonth(most[0])}.`,
      };
}

/** The facts of the moving strip, each with the page that has it. */
export function stripFacts({
  congresses,
  counts,
  held,
  orders,
  months,
  courts,
  money,
}: HomePage): { text: string; href: string }[] {
  const ofLaws = `in the ${ordinal(congresses.laws)} Congress`;
  const ofVotes = `in the ${ordinal(congresses.votes)} Congress`;
  const facts: { text: string; href: string }[] = [];
  const add = (count: number, one: string, many: string, href: string) => {
    if (count > 0) {
      facts.push({
        text: `${formatCount(count)} ${count === 1 ? one : many}`,
        href,
      });
    }
  };
  const law = trackers(congresses.laws, counts).find(
    ({ kind }) => kind === "law",
  );
  if (law) add(law.count, `new law ${ofLaws}`, `new laws ${ofLaws}`, law.href);
  add(
    held.reduce((sum, { count }) => sum + count, 0),
    `roll-call vote ${ofVotes}`,
    `roll-call votes ${ofVotes}`,
    votesPath({ congress: congresses.votes }),
  );
  add(
    counts.reduce((sum, { count }) => sum + count, 0),
    `bill or resolution ${ofLaws}`,
    `bills and resolutions ${ofLaws}`,
    billsPath({ congress: congresses.laws }),
  );
  if (orders !== null) {
    add(
      countOf(months),
      "document signed by the president in this term",
      "documents signed by the president in this term",
      presidentPath({}),
    );
  }
  const { term, opinions, counts: listed } = courts.last;
  const from = ofTerm(term, hasWholeTerm(term, listed, courts.readAt));
  add(
    opinions.length,
    `Supreme Court opinion ${from}`,
    `Supreme Court opinions ${from}`,
    courtsPath(term, courts.term),
  );
  if (money.year) {
    const deficit = toCents(money.year.deficit);
    facts.push({
      text: `${balanceLabel([deficit])} in fiscal year ${money.year.fiscalYear}: ${formatMoney(deficit < 0n ? -deficit : deficit)}`,
      href: "/money#year",
    });
  }
  return facts;
}
