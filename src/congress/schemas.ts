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
const billNumber = z
  .string()
  .regex(/^[1-9]\d*$/)
  .transform(Number);

const pagination = z.object({ next: z.string().optional() });

/** Leaves `next` out on the last page, so that "absent" has one form. */
function toPage<Item>(
  items: Item[],
  { next }: z.infer<typeof pagination>,
): { items: Item[]; next?: string } {
  return next === undefined ? { items } : { items, next };
}

export const memberListPage = z
  .object({
    members: z.array(
      z
        .object({
          bioguideId: z.string(),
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
      bioguideId: z.string(),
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
    .object({ actionDate: z.iso.date(), text: z.string() })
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

export const billDetail = z
  .object({
    bill: z.object({
      ...billFields,
      // The table holds one sponsor, so a second one is an error and is never dropped.
      sponsors: z
        .array(z.object({ bioguideId: z.string() }))
        .max(1)
        .default([]),
      policyArea: z.object({ name: z.string() }).optional(),
      laws: z
        .array(z.object({ type: z.string(), number: z.string() }))
        .default([]),
      // Pages link to this address, so only an https address on Congress.gov is accepted.
      legislationUrl: z.url({
        protocol: /^https$/,
        hostname: /^www\.congress\.gov$/,
      }),
      // The API leaves out the key of a list that is empty.
      actions: listCount.optional(),
      cosponsors: z
        .object({ countIncludingWithdrawnCosponsors: z.int() })
        .optional(),
      summaries: listCount.optional(),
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
          text: z.string(),
          type: z.string().nullable().default(null),
          actionCode: z.string().nullable().default(null),
          // Actions recorded by the Senate name their source and give no code for it.
          sourceSystem: z
            .object({ code: z.int().optional(), name: z.string().optional() })
            .optional(),
          recordedVotes: z
            .array(
              z.object({
                chamber: z.string(),
                congress: z.int(),
                date: z.string(),
                rollNumber: z.int(),
                sessionNumber: z.int(),
                // Pages link to this address too. These are the two hosts that publish
                // roll-call votes.
                url: z.url({
                  protocol: /^https$/,
                  hostname: /^(clerk\.house\.gov|www\.senate\.gov)$/,
                }),
              }),
            )
            .default([]),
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
