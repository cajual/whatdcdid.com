import {
  and,
  getTableColumns,
  gte,
  inArray,
  notInArray,
  sql,
} from "drizzle-orm";
import type { Db } from "../../db/client";
import { presidentialDocuments as documentsTable } from "../../db/schema";
import { createFederalRegisterClient } from "../../federal-register/client";
import {
  documentsPage,
  documentsUrl,
  isKnownSubtype,
  type PresidentialDocument,
  TERM_START,
} from "../../federal-register/schemas";
import type { Source, SourceContext, Tx } from "../types";

// Far more than a term has. It ends a run whose pages would never end.
const maxPages = 20;

/** Every document of the term, each once, newest first. */
async function fetchDocuments({ fetch, clock, deadline, now }: SourceContext) {
  // One day of room, because the Federal Register can list tomorrow's issue, and its day is not UTC's.
  const tomorrow = new Date(now.getTime() + 86_400_000)
    .toISOString()
    .slice(0, 10);
  const client = createFederalRegisterClient(fetch);
  const documents = new Map<string, PresidentialDocument>();
  // By number, so that one on two pages does not hide one that is missing.
  const rejected = new Set<string>();
  let next: string | undefined = documentsUrl(TERM_START);
  while (next !== undefined) {
    if (client.requests >= maxPages) {
      throw new Error(
        `presidential-documents: the list has more than ${maxPages} pages`,
      );
    }
    if (client.requests > 0 && clock() >= deadline) {
      // A run always starts at the first page, so a partial list could stay partial for good.
      throw new Error(
        `presidential-documents: the deadline passed after page ${client.requests} of the list, with more to fetch`,
      );
    }
    const page: ReturnType<typeof documentsPage.parse> = await client.get(
      next,
      documentsPage,
    );
    for (const item of page.items) {
      if (!item) continue;
      // Believed, a later day would put a document without a signing date in a month to come.
      if (item.publishedOn > tomorrow) rejected.add(item.documentNumber);
      else documents.set(item.documentNumber, item);
    }
    for (const number of page.rejected) rejected.add(number);
    for (const number of documents.keys()) rejected.delete(number);
    const listed = documents.size + rejected.size;
    next = page.next;
    // A succeeded run makes the pages look up to date, so a list with a gap must fail.
    if (next === undefined && listed < page.count) {
      throw new Error(
        `presidential-documents: the list has ${listed} of its ${page.count} documents`,
      );
    }
  }
  if (documents.size === 0) {
    throw new Error(
      rejected.size > 0
        ? `presidential-documents: none of the ${rejected.size} listed documents could be read`
        : "presidential-documents: the list has no documents",
    );
  }
  return {
    documents: [...documents.values()],
    rejected,
    requests: client.requests,
  };
}

const { documentNumber, fetchedAt, ...content } =
  getTableColumns(documentsTable);

/** The new value of each column in `set`, and whether any but `fetched_at` differs from the old. */
const excluded = (name: string) => sql`excluded.${sql.identifier(name)}`;
const isChanged = sql`(${sql.join(Object.values(content), sql`, `)}) is distinct from (${sql.join(
  Object.values(content).map(({ name }) => excluded(name)),
  sql`, `,
)})`;

/**
 * The documents, with each value that could not be read this time replaced by the one stored
 * before. Null means "the document has none", so writing it over a value that was read correctly
 * would make the stored record say less than the Federal Register did.
 */
export async function keepStoredValues(
  db: Db,
  documents: PresidentialDocument[],
): Promise<PresidentialDocument[]> {
  const damaged = documents.filter(
    ({ malformedColumns }) => malformedColumns.length > 0,
  );
  if (damaged.length === 0) return documents;
  const stored = new Map(
    (
      await db
        .select()
        .from(documentsTable)
        .where(
          inArray(
            documentNumber,
            damaged.map((document) => document.documentNumber),
          ),
        )
    ).map((row) => [row.documentNumber, row]),
  );
  return documents.map((document) => {
    const before = stored.get(document.documentNumber);
    if (!before) return document;
    const kept = {
      ...document,
      ...Object.fromEntries(
        document.malformedColumns.map((column) => [column, before[column]]),
      ),
    };
    // The schema's rule: nothing is signed after it is published.
    return kept.signedOn && kept.signedOn > kept.publishedOn
      ? { ...kept, signedOn: null }
      : kept;
  });
}

