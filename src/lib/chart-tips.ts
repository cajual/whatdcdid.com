/** The point that a key moves to, or null for a key that does not move. */
export function stepTo(key: string, at: number, count: number): number | null {
  const to = {
    ArrowLeft: at - 1,
    ArrowDown: at - 1,
    ArrowRight: at + 1,
    ArrowUp: at + 1,
    Home: 0,
    End: count - 1,
  }[key];
  return to === undefined ? null : Math.min(Math.max(to, 0), count - 1);
}

/**
 * The slots of points that are not evenly spaced. `places` are theirs from 0 to 100, in order. A
 * slot reaches half way to the next point on each side, and `at` is where in it its own point is.
 */
export function slotsOf(places: number[]): { width: number; at: number }[] {
  return places.map((place, index) => {
    const before = places[index - 1];
    const after = places[index + 1];
    const from = before === undefined ? 0 : (before + place) / 2;
    const width = (after === undefined ? 100 : (place + after) / 2) - from;
    return { width, at: width > 0 ? (100 * (place - from)) / width : 0 };
  });
}
