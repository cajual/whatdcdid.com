import { createHash } from "node:crypto";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client";
import {
  courtJudgments,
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
// Bounds what a run can cost. An opinion counts once its PDF is asked for.
const maxPerRun = 5;
const maxFailuresInARow = 3;
// An opinion whose failure will not pass by itself is tried once a day, because every try can
// cost as much as a success.
const retryAfterMs = 24 * 60 * 60 * 1000;

/** Why an opinion got no explanation in a run. */
type Reason =
  | Discarded
  /** The file is not there, or is not a PDF. */
  | "pdfFailed"
  /** The Court's site gave no answer or a server error. */
  | "pdfUnavailable"
  /** The API gave no answer, was overloaded, or limits our rate. */
  | "unavailable"
  /** The request failed in another way, such as a 400. */
  | "rejected";

/** These can be over by the next run, so they are not held back. */
const passing: string[] = ["pdfUnavailable", "unavailable"] satisfies Reason[];

interface Candidate {
  key: string;
  facts: OpinionFacts;
  pdfUrl: string;
  /** Of what the database has on the opinion, so that a change shows without a download. */
  recordHash: string;
  stored: { promptVersion: number; sourceHash: string } | null;
}

interface Failure {
  reason: string;
  at: Date;
  entry: string;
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

const contentPart = (sourceHash: string) => sourceHash.split(".")[0];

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
      judgmentEntry: courtJudgments.entryText,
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
      courtJudgments,
      and(
        eq(courtJudgments.term, courtOpinions.term),
        eq(courtJudgments.rNumber, courtOpinions.rNumber),
      ),
    )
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
        judgmentEntry: row.judgmentEntry,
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

/** What a failure is known by. A change of the record or the instructions makes it another. */
const attemptOf = ({ recordHash }: Candidate): string =>
  `v${EXPLAINER_PROMPT_VERSION} ${recordHash.slice(0, 12)}`;

const failureEntry = (candidate: Candidate, reason: Reason, at: Date) =>
  `${candidate.key} ${reason} ${at.toISOString()} ${attemptOf(candidate)}`;

/**
 * The last failure of each candidate. The table has no column for them, so a run's summary
 * carries them to the next, as in `votes`. Runs without a key or a summary are passed over.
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
  const attempts = new Map(
    candidates.map((candidate) => [candidate.key, attemptOf(candidate)]),
  );
  const failures = new Map<string, Failure>();
  for (const entry of Array.isArray(last?.failures) ? last.failures : []) {
    const [key = "", reason = "", at = "", ...attempt] =
      String(entry).split(" ");
    if (attempts.get(key) !== attempt.join(" ")) continue;
    failures.set(key, { reason, at: new Date(at), entry: String(entry) });
  }
  return failures;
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
  const failedAt = ({ key }: Candidate) => Number(failures.get(key)?.at ?? 0);
  return candidates
    .filter(({ key }) => {
      const failure = failures.get(key);
      return (
        !failure ||
        passing.includes(failure.reason) ||
        now.getTime() - failure.at.getTime() >= retryAfterMs
      );
    })
    .sort((a, b) => failedAt(a) - failedAt(b));
}

type Written = {
  key: string;
  sourceHash: string;
  /** Null if the file is the same as before, so that only the hash of the record is new. */
  explanation: { body: ExplainerBody; model: string; generatedAt: Date } | null;
};