/** Writes the documents that are new or have changed, and returns how many those were. */
export async function storeDocuments(
  tx: Tx,
  documents: PresidentialDocument[],
  now: Date,
): Promise<number> {
  // Drizzle rejects an insert of no rows.
  if (documents.length === 0) return 0;
  const written = await tx
    .insert(documentsTable)
    .values(
      documents.map(
        ({
          isCorrection: _isCorrection,
          malformedFields: _malformedFields,
          malformedColumns: _malformedColumns,
          ...document
        }) => ({ ...document, fetchedAt: now }),
      ),
    )
    .onConflictDoUpdate({
      target: documentNumber,
      set: Object.fromEntries(
        Object.entries({ ...content, fetchedAt }).map(([key, { name }]) => [
          key,
          excluded(name),
        ]),
      ),
      setWhere: isChanged,
    })
    .returning({ documentNumber });
  return written.length;
}

const countOf = (
  documents: PresidentialDocument[],
  test: (document: PresidentialDocument) => boolean,
) => documents.filter(test).length;

const isMalformed =
  (column: PresidentialDocument["malformedColumns"][number]) =>
  ({ malformedColumns }: PresidentialDocument) =>
    malformedColumns.includes(column);

/**
 * The president's documents of the current term, from the Federal Register. A correction or a
 * reprint is not stored, because it would count what the president signed once twice. A document
 * that is no longer listed stays, and is counted as `unlisted`.
 */
export const presidentialDocuments: Source = {
  id: "presidential-documents",
  async run(ctx) {
    // Fetch everything before the first use of `tx`, so no table is locked while a request
    // is in flight.
    const { documents, rejected, requests } = await fetchDocuments(ctx);
    const originals = documents.filter(({ isCorrection }) => !isCorrection);
    if (originals.length === 0) {
      // A succeeded run makes the pages look up to date, and this one would store nothing.
      throw new Error(
        `presidential-documents: every one of the ${documents.length} listed documents is marked as a correction`,
      );
    }
    // Read before the first write, and outside `tx`.
    const unlisted = await ctx.db.$count(
      documentsTable,
      and(
        gte(documentsTable.publishedOn, TERM_START),
        notInArray(documentNumber, [
          ...originals.map((document) => document.documentNumber),
          ...rejected,
        ]),
      ),
    );
    const kept = await keepStoredValues(ctx.db, originals);
    const stored = await storeDocuments(ctx.tx, kept, ctx.now);
    return {
      listed: documents.length + rejected.size,
      stored,
      unchanged: originals.length - stored,
      rejected: rejected.size,
      malformedFields: originals.reduce(
        (sum, document) => sum + document.malformedFields,
        0,
      ),
      // Only these three can change a number on a page.
      malformedSubtypes: countOf(originals, isMalformed("kind")),
      malformedSigningDates: countOf(originals, isMalformed("signedOn")),
      malformedPresidents: countOf(originals, isMalformed("presidentId")),
      corrections: documents.length - originals.length,
      unlisted,
      // A value that could not be read is counted above, and not here again.
      unknownSubtypes: countOf(
        originals,
        (document) =>
          !isKnownSubtype(document.subtype) &&
          !isMalformed("kind")(document) &&
          // Without a president it counts nowhere, so no kind is short of it.
          document.presidentId !== null,
      ),
      // Pages count the documents of one president, so they leave these out.
      withoutPresident: countOf(
        originals,
        (document) =>
          document.presidentId === null &&
          !isMalformed("presidentId")(document),
      ),
      requests,
    };
  },
};
