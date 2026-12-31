import { type StageCount, type StageFilter, stagesOf } from "../queries/bills";
import { billsPath, loadingSentence, stageFilterLabel } from "./bills-list";
import { formatCount } from "./format";

// The figures of the home page. See docs/wiki/home-page.md.

type Counts = Pick<StageCount, "stage" | "count">[];

const everyBill = "Bills and resolutions";

/**
 * Whether the ingest has closed the Congress. It does so in its first run after the end, and
 * until then no bill is unfinished. Afterwards a bill that one chamber had passed is, so a
 * figure for "Passed the House" would show nearly none.
 */
export function isClosed(counts: Counts): boolean {
  return counts.some(({ stage, count }) => stage === "died" && count > 0);
}

const figureStages = (counts: Counts): StageFilter[] =>
  isClosed(counts)
    ? ["became-law", "died"]
    : ["became-law", "passed-house", "passed-senate"];

const sum = (counts: Counts) =>
  counts.reduce((total, { count }) => total + count, 0);

/** Each figure is the total of the list at its `href`, which filters by the same stages. */
export function homeFigures(
  congress: number,
  counts: Counts,
): { label: string; count: number; href: string }[] {
  return [
    {
      label: everyBill,
      count: sum(counts),
      href: `${billsPath({ congress })}#list`,
    },
    ...figureStages(counts).map((stage) => ({
      label: stageFilterLabel(stage),
      count: sum(
        counts.filter((counted) => stagesOf(stage).includes(counted.stage)),
      ),
      href: `${billsPath({ congress, stage })}#list`,
    })),
  ];
}

/**
 * The bills of a closed Congress that are still at a "Passed" stage. The ingest passes over a
 * bill with an update waiting when it closes a Congress, so these all have one.
 */
export function stillPassed(
  congress: number,
  counts: Counts,
): { text: string; href: string }[] {
  return (["passed-house", "passed-senate"] as const).flatMap((stage) => {
    const count = sum(counts.filter((counted) => counted.stage === stage));
    if (count === 0) return [];
    return {
      text: `${formatCount(count)} ${count === 1 ? "is" : "are"} still listed as “${stageFilterLabel(stage)}”`,
      href: `${billsPath({ congress, stage })}#list`,
    };
  });
}

/**
 * The sentence of the bills list on how many bills are loaded, with an ending that says which
 * figures leave out the others. Null when all of them are loaded.
 */
export function figuresLoadingSentence(
  congress: number,
  counts: Counts,
): { loaded: string; waiting: string; leftOut: string } | null {
  const sentence = loadingSentence({ congress }, counts);
  if (!sentence) return null;
  const waiting = sum(counts.filter(({ stage }) => stage === "not-loaded"));
  return {
    ...sentence,
    leftOut: `, so “${everyBill}” is the only figure that counts ${waiting === 1 ? "it" : "them"}.`,
  };
}
