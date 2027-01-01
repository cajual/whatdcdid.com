import { and, isNotNull, not } from "drizzle-orm";
import { nominations } from "./schema";

/**
 * Whether the outcome was read and is current, so that none means none so far. Otherwise
 * `outcome` says nothing: it is always null for lists and military nominations, and can be out of
 * date while the detail waits. The rule is in docs/wiki/integration-nominations.md.
 */
export const outcomeIsCurrent = and(
  isNotNull(nominations.rulesVersion),
  // Not a comparison with a parameter, which Postgres would not find again in a GROUP BY.
  not(nominations.needsDetail),
);
