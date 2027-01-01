import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
  courtOpinionRevisions,
  courtOpinions,
  explainers as explainersTable,
  ingestRuns,
} from "../../db/schema";
import {
  classifyCallError,
  type Discarded,
  describeCallError,
  type ExplainerClient,
  explainOpinion,
  isTooLarge,
} from "../../explainers/model";
import { fetchOpinionPdf, OpinionPdfError } from "../../explainers/opinion-pdf";
import type { OpinionFacts } from "../../explainers/prompt";
import {
  EXPLAINER_PROMPT_VERSION,
  type ExplainerBody,
  type ExplainerKind,
  opinionKey,
} from "../../lib/explainers";
import { IncompleteRun, type Source } from "../types";

// The rules, what each count means, and what a run can cost are in
// docs/wiki/integration-explainers.md.

const id = "explainers";
const kind: ExplainerKind = "court-opinion";
// An opinion counts once its PDF is asked for.
const maxPerRun = 5;
const maxFailuresInARow = 3;
const dayMs = 24 * 60 * 60 * 1000;
// The most requests to the model in any 24 hours, which bounds what the source can cost.
const maxRequestsPerDay = 30;

/** Why an opinion got no explanation in a run. */
type Reason =
  | Discarded
  /** The file is not there, or is not a PDF. */
  | "pdfFailed"
  /** The Court's site gave no answer or a server error. */
  | "pdfUnavailable"
  /** The API gave no answer, was overloaded, or limits our rate. */
  | "unavailable"
  /** Our limit on time ended the request. */
  | "timedOut"
  /** The API said that it cannot use the document. */
  | "rejected"
  /** A fault in our code. */
  | "unexpected";

// These can be over by the next run.
const passing: string[] = [
  "pdfUnavailable",
  "unavailable",
  "timedOut",
] satisfies Reason[];
// These are tried again after a day. Every other failure lasts: the same document would fail
// again and cost as much, so it is tried again only when what is sent changes.
const retriedDaily: string[] = ["pdfFailed", "unexpected"] satisfies Reason[];

interface Candidate {
  key: string;
  facts: OpinionFacts;
  pdfUrl: string;
  /** Of what the database has on the opinion, so that a change shows without a download. */
  recordHash: string;
  stored: { promptVersion: number; sourceHash: string } | null;
}

/** An opinion's last failure. A run's summary holds it as the fields with spaces between them. */
interface Failure {
  reason: string;
  at: Date;
  /** The start of the candidate's `recordHash`. */
  record: string;
  /**
   * The last document that the API or our limits turned down, as the start of the hash of what
   * would be sent, and why. A failure that says nothing about the document, such as a failed
   * download, leaves both as they were. `-` if there is none.
   */
  content: string;
  verdict: string;
}

