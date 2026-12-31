import {
  congressEnded,
  congressStartYear,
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

/** The query that shows the same page for another Congress: its filters stay, its page number goes. */
export function congressQuery(
  params: URLSearchParams,
  congress: number,
): string {
  const changed = new URLSearchParams(params);
  changed.delete("page");
  changed.set("congress", String(congress));
  return `?${changed}`;
}

/** What a list says when it has nothing at all from its Congress. */
export function emptyListSentence(congress: number, now: Date): string {
  const name = `${ordinal(congress)} Congress`;
  if (congressEnded(congress, now)) {
    return `This site has no records from the ${name}, which ended on January 3, ${congressStartYear(congress + 1)}.`;
  }
  return `The ${name} began on January 3, ${congressStartYear(congress)}, and this site has no records from it yet.`;
}
