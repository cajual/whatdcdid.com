import { z } from "zod";
import { orEmpty } from "./schemas";

// The nominations in the Congress.gov API. docs/wiki/integration-nominations.md describes the
// endpoints and what they do that you might not expect.

export type NominationKey = {
  congress: number;
  number: number;
  /** 0 for a nomination that has not been split. */
  partNumber: number;
};

/** "PN937-3", as Congress.gov writes it. */
export function nominationCitation({ number, partNumber }: NominationKey) {
  return `PN${number}${partNumber > 0 ? `-${partNumber}` : ""}`;
}

/** Without the part, a nomination that was split answers with a leftover about someone else. */
export function nominationPath({
  congress,
  number,
  partNumber,
}: NominationKey): string {
  return `/nomination/${congress}/${number}${partNumber > 0 ? `-${partNumber}` : ""}`;
}

// Postgres text cannot hold a NUL.
const text = z.string().regex(/^[^\0]+$/);

/**
 * A field that a nomination can lack. One that is missing, null, or empty is null, and one that
 * is malformed is undefined, so that it costs the field and not the nomination.
 */
const optional = <T>(schema: z.ZodType<T>) =>
  z
    .unknown()
    .optional()
    .transform((value): T | null | undefined =>
      value === undefined || value === null || value === ""
        ? null
        : schema.safeParse(value).data,
    );

/** Strict, unlike `optional(text)`: only an absent or empty text is null. */
const textOrNull = z
  .union([z.literal(""), text])
  .nullish()
  .transform((value) => value || null);

// What tells one nomination from another, and its place in the list. The part is text with a
// leading zero, such as "03".
const key = {
  congress: z.int().positive(),
  number: z.int().positive(),
  partNumber: z
    .string()
    .regex(/^\d{1,4}$/)
    .transform(Number),
  // In the one form that the API also takes as a limit, in which order as text is order in time.
  updateDate: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/),
};

const listItem = z
  .object({
    ...key,
    citation: text,
    // Exactly one of the two, so that neither kind is ever assumed.
    nominationType: z.union([
      z.strictObject({ isMilitary: z.literal(true) }).transform(() => true),
      z.strictObject({ isCivilian: z.literal(true) }).transform(() => false),
    ]),
    organization: optional(text),
    description: optional(text),
    receivedDate: z.iso.date(),
    latestAction: optional(
      z.object({ actionDate: z.iso.date(), text: textOrNull }),
    ),
  })
  .refine((item) => item.citation === nominationCitation(item), {
    error: "the citation is that of another nomination",
  })
  .transform(({ nominationType, receivedDate, updateDate, ...item }) => ({
    ...item,
    isMilitary: nominationType,
    receivedOn: receivedDate,
    listUpdateDate: updateDate,
  }));

export type NominationListItem = z.infer<typeof listItem>;

/**
 * An entry that is malformed has a null `item`, so that it costs one nomination and not the
 * list. One without a readable number, part, or update time fails the page: the list could then
 * not be checked for gaps.
 */
export const nominationListPage = z
  .object({
    nominations: z.array(
      z.unknown().transform((entry, ctx) => {
        const found = z.object(key).safeParse(entry);
        if (!found.success) {
          ctx.issues.push({
            code: "custom",
            input: entry,
            message: "no readable number, part, or update time",
          });
          return z.NEVER;
        }
        return {
          key: found.data,
          item: listItem.safeParse(entry).data ?? null,
        };
      }),
    ),
    pagination: z.object({ count: z.int().nonnegative() }),
  })
  .transform(({ nominations, pagination: { count } }) => ({
    entries: nominations,
    count,
  }));

/** Congress.gov calls these nominees, but each is a post, or a list of people for one. */
const position = z.object({
  ordinal: z.int().nonnegative(),
  positionTitle: optional(text),
  organization: optional(text),
  introText: optional(text),
  nomineeCount: optional(z.int().nonnegative()),
});

export type NominationPosition = z.infer<typeof position>;

export const nominationDetail = z
  .object({
    nomination: z.object({
      ...key,
      // Only a list has the field.
      isList: z
        .boolean()
        .nullish()
        .transform((isList) => isList ?? false),
      // Absent without any.
      actions: z.object({ count: z.int().nonnegative() }).nullish(),
      nominees: orEmpty(z.array(position)),
    }),
  })
  .transform(({ nomination: { nominees, actions, ...nomination } }) => ({
    ...nomination,
    actionCount: actions?.count ?? 0,
    positions: nominees,
  }));

export type NominationDetail = z.infer<typeof nominationDetail>;

const nominationAction = z
  .object({
    actionCode: z.string().nullable().default(null),
    actionDate: z.iso.date(),
    text: textOrNull,
    type: z.string().nullable().default(null),
  })
  .transform(({ actionDate, ...action }) => ({
    ...action,
    actedOn: actionDate,
  }));

export type NominationAction = z.infer<typeof nominationAction>;

/** Strict, because an action left out could be the one that decides the outcome. */
export const nominationActionsPage = z
  .object({
    actions: z.array(nominationAction),
    pagination: z.object({ count: z.int().nonnegative() }),
  })
  .transform(({ actions, pagination: { count } }) => ({ actions, count }));