function sha256(...parts: (string | Buffer)[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
}

/**
 * `source_hash` has two parts. The first is the hash of what the model is given: the facts and
 * the bytes of the PDF. The second is the candidate's `recordHash`.
 */
const sourceHashOf = (candidate: Candidate, pdf: Buffer): string =>
  `${sha256(JSON.stringify(candidate.facts), "\n", pdf)}.${candidate.recordHash}`;

const contentPart = (sourceHash: string) => sourceHash.split(".")[0] ?? "";

/** Enough of a hash to tell two versions of one opinion apart. */
const shorten = (hash: string) => hash.slice(0, 12);

/** The opinions without an explanation that is up to date, the newest decision first. */
async function findCandidates(db: Db): Promise<Candidate[]> {
  const rows = await db
    .select({
      term: courtOpinions.term,
      rNumber: courtOpinions.rNumber,
      pdfUrl: courtOpinions.pdfUrl,
      caseName: courtOpinions.caseName,
      docketNumber: courtOpinions.docketNumber,
      decidedOn: courtOpinions.decidedOn,
      courtSummary: courtOpinions.courtSummary,
      // The Court can revise a file without giving it another address.
      lastRevisedOn: sql<string | null>`(
        select max(${courtOpinionRevisions.revisedOn})::text
        from ${courtOpinionRevisions}
        where ${courtOpinionRevisions.term} = ${courtOpinions.term}
          and ${courtOpinionRevisions.rNumber} = ${courtOpinions.rNumber}
      )`,
      promptVersion: explainersTable.promptVersion,
      sourceHash: explainersTable.sourceHash,
    })
    .from(courtOpinions)
    .leftJoin(
      explainersTable,
      and(
        eq(explainersTable.subjectKind, kind),
        eq(
          explainersTable.subjectKey,
          sql`${courtOpinions.term} || '-' || ${courtOpinions.rNumber}`,
        ),
      ),
    )
    .orderBy(
      desc(courtOpinions.decidedOn),
      desc(courtOpinions.term),
      desc(courtOpinions.rNumber),
    );
  return rows
    .map((row): Candidate => {
      const { pdfUrl, lastRevisedOn, promptVersion, sourceHash } = row;
      const facts: OpinionFacts = {
        caseName: row.caseName,
        docketNumber: row.docketNumber,
        decidedOn: row.decidedOn,
        courtSummary: row.courtSummary,
      };
      return {
        key: opinionKey(row),
        facts,
        pdfUrl,
        recordHash: sha256(JSON.stringify([facts, pdfUrl, lastRevisedOn])),
        stored:
          promptVersion === null || sourceHash === null
            ? null
            : { promptVersion, sourceHash },
      };
    })
    .filter(
      ({ stored, recordHash }) =>
        stored?.promptVersion !== EXPLAINER_PROMPT_VERSION ||
        stored.sourceHash.split(".")[1] !== recordHash,
    );
}

/**
 * The last failure of each candidate under these instructions. The table has no column for them,
 * so the summary of a run in `ingest_runs` carries them to the next, as in `votes`. Runs without
 * a key or a summary are passed over.
 */
async function readFailures(
  db: Db,
  candidates: Candidate[],
): Promise<Map<string, Failure>> {
  const [last] = await db
    .select({ failures: sql<unknown>`${ingestRuns.summary} -> 'failures'` })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, id),
        isNotNull(sql`${ingestRuns.summary} -> 'failures'`),
      ),
    )
    .orderBy(desc(ingestRuns.startedAt), desc(ingestRuns.id))
    .limit(1);
  const keys = new Set(candidates.map(({ key }) => key));
  const failures = new Map<string, Failure>();
  for (const entry of Array.isArray(last?.failures) ? last.failures : []) {
    const [key = "", reason = "", at = "", version, ...rest] =
      String(entry).split(" ");
    const [record = "", content = "-", verdict = "-"] = rest;
    if (!keys.has(key) || version !== `v${EXPLAINER_PROMPT_VERSION}`) continue;
    failures.set(key, { reason, at: new Date(at), record, content, verdict });
  }
  return failures;
}

const failureEntry = (
  key: string,
  { reason, at, record, content, verdict }: Failure,
): string =>
  `${key} ${reason} ${at.toISOString()} v${EXPLAINER_PROMPT_VERSION} ${record} ${content} ${verdict}`;

/** Whether the same document would fail again. */
const isLasting = (reason: string) =>
  reason !== "-" && !passing.includes(reason) && !retriedDaily.includes(reason);

/** The failure to remember when `reason` follows `previous`. */
function nextFailure(
  previous: Failure | undefined,
  reason: Reason,
  tried: { at: Date; record: string; content: string },
): Failure {
  // Without a hash there is no document that the verdict could be about.
  const isVerdict =
    tried.content !== "-" && (reason === "timedOut" || isLasting(reason));
  if (!isVerdict) {
    const { content = "-", verdict = "-" } = previous ?? {};
    return { ...tried, reason, content, verdict };
  }
  const isSecondTimeout =
    reason === "timedOut" &&
    previous?.verdict === "timedOut" &&
    previous.content === tried.content;
  const verdict = isSecondTimeout ? "timedOutTwice" : reason;
  return { ...tried, reason: verdict, verdict };
}

/** Stores one explainer, or its new hash, in a statement of its own. */
async function store(db: Db, { key, sourceHash, explanation }: Written) {
  if (explanation) {
    const values = {
      ...explanation,
      promptVersion: EXPLAINER_PROMPT_VERSION,
      sourceHash,
    };
    await db
      .insert(explainersTable)
      .values({ subjectKind: kind, subjectKey: key, ...values })
      .onConflictDoUpdate({
        target: [explainersTable.subjectKind, explainersTable.subjectKey],
        set: values,
      });
    return;
  }
  await db
    .update(explainersTable)
    .set({ sourceHash })
    .where(
      and(
        eq(explainersTable.subjectKind, kind),
        eq(explainersTable.subjectKey, key),
      ),
    );
}

/**
 * The opinions to try, in order: those that have not failed, then the others, the oldest failure
 * first. One that fails every time therefore never holds up another.
 */
