import {
  NOMINATION_RULES_VERSION,
  nominationOutcome,
} from "../src/congress/nomination-outcome";
import {
  nominationActions,
  nominationPositions,
  nominations,
} from "../src/db/schema";
import type { Tx } from "../src/ingest/types";

// Made-up nominations, whose titles say so. Each state of the page has one, and the civilian
// ones without an outcome fill a second page. They are enough for the other outcomes to have a
// share too small to see in the bar. Seven are confirmed, so that the page has a middle number of
// days, and one vote confirmed two of them, more than any other.

type Seed = {
  number: number;
  receivedOn?: string;
  organization?: string;
  description?: string;
  posts?: { title?: string; intro?: string; count: number }[];
  isMilitary?: boolean;
  isList?: boolean;
  /** Listed, with the detail still to be loaded. */
  isWaiting?: boolean;
  /** Loaded, with a change still to be loaded. */
  hasUpdate?: boolean;
  /** The one action after the referral. */
  final?: { code: string; on: string; text: string };
};

const officer = (number: number) =>
  `Test Nominee ${number}, of Ohio, to be a Test Officer, vice Test Former, resigned.`;

const seeds: Seed[] = [
  {
    number: 90001,
    receivedOn: "2026-06-01",
    description: officer(90001),
    final: {
      code: "S05310",
      on: "2026-12-10",
      text: "Confirmed by the Senate by Yea-Nay Vote. 53 - 47. Record Vote Number: 90001.",
    },
  },
  {
    number: 90002,
    receivedOn: "2026-06-02",
    description: officer(90002),
    final: {
      code: "S05315",
      on: "2026-12-11",
      text: "Nomination disapproved by the Senate by Yea-Nay Vote. 44 - 54. Record Vote Number: 90999.",
    },
  },
  {
    number: 90003,
    receivedOn: "2026-06-03",
    description: officer(90003),
    final: {
      code: "S05330",
      on: "2026-11-09",
      text: "Received message of withdrawal of nomination from the President.",
    },
  },
  {
    number: 90004,
    receivedOn: "2025-06-04",
    organization: "Test Bank",
    description: officer(90004),
    posts: [
      { title: "Test Governor", count: 1 },
      { title: "Test Alternate Governor", count: 1 },
    ],
    final: {
      code: "S05335",
      on: "2026-01-03",
      text: "Returned to the President under the provisions of Senate Rule XXXI.",
    },
  },
  {
    number: 90005,
    receivedOn: "2026-06-05",
    organization: "Foreign Service",
    isList: true,
    posts: [
      { intro: "The following-named Test Members of the Service:", count: 139 },
    ],
  },
  {
    number: 90006,
    receivedOn: "2026-06-06",
    description: officer(90006),
    isWaiting: true,
  },
  {
    number: 90009,
    receivedOn: "2026-06-07",
    description: officer(90009),
    hasUpdate: true,
    final: {
      code: "S05310",
      on: "2026-12-12",
      text: "Confirmed by the Senate by Voice Vote.",
    },
  },
  {
    // It left Congress.gov's list before its details were loaded, as the summary below says.
    number: 90010,
    receivedOn: "2026-06-08",
    description: officer(90010),
    isWaiting: true,
  },
  ...[
    { number: 90011, receivedOn: "2026-08-16" },
    {
      number: 90012,
      receivedOn: "2026-07-17",
      organization: "Test Commission",
    },
    { number: 90013, receivedOn: "2026-06-09", vote: 90997 },
    { number: 90014, receivedOn: "2026-06-09", vote: 90997 },
    { number: 90015, receivedOn: "2026-05-18" },
    { number: 90016, receivedOn: "2026-04-28" },
  ].map(({ vote, ...seed }) => ({
    ...seed,
    description: officer(seed.number),
    final: {
      code: "S05310",
      on: "2026-09-15",
      text: `Confirmed by the Senate by ${vote ? `Yea-Nay Vote. 53 - 47. Record Vote Number: ${vote}` : "Voice Vote"}.`,
    },
  })),
  { number: 90007, organization: "Air Force", isMilitary: true },
  { number: 90008, organization: "Navy", isMilitary: true },
  ...Array.from({ length: 84 }, (_, index) => ({
    number: 90101 + index,
    description: officer(90101 + index),
  })),
];

/** What the last run said: one entry it could not read, and a detail that was behind the list. */
export const nominationsSummary = {
  listed: seeds.length,
  military: 2,
  fetched: 1,
  failed: 0,
  failedIds: [],
  newFailures: 0,
  lagging: 1,
  laggingIds: ["119 PN90009 (without the latest action)"],
  pending: 2,
  rejected: 1,
  malformedOrganizations: 0,
  malformedDescriptions: 0,
  malformedLatestActions: 0,
  malformedPositionFields: 0,
  outcomesRead: 94,
  unknownAfterOutcome: 0,
  outcomeOnlyInText: 0,
  split: 0,
  unlisted: 1,
  unlistedIds: ["119 PN90010"],
  requests: 4,
  stoppedBy: null,
};

export async function insertNominations(tx: Tx) {
  for (const {
    number,
    receivedOn = "2026-05-01",
    organization = "Department of Tests",
    description = null,
    posts = [{ title: "Test Officer", count: 1 }],
    isMilitary = false,
    isList = false,
    isWaiting = false,
    hasUpdate = false,
    final,
  } of seeds) {
    const isLoaded = !isMilitary && !isWaiting;
    const referral = {
      actionCode: "S05120",
      actedOn: receivedOn,
      text: "Received in the Senate and referred to the Committee on Tests.",
    };
    const actions = [
      ...(final
        ? [{ actionCode: final.code, actedOn: final.on, text: final.text }]
        : []),
      referral,
    ];
    const hasActions = isLoaded && !isList;
    const [row] = await tx
      .insert(nominations)
      .values({
        congress: 119,
        number,
        partNumber: 0,
        citation: `PN${number}`,
        isMilitary,
        isList: isLoaded ? isList : null,
        organization,
        description,
        receivedOn,
        latestActionOn: final?.on ?? receivedOn,
        latestActionText: final?.text ?? referral.text,
        ...(hasActions && {
          ...nominationOutcome(119, actions),
          rulesVersion: NOMINATION_RULES_VERSION,
        }),
        listUpdateDate: "2026-12-01T00:00:00Z",
        needsDetail: isWaiting || hasUpdate,
      })
      .returning({ id: nominations.id });
    if (!row || !isLoaded) continue;
    await tx.insert(nominationPositions).values(
      posts.map(({ title, intro, count }, index) => ({
        nominationId: row.id,
        ordinal: index + 1,
        positionTitle: title ?? null,
        introText: intro ?? null,
        nomineeCount: count,
      })),
    );
    if (!hasActions) continue;
    await tx.insert(nominationActions).values(
      actions.map((action, position) => ({
        ...action,
        nominationId: row.id,
        position,
      })),
    );
  }
}
