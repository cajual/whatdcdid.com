import type { Db } from "../../src/db/client";
import {
  type BillType,
  billActions,
  bills,
  type Chamber,
  memberParties,
  members,
  memberTerms,
  presidentialDocuments,
} from "../../src/db/schema";

// Hand-built rows for the query tests. A test gives only the fields it is about.

type Term = Partial<typeof memberTerms.$inferInsert> & { chamber: Chamber };
type Party = { abbreviation: string; name: string; startYear: number };

export const democrat = (startYear: number): Party => ({
  abbreviation: "D",
  name: "Democratic",
  startYear,
});

export const republican = (startYear: number): Party => ({
  abbreviation: "R",
  name: "Republican",
  startYear,
});

/** A member whose detail is stored, with terms and parties in the order given. */
export async function addMember(
  db: Db,
  bioguideId: string,
  {
    terms = [],
    parties = [],
    ...fields
  }: Partial<typeof members.$inferInsert> & {
    terms?: Term[];
    parties?: Party[];
  } = {},
): Promise<void> {
  await db.insert(members).values({
    bioguideId,
    invertedOrderName: `${bioguideId}, Pat`,
    sourceUrl: `https://bioguide.congress.gov/search/bio/${bioguideId}`,
    listUpdateDate: "2026-12-01T00:00:00Z",
    detailSyncedUpdateDate: "2026-12-01T00:00:00Z",
    firstName: "Pat",
    lastName: bioguideId,
    directOrderName: `Pat ${bioguideId}`,
    currentMember: true,
    ...fields,
  });
  if (terms.length > 0) {
    await db.insert(memberTerms).values(
      terms.map((term, position) => ({
        bioguideId,
        position,
        congress: 119,
        memberType: term.chamber === "senate" ? "Senator" : "Representative",
        stateCode: "OK",
        startYear: 2025,
        ...term,
      })),
    );
  }
  if (parties.length > 0) {
    await db.insert(memberParties).values(
      parties.map((party, position) => ({
        bioguideId,
        position,
        partyAbbreviation: party.abbreviation,
        partyName: party.name,
        startYear: party.startYear,
      })),
    );
  }
}

/**
 * A bill's row for an insert, with its detail fetched and an action on 1 June 2025 unless
 * the fields say otherwise.
 */
export function billRow(
  type: BillType,
  number: number,
  fields: Partial<typeof bills.$inferInsert> = {},
): typeof bills.$inferInsert {
  return {
    congress: 119,
    type,
    number,
    title: `Title of ${type} ${number}`,
    originChamber: type.startsWith("h") ? "house" : "senate",
    introducedDate: "2025-01-03",
    latestActionDate: "2025-06-01",
    latestActionText: "Referred to a committee.",
    listUpdateDate: "2026-12-01",
    stage: "in-committee",
    sourceUrl: `https://www.congress.gov/bill/${type}/${number}`,
    needsDetail: false,
    detailVersion: "2026-12-01T00:00:00Z|1|0|0",
    ...fields,
  };
}

/** What the list gives before the detail is fetched. */
export const listedOnly = {
  stage: null,
  sourceUrl: null,
  needsDetail: true,
  detailVersion: null,
};

/** A number set aside for a party leader: the detail is stored and has no actions. */
export const reserved = {
  latestActionDate: null,
  latestActionText: null,
  stage: "introduced",
  detailVersion: "2026-12-01T00:00:00Z|0|0|0",
} as const;

/** Stores the bill, with an action on each of the days, and gives its ID. */
export async function addBill(
  db: Db,
  type: BillType,
  number: number,
  {
    actionDays = [],
    ...fields
  }: Parameters<typeof billRow>[2] & { actionDays?: string[] } = {},
): Promise<number> {
  const [row] = await db
    .insert(bills)
    .values(billRow(type, number, fields))
    .returning({ id: bills.id });
  if (!row) throw new Error("insert returned no row");
  const billId = row.id;
  if (actionDays.length > 0) {
    await db.insert(billActions).values(
      actionDays.map((actionDate, position) => ({
        billId,
        position,
        actionDate,
      })),
    );
  }
  return billId;
}

/** An executive order of President B, signed on 1 May 2026 unless the fields say otherwise. */
export async function addDocument(
  db: Db,
  documentNumber: string,
  fields: Partial<typeof presidentialDocuments.$inferInsert> = {},
): Promise<void> {
  await db.insert(presidentialDocuments).values({
    documentNumber,
    kind: "executive-order",
    title: `Title of ${documentNumber}`,
    signedOn: "2026-05-01",
    publishedOn: "2026-05-06",
    presidentId: "b",
    presidentName: "President B",
    htmlUrl: `https://www.federalregister.gov/documents/${documentNumber}`,
    fetchedAt: new Date("2026-12-01T00:00:00Z"),
    ...fields,
  });
}
