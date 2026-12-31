import { type StageCount, type StageFilter, stagesOf } from "../queries/bills";
import { billsPath, loadingSentence, stageFilterLabel } from "./bills-list";

// The figures of the home page. See docs/wiki/home-page.md.

type Counts = Pick<StageCount, "stage" | "count">[];

const everyBill = "Bills and resolutions";

const figureStages: StageFilter[] = [
  "became-law",
  "passed-house",
  "passed-senate",
];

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
    ...figureStages.map((stage) => ({
      label: stageFilterLabel(stage),
      count: sum(
        counts.filter((counted) => stagesOf(stage).includes(counted.stage)),
      ),
      href: `${billsPath({ congress, stage })}#list`,
    })),
  ];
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
