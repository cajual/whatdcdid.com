// The numbers behind the line charts. Each line is drawn in a box of 100 by 100 that the
// component stretches, so that no size has to be known here.

/** Round values from zero to at least `largest`, with at most four steps. */
export function axisTicks(largest: number): number[] {
  let step = 1;
  // 1, 2, 5, 10, 20, 50, and so on.
  while (largest > 4 * step) {
    step *= String(step).startsWith("2") ? 2.5 : 2;
  }
  const steps = Math.max(1, Math.ceil(largest / step));
  return Array.from({ length: steps + 1 }, (_, index) => index * step);
}

const round = (value: number) => Math.round(value * 100) / 100;

/** The `d` of a path through one point for each value, where `top` is the top of the box. */
export function linePath(values: number[], top: number): string {
  return values
    .map((value, index) => {
      const x = round((100 * index) / (values.length - 1));
      const y = round(100 - (100 * value) / top);
      return `${index === 0 ? "M" : "L"}${x} ${y}`;
    })
    .join("");
}