function orderCandidates(
  candidates: Candidate[],
  failures: Map<string, Failure>,
  now: Date,
): Candidate[] {
  /** The failure, unless the database has something new on the opinion since. */
  const failureOf = ({ key, recordHash }: Candidate) => {
    const failure = failures.get(key);
    return failure?.record === shorten(recordHash) ? failure : undefined;
  };
  const failedAt = (candidate: Candidate) =>
    Number(failureOf(candidate)?.at ?? 0);
  return candidates
    .filter((candidate) => {
      const failure = failureOf(candidate);
      if (!failure || passing.includes(failure.reason)) return true;
      return (
        retriedDaily.includes(failure.reason) &&
        now.getTime() - failure.at.getTime() >= dayMs
      );
    })
    .sort((a, b) => failedAt(a) - failedAt(b));
}

/**
 * How many requests the runs of the last 24 hours sent, by their summaries. A run that left no
 * summary crashed or was killed and may have sent its five, so it counts as five.
 */
async function countRecentRequests(db: Db, now: Date): Promise<number> {
  const runs = await db
    .select({
      summary: ingestRuns.summary,
      startedAt: ingestRuns.startedAt,
    })
    .from(ingestRuns)
    .where(
      and(
        eq(ingestRuns.source, id),
        // One that was skipped because another was running sent nothing.
        inArray(ingestRuns.status, ["running", "succeeded", "failed"]),
        // By its end, because its last request can come long after its start.
        gt(
          sql`coalesce(${ingestRuns.finishedAt}, ${ingestRuns.startedAt})`,
          sql`${new Date(now.getTime() - dayMs).toISOString()}::timestamptz`,
        ),
      ),
    );
  let sent = 0;
  for (const { summary, startedAt } of runs) {
    // A run without a summary has an empty one, and so does the run in progress.
    if (Object.keys(summary).length > 0) sent += Number(summary.requests ?? 0);
    else if (startedAt.getTime() !== now.getTime()) sent += maxPerRun;
  }
  return sent;
}

type Written = {
  key: string;
  sourceHash: string;
  /** Null if the file is the same as before, so that only the hash of the record is new. */
  explanation: { body: ExplainerBody; model: string; generatedAt: Date } | null;
};

type Outcome =
  | { kind: "finished"; written: Written }
  | { kind: "failed"; reason: Reason; content: string }
  /** What would be sent is what failed before, although the record changed. */
  | { kind: "held"; failure: Failure }
  /** The fault is not the document's, so the opinion stays as it was. */
  | { kind: "stopped"; by: "account" | "rejections"; error: string };

type StopReason =
  | "budget"
  | "daily cap"
  | "deadline"
  | "failures"
  | "account"
  | "rejections"
  | "error";

/** Postgres's own reason. Drizzle's message holds the whole text. */
function describeStoreError(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  return error.cause instanceof Error ? error.cause.message : error.name;
}

