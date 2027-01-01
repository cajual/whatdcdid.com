import { count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { bills } from "../db/schema";
import { lastUpdated } from "../ingest/freshness";
import type { LabelCounts } from "../lib/topic-pages";
import { type Topic, topicOfPolicyArea, topics } from "../lib/topics";
import { type BillRow, displayStageSql, type Page } from "./bill-rows";
import {
  awaitingUpdateSql,
  listBills,
  type StageCount,
  type StageFilter,
  stageCounts,
  stagesOf,
} from "./bills";
import { isStorable } from "./bounds";
import { inSnapshot } from "./snapshot";

// What a topic is, and what its numbers leave out, is in docs/wiki/topics.md.

export interface TopicCount {
  topic: Topic;
  count: number;
  /** Signed, or passed over a veto. */
  laws: number;
  awaitingUpdate: number;
}

const lawsSql = sql<number>`(count(*) filter (where ${displayStageSql} in ${stagesOf("became-law")}))::int`;

const waitingSql = sql<number>`(count(*) filter (where ${bills.detailVersion} is null))::int`;

/** Every topic with its bills in one Congress, and how many bills have none. */
export async function countTopics(
  db: Db,
  congress: number,
): Promise<{ counts: TopicCount[]; labels: LabelCounts }> {
  const rows = isStorable(congress)
    ? await db
        .select({
          policyArea: bills.policyArea,
          count: count(),
          laws: lawsSql,
          awaitingUpdate: awaitingUpdateSql,
          waiting: waitingSql,
        })
        .from(bills)
        .where(eq(bills.congress, congress))
        .groupBy(bills.policyArea)
    : [];
  const labels = { total: 0, labeled: 0, waiting: 0 };
  for (const row of rows) {
    labels.total += row.count;
    labels.waiting += row.waiting;
    if (topicOfPolicyArea(row.policyArea)) labels.labeled += row.count;
  }
  const counts = topics.map((topic) => {
    const row = rows.find(({ policyArea }) => policyArea === topic.policyArea);
    return {
      topic,
      count: row?.count ?? 0,
      laws: row?.laws ?? 0,
      awaitingUpdate: row?.awaitingUpdate ?? 0,
    };
  });
  return { counts, labels };
}

/** What the page of all topics shows, in one snapshot. */
export function topicsPage(
  db: Db,
  congress: number,
): Promise<{
  counts: TopicCount[];
  labels: LabelCounts;
  updated: Date | null;
}> {
  return inSnapshot(db, async (snapshot) => {
    const [counted, updated] = await Promise.all([
      countTopics(snapshot, congress),
      lastUpdated(snapshot, ["bills"]),
    ]);
    return { ...counted, updated };
  });
}

/** What the page of one topic shows, in one snapshot. */
export function topicPage(
  db: Db,
  {
    congress,
    policyArea,
    stage,
    page,
  }: {
    congress: number;
    policyArea: string;
    stage?: StageFilter | undefined;
    page: number;
  },
): Promise<{
  bills: Page<BillRow>;
  /** At every stage, whatever the one asked for. */
  stages: StageCount[];
  labels: LabelCounts;
  updated: Date | null;
}> {
  return inSnapshot(db, async (snapshot) => {
    const [bills, stages, { labels }, updated] = await Promise.all([
      listBills(snapshot, { congress, policyArea, stage, page }),
      stageCounts(snapshot, { congress, policyArea }),
      countTopics(snapshot, congress),
      lastUpdated(snapshot, ["bills"]),
    ]);
    return { bills, stages, labels, updated };
  });
}
