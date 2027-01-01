// The numbers behind the line charts. Each line is drawn in a box of 100 by 100 that the
// component stretches, so that no size has to be known here.

/** Round values from zero to at least `largest`, with at most `mostSteps` steps. */
export function axisTicks(largest: number, mostSteps = 4): number[] {
  let step = 1;
  // 1, 2, 5, 10, 20, 50, and so on.
  while (largest > mostSteps * step) {
    step *= String(step).startsWith("2") ? 2.5 : 2;
  }
  const steps = Math.max(1, Math.ceil(largest / step));
  return Array.from({ length: steps + 1 }, (_, index) => index * step);
}

const round = (value: number) => Math.round(value * 100) / 100;

/** A value for each day, or null for a day that has none. */
export type Values = (number | null)[];

/**
 * The `d` of a path through one point for each value, where `top` is the top of the box. The
 * line breaks at a null and starts again after it.
 */
export function linePath(values: Values, top: number): string {
  return values
    .map((value, index) => {
      if (value === null) return "";
      const x = round((100 * index) / (values.length - 1));
      const y = round(100 - (100 * value) / top);
      return `${(values[index - 1] ?? null) === null ? "M" : "L"}${x} ${y}`;
    })
    .join("");
}

/** The places of the values with a null on both sides, which a line does not show. */
export function isolatedPoints(values: Values): number[] {
  const isMissing = (index: number) => (values[index] ?? null) === null;
  return [...values.keys()].filter(
    (index) =>
      !isMissing(index) && isMissing(index - 1) && isMissing(index + 1),
  );
}
