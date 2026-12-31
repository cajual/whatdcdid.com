// Where the dots of a seat chart go: rows of seats in a half circle, in a box 400 wide whose
// lower edge is at 200. The seats are not real places in the chamber.

export type Seat = { x: number; y: number };

const centre = 200;
const inner = 80;
const outer = 190;

/** Ten rows for a chamber the size of the House, five for the Senate, one for a few members. */
export function seatRows(total: number): number {
  if (total > 200) return 10;
  return total > 40 ? 5 : 1;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** A place for each member, from left to right, so that parties drawn in turn form wedges. */
export function seatPositions(total: number, rows: number): Seat[] {
  const radii = Array.from({ length: rows }, (_, row) =>
    rows === 1 ? outer : inner + (row * (outer - inner)) / (rows - 1),
  );
  const length = radii.reduce((sum, radius) => sum + radius, 0);
  let reached = 0;
  const seats = radii.flatMap((radius) => {
    // Rounding the running sum, and not each row, makes the rows add up to the total.
    const before = Math.round((total * reached) / length);
    reached += radius;
    const count = Math.round((total * reached) / length) - before;
    return Array.from({ length: count }, (_, index) => ({
      angle: count === 1 ? Math.PI / 2 : (Math.PI * index) / (count - 1),
      radius,
    }));
  });
  return seats
    .toSorted((a, b) => a.angle - b.angle || b.radius - a.radius)
    .map(({ angle, radius }) => ({
      x: round(centre - radius * Math.cos(angle)),
      y: round(centre - radius * Math.sin(angle)),
    }));
}
