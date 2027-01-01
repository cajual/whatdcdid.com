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
 * slot reaches half way to the next point on each side, but is at least half as wide as in a chart
 * with even spaces, so that a pointer can reach it. `at` is where its own point is, in percent of
 * the slot, which is outside it if the point is too near another.
 */
export function slotsOf(places: number[]): { width: number; at: number }[] {
  const least = 50 / places.length;
  const ends: number[] = [];
  let from = 0;
  for (const [index, place] of places.entries()) {
    const middle = (place + (places[index + 1] ?? place)) / 2;
    // Room is left for the slots that follow.
    const most = 100 - least * (places.length - 1 - index);
    from =
      index === places.length - 1
        ? 100
        : Math.min(Math.max(middle, from + least), most);
    ends.push(from);
  }
  return places.map((place, index) => {
    const start = ends[index - 1] ?? 0;
    const width = (ends[index] ?? 100) - start;
    return { width, at: (100 * (place - start)) / width };
  });
}
