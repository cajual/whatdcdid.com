import { z } from "zod";
import { startedCongresses } from "../congress/congresses";
import { type Chamber, chambers, voteKinds, voteOutcomes } from "../db/schema";
import { isDate, isMemberId } from "../queries/bounds";
import { congressNumber, parseBillParams, wholeNumber } from "./bill-params";
import { congressFromParam } from "./congress-param";
import { pageParam } from "./page-param";

const voteParams = z.object({
  congress: congressNumber,
  chamber: z.enum(chambers),
  // The two years of a Congress.
  session: z.enum(["1", "2"]).transform(Number),
  number: wholeNumber,
});

/** The vote that an address such as `/votes/119/house/2/74` names, or null if it cannot name one. */
export function parseVoteParams(params: Record<string, string | undefined>): {
  congress: number;
  chamber: Chamber;
  session: number;
  number: number;
} | null {
  return voteParams.safeParse(params).data ?? null;
}

const day = z.string().refine(isDate);

// A value that is missing, empty, or unknown is dropped, so the list shows without it.
const votesParams = z.object({
  chamber: z.enum(chambers).optional().catch(undefined),
  kind: z.enum(voteKinds).optional().catch(undefined),
  outcome: z.enum(voteOutcomes).optional().catch(undefined),
  member: z.string().refine(isMemberId).optional().catch(undefined),
  // One day without the other says nothing, so one that is missing or wrong drops both.
  window: z
    .object({ from: day, to: day })
    .refine(({ from, to }) => from <= to)
    .optional()
    .catch(undefined),
  page: pageParam,
});

/** The bill that a value such as `119-hr-1` names. */
function parseBill(value: string | null) {
  const [congress, type, number, ...rest] = (value ?? "").split("-");
  if (rest.length > 0) return undefined;
  return parseBillParams({ congress, type, number }) ?? undefined;
}

/**
 * The Congress whose votes a list shows. A link to the votes on a bill can leave it out,
 * because the bill says which one it is. A value that names no Congress counts as left out.
 */
export function congressOfVotes(params: URLSearchParams, now: Date): number {
  const named = params.get("congress");
  const bill = parseBill(params.get("bill"));
  return (
    startedCongresses(now).find((congress) => String(congress) === named) ??
    congressFromParam(bill ? String(bill.congress) : null, now)
  );
}

export function parseVotesParams(params: URLSearchParams) {
  const { page, ...filters } = votesParams.parse({
    chamber: params.get("chamber"),
    kind: params.get("kind"),
    outcome: params.get("outcome"),
    member: params.get("member"),
    window: { from: params.get("from"), to: params.get("to") },
    page: params.get("page"),
  });
  return { ...filters, bill: parseBill(params.get("bill")), page };
}