/** Writes explanations of the Supreme Court's opinions with a model. */
export const explainers: Source = {
  id,
  async run(ctx) {
    const candidates = await findCandidates(ctx.db);
    const client: ExplainerClient | null | undefined = ctx.explainerClient;
    if (!client) return { skipped: "no key", waiting: candidates.length };

    const failures = await readFailures(ctx.db, candidates);
    const queue = orderCandidates(candidates, failures, ctx.now);

    // Every request comes before the first use of `tx`, so no table is locked meanwhile.
    const finished: Written[] = [];
    const counts: Record<Reason, number> = {
      refused: 0,
      cutOff: 0,
      schemaFailed: 0,
      invalid: 0,
      tooLarge: 0,
      pdfFailed: 0,
      pdfUnavailable: 0,
      unavailable: 0,
      rejected: 0,
    };
    const used = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 };
    let requests = 0;
    let tried = 0;
    let failuresInARow = 0;
    let stoppedBy: "budget" | "deadline" | "failures" | "account" | null = null;
    let accountError: string | null = null;
    let firstRejection: string | null = null;

    /** Explains one opinion, or returns why not. Null means that the account is refused. */
    async function explain(
      candidate: Candidate,
    ): Promise<Reason | null | Written> {
      const { key, facts, stored } = candidate;
      let pdf: Buffer | null;
      try {
        pdf = await fetchOpinionPdf(ctx, candidate.pdfUrl);
      } catch (error) {
        if (!(error instanceof OpinionPdfError)) throw error;
        return error.isTransient ? "pdfUnavailable" : "pdfFailed";
      }
      if (!pdf || isTooLarge(pdf)) return "tooLarge";
      const sourceHash = sourceHashOf(candidate, pdf);
      if (
        stored?.promptVersion === EXPLAINER_PROMPT_VERSION &&
        contentPart(stored.sourceHash) === contentPart(sourceHash)
      ) {
        return { key, sourceHash, explanation: null };
      }

      requests += 1;
      try {
        const result = await explainOpinion(
          client as ExplainerClient,
          pdf,
          facts,
        );
        used.inputTokens += result.usage.inputTokens;
        used.outputTokens += result.usage.outputTokens;
        used.cacheReadTokens += result.usage.cacheReadTokens;
        if (result.kind === "discarded") return result.reason;
        const { body, model } = result;
        return {
          key,
          sourceHash,
          explanation: { body, model, generatedAt: ctx.clock() },
        };
      } catch (error) {
        switch (classifyCallError(error)) {
          case "account":
            accountError = describeCallError(error);
            return null;
          case "temporary":
            return "unavailable";
          case "tooLarge":
            return "tooLarge";
          case "rejected":
            firstRejection ??= `${key}: ${describeCallError(error)}`;
            return "rejected";
        }
      }
    }

    for (const candidate of queue) {
      if (failuresInARow === maxFailuresInARow) stoppedBy = "failures";
      else if (tried === maxPerRun) stoppedBy = "budget";
      else if (ctx.clock() >= ctx.deadline) stoppedBy = "deadline";
      if (stoppedBy) break;
      tried += 1;
      const outcome = await explain(candidate);
      if (outcome === null) {
        stoppedBy = "account";
        break;
      }
      if (typeof outcome === "string") {
        counts[outcome] += 1;
        failuresInARow += 1;
        const at = ctx.clock();
        const entry = failureEntry(candidate, outcome, at);
        failures.set(candidate.key, { reason: outcome, at, entry });
      } else {
        finished.push(outcome);
        failuresInARow = 0;
        failures.delete(candidate.key);
      }
    }

    for (const { key, sourceHash, explanation } of finished) {
      if (explanation) {
        const values = {
          ...explanation,
          promptVersion: EXPLAINER_PROMPT_VERSION,
          sourceHash,
        };
        await ctx.tx
          .insert(explainersTable)
          .values({ subjectKind: kind, subjectKey: key, ...values })
          .onConflictDoUpdate({
            target: [explainersTable.subjectKind, explainersTable.subjectKey],
            set: values,
          });
      } else {
        await ctx.tx
          .update(explainersTable)
          .set({ sourceHash })
          .where(
            and(
              eq(explainersTable.subjectKind, kind),
              eq(explainersTable.subjectKey, key),
            ),
          );
      }
    }

    const written = finished.filter(({ explanation }) => explanation).length;
    const { pdfUnavailable, pdfFailed, ...otherCounts } = counts;
    const summary = {
      candidates: candidates.length,
      written,
      unchanged: finished.length - written,
      waiting: candidates.length - finished.length,
      heldBack: candidates.length - queue.length,
      ...otherCounts,
      pdfFailed: pdfFailed + pdfUnavailable,
      requests,
      ...used,
      stoppedBy,
      failures: [...failures.values()].map(({ entry }) => entry),
    };
    if (accountError !== null) {
      return new IncompleteRun(
        `explainers: the API refused the account: ${accountError}`,
        summary,
      );
    }
    // The request is the same for every opinion except for the file, so a rejection can mean
    // that none will ever be accepted. It must not pass as a success.
    if (firstRejection !== null) {
      return new IncompleteRun(
        `explainers: ${counts.rejected} of ${requests} requests were rejected, the first for ${firstRejection}`,
        summary,
      );
    }
    return summary;
  },
};
