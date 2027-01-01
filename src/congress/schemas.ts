import { z } from "zod";
import { type BillType, billTypes } from "../db/schema";

// Each schema validates one Congress.gov response and returns the fields the tables in
// src/db/schema.ts store, under the names of their columns. An absent optional field
// becomes null, as it is stored.

/** Accepts only the API's names in `names` and returns the value stored for each. */
function storedAs<T>(names: ReadonlyMap<string, T>) {
  return z.string().transform((value, ctx): T => {
    const stored = names.get(value);
    if (stored !== undefined) return stored;
    ctx.issues.push({
      code: "custom",
      input: value,
      message: `unknown value ${JSON.stringify(value)}`,
    });
    return z.NEVER;
  });
}

// The API gives a bill's type in upper case, such as "HJRES".
const billType = storedAs<BillType>(
  new Map(billTypes.map((type) => [type.toUpperCase(), type])),
);

// Bills say "House"; members' terms say "House of Representatives".
const chamber = storedAs<"house" | "senate">(
  new Map([
    ["House", "house"],
    ["House of Representatives", "house"],
    ["Senate", "senate"],
  ]),
);

// A bill's number arrives as a string of digits.
export const billNumber = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);

// Where the API may leave a key out, a null is accepted too and means the same. The API
// already uses both forms for one field, a reserved bill's latest action, and one null
// would otherwise fail a whole response.
export const pagination = z.object({
  // Read only on the first page of some lists, so a bad one must not fail the other pages.
  count: z.int().nonnegative().nullish().catch(undefined),
  next: z.string().nullish(),
});

export type Page<Item> = {
  items: Item[];
  /** How many results the API says the whole list has. */
  count?: number;
  next?: string;
};

/** Leaves out a `count` or `next` that the page does not have, so that "absent" has one form. */
export function toPage<Item>(
  items: Item[],
  { count, next }: z.infer<typeof pagination>,
): Page<Item> {
  return {
    items,
    ...(count == null ? {} : { count }),
    ...(next == null ? {} : { next }),
  };
}

/** An absent or null list is an empty one. */
export function orEmpty<Item>(list: z.ZodType<Item[]>) {
  return list.nullish().transform((items) => items ?? []);
}

/**
 * An https address on a host that matches `hostname`, stored in the form a browser
 * resolves it to, so the stored text is exactly what was checked. Pages link to it.
 */
function webAddress(hostname: RegExp) {
  return z
    .url({ protocol: /^https$/, hostname })
    .transform((value) => new URL(value))
    .refine((url) => !url.username && !url.password && !url.port, {
      error: "the address must not carry a user name, a password, or a port",
    })
    .transform((url) => url.href);
}

// The ID becomes part of a request's path and of a link, so it must not hold a character
// that means something in either. The API does not promise the usual letter and six digits.
export const memberIdPattern = /^[A-Za-z0-9]+$/;
export const memberId = z.string().regex(memberIdPattern);

export const memberListPage = z
  .object({
    members: z.array(
      z
        .object({
          bioguideId: memberId,
          name: z.string(),
          updateDate: z.string(),
        })
        .transform(({ bioguideId, name, updateDate }) => ({
          bioguideId,
          invertedOrderName: name,
          listUpdateDate: updateDate,
        })),
    ),
    pagination,
  })
  .transform((body) => toPage(body.members, body.pagination));

export type MemberListItem = z.infer<typeof memberListPage>["items"][number];

export const memberDetail = z
  .object({
    member: z.object({
      bioguideId: memberId,
      firstName: z.string(),
      lastName: z.string(),
      directOrderName: z.string(),
      currentMember: z.boolean(),
      terms: z.array(
        z.object({
          congress: z.int(),
          chamber,
          memberType: z.string(),
          stateCode: z.string(),
          district: z.int().nullable().default(null),
          startYear: z.int(),
          endYear: z.int().nullable().default(null),
        }),
      ),
      partyHistory: z.array(
        z.object({
          partyAbbreviation: z.string(),
          partyName: z.string(),
          startYear: z.int(),
        }),
      ),
    }),
  })
  .transform(({ member: { partyHistory, ...member } }) => ({
    ...member,
    parties: partyHistory,
  }));

export type MemberDetail = z.infer<typeof memberDetail>;

// The fields a bill has both in the list and in its detail.
const billFields = {
  congress: z.int(),
  type: billType,
  number: billNumber,
  title: z.string(),
  originChamber: chamber,
  introducedDate: z.iso.date(),
  // A reserved number has null here in the list and no such key in its detail.
  latestAction: z
    // The text is missing when the latest action is one the API sends without it.
    .object({ actionDate: z.iso.date(), text: z.string().nullish() })
    .nullish(),
  updateDate: z.string(),
};

export const billListPage = z
  .object({
    bills: z.array(
      z
        .object(billFields)
        .transform(({ latestAction, updateDate, ...bill }) => ({
          ...bill,
          latestActionDate: latestAction?.actionDate ?? null,
          latestActionText: latestAction?.text ?? null,
          listUpdateDate: updateDate,
        })),
    ),
    pagination,
  })
  .transform((body) => toPage(body.bills, body.pagination));

export type BillListItem = z.infer<typeof billListPage>["items"][number];

const listCount = z.object({ count: z.int() });

