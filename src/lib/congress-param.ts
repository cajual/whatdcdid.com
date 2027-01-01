import {
  congressEnded,
  congressStartYear,
  coveredCongresses,
  currentCongress,
  startedCongresses,
} from "../congress/congresses";
import { ordinal } from "./format";

/** The Congress named by `?congress=`, if the site has it and it has begun. */
export function namedCongress(
  value: string | null,
  now: Date,
): number | undefined {
  return startedCongresses(now).find((congress) => String(congress) === value);
}

/** The kinds of record that start anew with each Congress. Each arrives by its own schedule. */
export type RecordKind =
  "bills" | "topics" | "laws" | "votes" | "members" | "nominations";

/** The Congress that is shown for each kind. `shownCongresses` decides it. */
export type Congresses = Record<RecordKind, number> & {
  /** Whether the reader, or the record that the page is about, decided it. */
  named: boolean;
};

/** One Congress for every kind, as when the reader named it or the page is about one record. */
export const allOf = (congress: number): Congresses => ({
  bills: congress,
  topics: congress,
  laws: congress,
  votes: congress,
  members: congress,
  nominations: congress,
  named: true,
});

const kindWords: Record<RecordKind, string> = {
  bills: "bills",
  topics: "bills with a topic",
  laws: "laws",
  votes: "votes",
  members: "members",
  nominations: "civilian nominations",
};

const began = (congress: number) =>
  `The ${ordinal(congress)} Congress began on January 3, ${congressStartYear(congress)}.`;

/** Whether the page shows a kind from an earlier Congress because the newest has none yet. */
const isEarlier = (kind: RecordKind, shown: Congresses, now: Date) =>
  !shown.named && shown[kind] < currentCongress(now);

/** For a page about one kind of record that shows an earlier Congress's, or null. */
export function earlierCongressSentence(
  kind: RecordKind,
  shown: Congresses,
  now: Date,
  isSearch = false,
): string | null {
  if (!isEarlier(kind, shown, now)) return null;
  const end = isSearch ? "this page searches those of" : "these are from";
  return `${began(currentCongress(now))} This site has no ${kindWords[kind]} from it yet, so ${end} the ${ordinal(shown[kind])} Congress.`;
}

/** The same for the home page, which shows every kind and says it once. */
export function earlierCongressesSentence(
  shown: Congresses,
  now: Date,
): string | null {
  // Without bills there are no laws and no topics either.
  const kinds: RecordKind[] = isEarlier("bills", shown, now)
    ? ["bills", "votes", "members", "nominations"]
    : ["laws", "topics", "votes", "members", "nominations"];
  const earlier = kinds.filter((kind) => isEarlier(kind, shown, now));
  const [first] = earlier;
  if (!first) return null;
  const what = new Intl.ListFormat("en-US", { type: "disjunction" }).format(
    earlier.map((kind) => kindWords[kind]),
  );
  return `${began(currentCongress(now))} This site has no ${what} from it yet, so those on this page are from the ${ordinal(shown[first])} Congress.`;
}

/** The Congress that an address names, if the site covers it. */
export function congressInQuery(params: URLSearchParams): number | undefined {
  const value = params.get("congress");
  return coveredCongresses.find((congress) => String(congress) === value);
}

/**
 * The query that shows the same page for another Congress. Its filters stay. Its page number
 * goes, and so does a bill, which is of one Congress.
 */
export function congressQuery(
  params: URLSearchParams,
  congress: number,
): string {
  const changed = new URLSearchParams(params);
  changed.delete("page");
  changed.delete("bill");
  changed.set("congress", String(congress));
  return `?${changed}`;
}

/**
 * What a list says when it has nothing at all from its Congress. Where the site may have other
 * records of that Congress, `what` names the ones that are missing.
 */
export function emptyListSentence(
  congress: number,
  now: Date,
  what: "records" | "bills" = "records",
): string {
  const name = `${ordinal(congress)} Congress`;
  if (congressEnded(congress, now)) {
    return `This site has no ${what} from the ${name}, which ended on January 3, ${congressStartYear(congress + 1)}.`;
  }
  return `The ${name} began on January 3, ${congressStartYear(congress)}, and this site has no ${what} from it yet.`;
}
