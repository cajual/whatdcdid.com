// The four metro lines that run down the home page together, as paths. Every length is a share of
// the page's width, in percent, so that a drawing as wide as the page needs no size from a script.
// The rules of the lines are in docs/wiki/design-system.md.

/** From the left to the right where the lines run down the page. */
export const trunkLines = ["courts", "president", "congress", "money"] as const;

export type TrunkLine = (typeof trunkLines)[number];

export interface TrunkSize {
  name: "phone" | "tablet" | "desktop";
  /** Between the middles of two lines. */
  pitch: number;
  /** The coloured part of a line, and the line with its edge in ink. */
  colour: number;
  edge: number;
  /** From the side of the page to the middle of the nearest line. */
  margin: number;
  /** How far a branch reaches into the page. `--branch` in home.css is the same. */
  reach: number;
}

/** A narrow page has lines that are a larger share of it. */
export const trunkSizes: TrunkSize[] = [
  {
    name: "phone",
    pitch: 1.57,
    colour: 1.2,
    edge: 1.94,
    margin: 1.97,
    reach: 15.5,
  },
  {
    name: "tablet",
    pitch: 1.19,
    colour: 0.92,
    edge: 1.46,
    margin: 1.58,
    reach: 12,
  },
  {
    name: "desktop",
    pitch: 1,
    colour: 0.78,
    edge: 1.22,
    margin: 1.41,
    reach: 9.6,
  },
];

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Where a line stands on one side of the page. The order from the left is the same on both. */
export function lineX(
  { pitch, margin }: TrunkSize,
  index: number,
  side: "left" | "right",
): number {
  return round(
    side === "left"
      ? margin + index * pitch
      : 100 - margin - (trunkLines.length - 1 - index) * pitch,
  );
}

type Point = [x: number, y: number];

const last = trunkLines.length - 1;
// In pitches: where the first line bends away from the side, and how far down it is then level.
const bendAt = 1.1;
const levelAt = 5.1;
// The bend of the line on the inside. Each line further out is one pitch more, so that the lines
// stay as far apart in a bend as on a straight.
const innerBend = 2.5;
const halfTurn = Math.tan(Math.PI / 8);

/** How tall the band is in which the lines cross the page, in pitches. */
const laneHeight = 2 * levelAt + last;

/**
 * The corners of a line that comes down the right side and turns to the left: from straight down
 * through 45 degrees to level. All four stay one pitch apart.
 */
function firstTurn(size: TrunkSize, index: number): [Point, Point] {
  const { pitch } = size;
  const x = lineX(size, index, "right");
  const bend = pitch * (bendAt + index * (Math.SQRT2 - 1));
  const level = pitch * (levelAt + index);
  return [
    [x, bend],
    [x - (level - bend), level],
  ];
}

/** A path through the points, with the corners rounded. `radii` has one for each corner. */
function roundedPath(points: Point[], radii: number[]): string {
  const towards = ([x, y]: Point, [toX, toY]: Point, by: number): Point => {
    const length = Math.hypot(toX - x, toY - y);
    return [x + ((toX - x) * by) / length, y + ((toY - y) * by) / length];
  };
  const text = ([x, y]: Point) => `${round(x)} ${round(y)}`;
  const corners = points.slice(1, -1).map((corner, index) => {
    const [before, after] = [points[index], points[index + 2]];
    if (!before || !after) throw new Error("a corner without a neighbour");
    const reach = (radii[index] ?? 0) * halfTurn;
    return `L${text(towards(corner, before, reach))}Q${text(corner)} ${text(towards(corner, after, reach))}`;
  });
  const [start, end] = [points[0], points.at(-1)];
  if (!start || !end) throw new Error("a path needs two points");
  return `M${text(start)}${corners.join("")}L${text(end)}`;
}

/**
 * - `to-left`, `to-right`: all four lines cross the page.
 * - `start`: they start at the left and turn down the right side.
 * - `end`: they come down the left side and end at the right.
 */
export type LaneKind = "to-left" | "to-right" | "start" | "end";

export interface Lane {
  height: number;
  /** In the order of `trunkLines`. */
  paths: string[];
  /** How high each line is where it is level. */
  levels: number[];
}

