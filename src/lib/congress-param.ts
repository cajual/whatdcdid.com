import {
  congressEnded,
  congressStartYear,
  coveredCongresses,
  currentCongress,
  startedCongresses,
} from "../congress/congresses";
import { ordinal } from "./format";

/** The Congress named by `?congress=` if the site has it, otherwise the current one. */
export function congressFromParam(value: string | null, now: Date): number {
  return (
    startedCongresses(now).find((congress) => String(congress) === value) ??
    currentCongress(now)
  );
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