// Postgres text cannot hold a NUL.
const estimateText = z.string().regex(/^[^\0]*$/);

const costEstimate = z
  .object({
    title: estimateText,
    description: estimateText.nullish(),
    pubDate: z.iso.datetime({ offset: true }),
    url: webAddress(/^www\.cbo\.gov$/),
  })
  .transform(({ title, description, pubDate, url }) => ({
    title,
    description: description ?? null,
    publishedAt: new Date(pubDate),
    url,
  }));

// One in an unexpected form is left out and counted, because it must not keep a bill's stage and
// actions from loading. Nothing else on the page depends on it.
const costEstimates = z
  .unknown()
  .optional()
  .transform((list) => {
    const results = (
      Array.isArray(list) ? list : list == null ? [] : [list]
    ).map((item) => costEstimate.safeParse(item));
    const read = results.flatMap(({ data }) => (data ? [data] : []));
    return { read, dropped: results.length - read.length };
  });

export const billDetail = z
  .object({
    bill: z.object({
      ...billFields,
      // The table holds one sponsor, so a second one is an error and is never dropped.
      sponsors: orEmpty(z.array(z.object({ bioguideId: z.string() })).max(1)),
      policyArea: z.object({ name: z.string() }).nullish(),
      laws: orEmpty(
        z.array(z.object({ type: z.string(), number: z.string() })),
      ),
      legislationUrl: webAddress(/^www\.congress\.gov$/),
      // The API leaves out the key of a list that is empty.
      actions: listCount.nullish(),
      cosponsors: z
        .object({ countIncludingWithdrawnCosponsors: z.int() })
        .nullish(),
      summaries: listCount.nullish(),
      // The estimates themselves, and not a count and a link like the three lists above.
      cboCostEstimates: costEstimates,
    }),
  })
  .transform(
    ({
      bill: {
        latestAction,
        sponsors,
        policyArea,
        legislationUrl,
        actions,
        cosponsors,
        summaries,
        cboCostEstimates,
        ...bill
      },
    }) => ({
      ...bill,
      latestActionDate: latestAction?.actionDate ?? null,
      latestActionText: latestAction?.text ?? null,
      sponsorBioguideId: sponsors[0]?.bioguideId ?? null,
      policyArea: policyArea?.name ?? null,
      sourceUrl: legislationUrl,
      actionCount: actions?.count ?? 0,
      /** Includes cosponsors who withdrew, because the cosponsor list does too. */
      cosponsorCount: cosponsors?.countIncludingWithdrawnCosponsors ?? 0,
      summaryCount: summaries?.count ?? 0,
      costEstimates: cboCostEstimates.read,
      /** How many the API sent in a form that the site cannot read. They are not stored. */
      costEstimatesDropped: cboCostEstimates.dropped,
    }),
  );

export type BillDetail = z.infer<typeof billDetail>;

export const billActionsPage = z
  .object({
    actions: z.array(
      z
        .object({
          actionDate: z.iso.date(),
          actionTime: z.string().nullable().default(null),
          // Some introductions recorded by the Library of Congress have no text.
          text: z.string().nullable().default(null),
          type: z.string().nullable().default(null),
          actionCode: z.string().nullable().default(null),
          // Actions recorded by the Senate name their source and give no code for it.
          sourceSystem: z
            .object({ code: z.int().nullish(), name: z.string().nullish() })
            .nullish(),
          recordedVotes: orEmpty(
            z.array(
              z.object({
                chamber: z.string(),
                congress: z.int(),
                date: z.string(),
                rollNumber: z.int(),
                sessionNumber: z.int(),
                // These are the two hosts that publish roll-call votes.
                url: webAddress(/^(clerk\.house\.gov|www\.senate\.gov)$/),
              }),
            ),
          ),
        })
        .transform(({ sourceSystem, ...action }) => ({
          ...action,
          sourceSystemCode: sourceSystem?.code ?? null,
          sourceSystemName: sourceSystem?.name ?? null,
        })),
    ),
    pagination,
  })
  .transform((body) => toPage(body.actions, body.pagination));

export type BillActionItem = z.infer<typeof billActionsPage>["items"][number];

export const billCosponsorsPage = z
  .object({
    cosponsors: z.array(
      z
        .object({
          bioguideId: z.string(),
          sponsorshipDate: z.iso.date(),
          isOriginalCosponsor: z.boolean(),
          sponsorshipWithdrawnDate: z.iso.date().nullable().default(null),
        })
        .transform(({ sponsorshipWithdrawnDate, ...cosponsor }) => ({
          ...cosponsor,
          withdrawnDate: sponsorshipWithdrawnDate,
        })),
    ),
    pagination,
  })
  .transform((body) => toPage(body.cosponsors, body.pagination));

export type BillCosponsorItem = z.infer<
  typeof billCosponsorsPage
>["items"][number];

export const billSummariesPage = z
  .object({
    summaries: z.array(
      z
        .object({
          versionCode: z.string(),
          actionDate: z.iso.date(),
          actionDesc: z.string(),
          text: z.string(),
          updateDate: z.string(),
        })
        .transform(({ text, ...summary }) => ({ ...summary, textHtml: text })),
    ),
    pagination,
  })
  .transform((body) => toPage(body.summaries, body.pagination));

export type BillSummaryItem = z.infer<
  typeof billSummariesPage
>["items"][number];
