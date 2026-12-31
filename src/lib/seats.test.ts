import { expect, test } from "vitest";
import { seatPositions, seatRows } from "./seats";

test.each([1, 2, 7, 12, 41, 100, 101, 437, 550])(
  "%i members get one place each inside the half circle, from left to right",
  (total) => {
    const seats = seatPositions(total, seatRows(total));
    expect(seats).toHaveLength(total);
    expect(new Set(seats.map(({ x, y }) => `${x} ${y}`)).size).toBe(total);
    for (const { x, y } of seats) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(400);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(200);
    }
    // By the angle, so that each party is a wedge and not a block of whole rows.
    const angles = seats.map(({ x, y }) => Math.atan2(200 - y, 200 - x));
    for (const [index, angle] of angles.entries()) {
      expect(angle).toBeGreaterThanOrEqual((angles[index - 1] ?? 0) - 0.001);
    }
  },
);

test("nobody gets no place", () => {
  expect(seatPositions(0, seatRows(0))).toEqual([]);
});

test("a chamber the size of the House has ten rows and one the size of the Senate five", () => {
  expect(seatRows(437)).toBe(10);
  expect(seatRows(100)).toBe(5);
});
