import { eq, inArray, type SQL, sql } from "drizzle-orm";
import { currentCongress, startedCongresses } from "../congress/congresses";
import type { Db } from "../db/client";
import { bills, memberTerms, nominations, votes } from "../db/schema";
import {
  allOf,
  type Congresses,
  namedCongress,
  type RecordKind,
} from "../lib/congress-param";
import { topics } from "../lib/topics";
import { displayStageSql } from "./bill-rows";
import { stagesOf } from "./bills";

/**
 * The Congress that a page shows for each kind of record: the one the reader named in `?congress=`,
 * or else the newest that has begun and of which the site holds a record of that kind. Without any
 * record it is the newest that has begun. docs/wiki/queries.md has the reasons.
 */
export async function shownCongresses(
  db: Db,
  named: string | null,
  now: Date,
): Promise<Congresses> {
  const started = startedCongresses(now);
  const only = namedCongress(named, now);
  // Until a second Congress has begun there is nothing to choose between, and nothing to read.
  if (only !== undefined || started.length < 2) {
    return allOf(only ?? currentCongress(now));
  }
  const candidates = sql`(values ${sql.join(
    started.map((congress) => sql`(${congress}::int)`),
    sql`, `,
  )}) as candidate(congress)`;
  const candidate = sql<number>`candidate.congress`;
  const newest = (
    table:
      | typeof bills
      | typeof votes
      | typeof memberTerms
      | typeof nominations,
    condition: SQL = sql`true`,
  ) =>
    sql<
      number | null
    >`(select max(${candidate}) from ${candidates} where exists (select 1 from ${table} where ${eq(table.congress, candidate)} and ${condition}))`;
  const [row] = await db
    .select({
      bills: newest(bills),
      topics: newest(
        bills,
        inArray(
          bills.policyArea,
          topics.map(({ policyArea }) => policyArea),
        ),
      ),
      laws: newest(bills, inArray(displayStageSql, stagesOf("became-law"))),
      votes: newest(votes),
      members: newest(memberTerms),
      // Both pages with nominations are about the civilian ones, and count the others.
      nominations: newest(nominations, eq(nominations.isMilitary, false)),
    } satisfies Record<RecordKind, unknown>)
    .from(sql`(select 1) as one`);
  if (!row) throw new Error("a query without a condition gave no row");
  const current = currentCongress(now);
  const ofBills = row.bills ?? current;
  return {
    named: false,
    bills: ofBills,
    topics: row.topics ?? ofBills,
    laws: row.laws ?? ofBills,
    votes: row.votes ?? current,
    members: row.members ?? current,
    nominations: row.nominations ?? current,
  };
}
