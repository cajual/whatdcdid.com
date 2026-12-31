import type { StoredVote } from "../../src/congress/votes";
import type { Db } from "../../src/db/client";
import { storeVote } from "../../src/ingest/sources/votes";

// Made-up votes for the tests of how the parties and members voted.

export type Position = StoredVote["positions"][number];

/** This many of a party casting one vote, by names such as "D1". The numbers go on from `from`. */
export const cast = (
  party: string,
  count: number,
  cast: Position["cast"],
  from = 1,
): Position[] =>
  Array.from({ length: count }, (_, index) => {
    const id = `${party}00000${from + index}`;
    return {
      bioguideId: id,
      name: `Record ${id}`,
      party,
      state: "OH",
      cast,
      castText: cast,
    };
  });

/** Stores a House vote on passage, held on 1 June 2025, unless the fields say otherwise. */
export async function addVote(
  db: Db,
  number: number,
  positions: Position[],
  fields: Partial<StoredVote> = {},
) {
  await db.transaction((tx) =>
    storeVote(tx, {
      congress: 119,
      chamber: "house",
      session: 1,
      number,
      votedOn: "2025-06-01",
      votedAt: null,
      question: "On Passage",
      resultText: "Passed",
      voteType: null,
      requirement: null,
      tieBreaker: null,
      bill: null,
      amendment: null,
      subject: null,
      sourceUrl: "https://clerk.house.gov/x",
      listStamp: "x",
      positions,
      ...fields,
    }),
  );
}

/** Votes of several kinds, months, and chambers, two of which are never counted. */
export async function addSeveral(db: Db) {
  const split = [
    ...cast("D", 3, "yea"),
    ...cast("D", 1, "nay", 4),
    ...cast("R", 4, "nay"),
  ];
  await addVote(db, 1, split);
  await addVote(db, 2, split, { votedOn: "2025-06-30" });
  await addVote(db, 3, [...cast("D", 2, "yea"), ...cast("R", 2, "yea")], {
    votedOn: "2025-07-01",
    question: "On Agreeing to the Amendment",
  });
  await addVote(
    db,
    4,
    [...cast("D", 1, "present"), ...cast("R", 1, "present")],
    {
      voteType: "Quorum",
      question: "Call of the House",
    },
  );
  await addVote(db, 5, cast("R", 2, "yea"));
  await addVote(db, 6, cast("D", 2, "other"), {
    question: "Election of the Speaker",
    resultText: "Somebody",
  });
  await addVote(db, 1, split, {
    chamber: "senate",
    question: "On the Cloture Motion",
    votedOn: "2025-06-30",
  });
}
