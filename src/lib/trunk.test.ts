import { describe, expect, test } from "vitest";
import {
  branchOf,
  dropsOf,
  type LaneKind,
  laneOf,
  lineX,
  trunkLines,
  trunkSizes,
} from "./trunk";

const numbersOf = (path: string) => [...path.matchAll(/-?[\d.]+/g)].map(Number);
const startOf = (path: string) => numbersOf(path).slice(0, 2);
const endOf = (path: string) => numbersOf(path).slice(-2);

describe.each(trunkSizes)("the lines on a $name", (size) => {
  const at = (side: "left" | "right") =>
    trunkLines.map((_, index) => lineX(size, index, side));

  test("stand one pitch apart on each side, inside the page", () => {
    for (const side of ["left", "right"] as const) {
      const places = at(side);
      for (const [index, x] of places.entries()) {
        expect(x - size.edge / 2).toBeGreaterThan(0);
        expect(x + size.edge / 2).toBeLessThan(100);
        const next = places[index + 1];
        if (next) expect(next - x).toBeCloseTo(size.pitch, 2);
      }
    }
  });

  test.each([
    ["to-left", "right", "left"],
    ["to-right", "left", "right"],
  ] as const)(
    "a lane %s joins the stretches it stands between",
    (kind, from, to) => {
      const { height, paths } = laneOf(size, kind);
      for (const [index, path] of paths.entries()) {
        expect(startOf(path)).toEqual([at(from)[index], 0]);
        expect(endOf(path)[0]).toBeCloseTo(at(to)[index] ?? 0, 2);
        expect(endOf(path)[1]).toBeCloseTo(height, 2);
      }
    },
  );

  test("the first lane ends where the lines go on, and the last starts there", () => {
    const start = laneOf(size, "start");
    for (const [index, path] of start.paths.entries()) {
      expect(endOf(path)[0]).toBeCloseTo(at("right")[index] ?? 0, 2);
      expect(endOf(path)[1]).toBeCloseTo(start.height, 2);
    }
    for (const [index, path] of laneOf(size, "end").paths.entries()) {
      expect(startOf(path)).toEqual([at("left")[index], 0]);
    }
  });

  test.each(["to-left", "to-right", "start", "end"] satisfies LaneKind[])(
    "in a lane %s the lines are level one pitch apart, inside the band",
    (kind) => {
      const { height, levels } = laneOf(size, kind);
      const sorted = levels.toSorted((a, b) => a - b);
      for (const [index, y] of sorted.entries()) {
        expect(y - size.edge / 2).toBeGreaterThan(0);
        expect(y + size.edge / 2).toBeLessThan(height);
        const next = sorted[index + 1];
        if (next) expect(next - y).toBeCloseTo(size.pitch, 2);
      }
    },
  );

  test.each(["left", "right"] as const)(
    "a branch on the %s starts at its own line",
    (side) => {
      for (const [index, line] of trunkLines.entries()) {
        const x = lineX(size, index, side);
        const { colour, centre, width } = branchOf(size, line, side);
        expect(startOf(colour)[0]).toBeCloseTo(
          side === "left" ? x : 100 - x,
          2,
        );
        expect(endOf(colour)).toEqual([centre.x, centre.y]);
        expect(centre.x).toBeLessThan(width);
      }
    },
  );

  test("the drops leave their lines and go below the lane", () => {
    const { height, levels } = laneOf(size, "end");
    for (const [index, { path, station }] of dropsOf(size).entries()) {
      expect(station.y).toBe(levels[index]);
      expect(endOf(path)[1]).toBeGreaterThan(height);
    }
  });
});
