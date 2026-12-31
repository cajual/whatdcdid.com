import { z } from "zod";
import { coveredCongresses } from "../congress/congresses";
import { type BillType, billTypes } from "../db/schema";

/** A whole number written the one way an address writes it, up to 99,999. */
export const wholeNumber = z
  .string()
  .regex(/^[1-9]\d{0,4}$/)
  .transform(Number);

export const congressNumber = wholeNumber.pipe(z.literal(coveredCongresses));

const billParams = z.object({
  congress: congressNumber,
  type: z.enum(billTypes),
  number: wholeNumber,
});

/** The bill that an address such as `/bills/119/hr/1` names, or null if it cannot name one. */
export function parseBillParams(
  params: Record<string, string | undefined>,
): { congress: number; type: BillType; number: number } | null {
  return billParams.safeParse(params).data ?? null;
}