/** Writes explanations of the Supreme Court's opinions with a model. */
export const explainers: Source = {
  id,
  async run(ctx) {
    const candidates = await findCandidates(ctx.db);
    if (!ctx.explainerClient) {
      return { skipped: "no key", waiting: candidates.length };
    }
    const client: ExplainerClient = ctx.explainerClient;

    const failures = await readFailures(ctx.db, candidates);
    const queue = orderCandidates(candidates, failures, ctx.now);
    const requestsLeft =
      maxRequestsPerDay - (await countRecentRequests(ctx.db, ctx.now));

    const counts: Record<Reason, number> = {
      refused: 0,
      cutOff: 0,
      schemaFailed: 0,
      invalid: 0,
      tooLarge: 0,
      pdfFailed: 0,
      pdfUnavailable: 0,
      unavailable: 0,
      timedOut: 0,
      rejected: 0,
      unexpected: 0,
    };
    const used = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    let written = 0;
    let unchanged = 0;
    let requests = 0;
    let tried = 0;
    let heldBack = candidates.length - queue.length;
    let failuresInARow = 0;
    let stoppedBy: StopReason | null = null;
    // Fails the run. What is written by then is kept, because it has been paid for.
    let runError: string | null = null;
    let firstRejection: string | null = null;

    async function explain(candidate: Candidate): Promise<Outcome> {
      const { key, facts, stored } = candidate;
      let content = "-";
      const failed = (reason: Reason): Outcome => ({
        kind: "failed",
        reason,
        content,
      });
      let pdf: Buffer | null;
      try {
        pdf = await fetchOpinionPdf(ctx, candidate.pdfUrl);
      } catch (error) {
        if (!(error instanceof OpinionPdfError)) {
          runError = `explainers: unexpected ${describeCallError(error)} for ${key}`;
          return failed("unexpected");
        }
        return failed(error.isTransient ? "pdfUnavailable" : "pdfFailed");
      }
      if (!pdf) return failed("tooLarge");
      const sourceHash = sourceHashOf(candidate, pdf);
      if (
        stored?.promptVersion === EXPLAINER_PROMPT_VERSION &&
        contentPart(stored.sourceHash) === contentPart(sourceHash)
      ) {
        return {
          kind: "finished",
          written: { key, sourceHash, explanation: null },
        };
      }
      content = shorten(sourceHash);
      const failure = failures.get(key);
      if (failure?.content === content && isLasting(failure.verdict)) {
        return { kind: "held", failure };
      }
      if (isTooLarge(pdf)) return failed("tooLarge");

      requests += 1;
      try {
        const result = await explainOpinion(client, pdf, facts);
        used.inputTokens += result.usage.inputTokens;
        used.outputTokens += result.usage.outputTokens;
        used.cacheReadTokens += result.usage.cacheReadTokens;
        if (result.kind === "discarded") return failed(result.reason);
        const { body, model } = result;
        const explanation = { body, model, generatedAt: ctx.clock() };
        return {
          kind: "finished",
          written: { key, sourceHash, explanation },
        };
      } catch (error) {
        const described = describeCallError(error);
        const failure = classifyCallError(error);
        switch (failure) {
          case "account":
            return {
              kind: "stopped",
              by: "account",
              error: `the API refused the account or the request: ${described}`,
            };
          case "temporary":
            return failed("unavailable");
          case "timedOut":
            return failed("timedOut");
          case "rejected":
            firstRejection ??= `${key}: ${described}`;
            if (requests === 2 && counts.rejected === 1) {
              counts.rejected += 1;
              return {
                kind: "stopped",
                by: "rejections",
                error: `the API rejected the first two documents, so the fault is probably in the account or the request: ${described}`,
              };
            }
            return failed("rejected");
          case "unexpected":
            runError = `explainers: unexpected ${described} for ${key}`;
            return failed("unexpected");
          case "tooLarge":
            return failed("tooLarge");
        }
      }
    }

    function whyStop(): StopReason | null {
      if (runError !== null) return "error";
      if (failuresInARow === maxFailuresInARow) return "failures";
      if (tried === maxPerRun) return "budget";
      if (requests >= requestsLeft) return "daily cap";
      return ctx.clock() >= ctx.deadline ? "deadline" : null;
    }

    for (const candidate of queue) {
      stoppedBy = whyStop();
      if (stoppedBy) break;
      tried += 1;
      let outcome = await explain(candidate);
      const record = shorten(candidate.recordHash);
      if (outcome.kind === "stopped") {
        runError = `explainers: ${outcome.error}`;
        stoppedBy = outcome.by;
        break;
      }
      if (outcome.kind === "finished") {
        // At once and outside `tx`: the answer is paid for, so a run that is killed later must
        // not lose it, and no table may stay locked during the next request.
        try {
          await store(ctx.db, outcome.written);
        } catch (error) {
          runError = `explainers: could not store ${candidate.key}: ${describeStoreError(error)}`;
          const content = shorten(outcome.written.sourceHash);
          outcome = { kind: "failed", reason: "unexpected", content };
        }
      }
      if (outcome.kind === "finished") {
        if (outcome.written.explanation) written += 1;
        else unchanged += 1;
        failures.delete(candidate.key);
        failuresInARow = 0;
      } else if (outcome.kind === "held") {
        // With the new hash of the record, the next run does not download the PDF again.
        const { verdict } = outcome.failure;
        failures.set(candidate.key, {
          ...outcome.failure,
          reason: verdict,
          record,
        });
        heldBack += 1;
      } else {
        const { reason, content } = outcome;
        failures.set(
          candidate.key,
          nextFailure(failures.get(candidate.key), reason, {
            at: ctx.clock(),
            record,
            content,
          }),
        );
        counts[reason] += 1;
        failuresInARow += 1;
      }
    }
    // A fault at the last opinion leaves the loop without another look.
    if (counts.unexpected > 0) stoppedBy = "error";

    const { pdfUnavailable, pdfFailed, ...otherCounts } = counts;
    const summary = {
      candidates: candidates.length,
      written,
      unchanged,
      waiting: candidates.length - written - unchanged,
      heldBack,
      ...otherCounts,
      pdfFailed: pdfFailed + pdfUnavailable,
      requests,
      ...used,
      stoppedBy,
      firstRejection,
      failures: [...failures].map(([key, failure]) =>
        failureEntry(key, failure),
      ),
    };
    return runError === null ? summary : new IncompleteRun(runError, summary);
  },
};