/** Where the lines start and end on a page, in percent from the left. */
export const terminals = { start: 7, end: 90 };

export function laneOf(size: TrunkSize, kind: LaneKind): Lane {
  const { pitch } = size;
  const whole = laneHeight * pitch;
  // Without the first or the second turn, less of the band is needed.
  const cut = (levelAt - 1.4) * pitch;
  const turned = ([x, y]: Point): Point => [100 - x, whole - y];
  const mirrored = ([x, y]: Point): Point => [100 - x, y];
  const innerRadius = (place: number) => pitch * (innerBend + place);

  const lanes = trunkLines.map((_, index) => {
    // A lane to the right is the mirror of one to the left, where the line that was first is last.
    const place = kind === "to-left" ? index : last - index;
    const [down, level] = firstTurn(size, place);
    const [secondDown, secondLevel] = firstTurn(size, last - place);
    const first: Point[] = [[down[0], 0], down, level];
    const second: Point[] = [secondLevel, secondDown, [secondDown[0], 0]].map(
      (point) => turned(point as Point),
    );
    const radii = [innerRadius(place), innerRadius(last - place)];
    const y = level[1];
    if (kind === "to-left") {
      return {
        y,
        path: roundedPath([...first, ...second], [
          radii[0],
          radii[0],
          radii[1],
          radii[1],
        ] as number[]),
      };
    }
    if (kind === "to-right") {
      return {
        y,
        path: roundedPath([...first, ...second].map(mirrored), [
          radii[0],
          radii[0],
          radii[1],
          radii[1],
        ] as number[]),
      };
    }
    if (kind === "start") {
      const points: Point[] = [[terminals.start, y], ...second.map(mirrored)];
      return {
        y: y - cut,
        path: roundedPath(
          points.map(([x, each]) => [x, each - cut]),
          [radii[1], radii[1]] as number[],
        ),
      };
    }
    const points: Point[] = [...first.map(mirrored), [terminals.end, y]];
    return {
      y,
      path: roundedPath(points, [radii[0], radii[0]] as number[]),
    };
  });
  return {
    height: round(
      kind === "to-left" || kind === "to-right" ? whole : whole - cut,
    ),
    paths: lanes.map(({ path }) => path),
    levels: lanes.map(({ y }) => round(y)),
  };
}

/** The doors at the end of the page, in percent from the left: the middles of five columns. */
const doors: Record<TrunkLine, number> = {
  congress: 12.7,
  president: 31.4,
  courts: 50,
  money: 68.6,
};

/** From each line of the lane that ends, a short branch down to the door of its section. */
export function dropsOf(size: TrunkSize) {
  const { pitch } = size;
  const { height, levels } = laneOf(size, "end");
  return trunkLines.map((line, index) => {
    const x = doors[line];
    const y = levels[index] ?? 0;
    return {
      line,
      station: { x: round(x - 1.5 * pitch), y },
      path: roundedPath(
        [
          [x - 1.5 * pitch, y],
          [x, y + 1.5 * pitch],
          [x, height + 2.5 * pitch],
        ],
        [pitch],
      ),
    };
  });
}

/**
 * A branch of one line to a station at 45 degrees below, as on the left side. The stylesheet turns
 * the drawing over for the right side, where the line has another place from the edge.
 */
export function branchOf(
  size: TrunkSize,
  line: TrunkLine,
  side: "left" | "right",
) {
  const { pitch, colour, edge, reach } = size;
  const index = trunkLines.indexOf(line);
  const x = lineX(size, side === "left" ? index : last - index, "left");
  const radius = edge;
  const centre = { x: round(reach - radius * 1.2), y: round(4 * pitch) };
  const level = { x: round(x + centre.y), y: centre.y };
  // The edge starts beside the line it leaves, which would otherwise be cut by it.
  const beside = colour / 2 + 0.1;
  return {
    width: reach,
    height: round(centre.y + radius * 1.2),
    radius: round(radius),
    centre,
    colour: roundedPath(
      [
        [x, 0],
        [level.x, level.y],
        [centre.x, centre.y],
      ],
      [2 * pitch],
    ),
    edge: roundedPath(
      [
        [x + beside, beside],
        [level.x, level.y],
        [centre.x, centre.y],
      ],
      [2 * pitch],
    ),
  };
}
