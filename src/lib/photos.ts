import blossomsSmall from "../assets/photos/blossoms-300.webp";
import blossoms from "../assets/photos/blossoms-600.webp";
import domeSmall from "../assets/photos/dome-800.webp";
import dome from "../assets/photos/dome-1600.webp";
import domeCutSmall from "../assets/photos/dome-cut-400.webp";
import domeCut from "../assets/photos/dome-cut-800.webp";
import domeDoor from "../assets/photos/dome-door-500.webp";
import mallDoor from "../assets/photos/mall-door-500.webp";
import pedimentSmall from "../assets/photos/pediment-600.webp";
import pediment from "../assets/photos/pediment-1200.webp";
import rotundaSmall from "../assets/photos/rotunda-600.webp";
import rotunda from "../assets/photos/rotunda-1200.webp";
import treasurySmall from "../assets/photos/treasury-800.webp";
import treasury from "../assets/photos/treasury-1600.webp";
import whiteHouseSmall from "../assets/photos/white-house-640.webp";
import whiteHouse from "../assets/photos/white-house-1280.webp";
import whiteHouseDoor from "../assets/photos/white-house-door-500.webp";

// The pictures of the home page, the lists of votes, of bills, and of members, the page of a vote, the
// page on money, the president's page, and the courts page, each from the smallest to the largest.
// How they were made, and the licence, is in docs/wiki/home-page.md.

export const photos = {
  dome: [domeSmall, dome],
  /** Only the building, on a transparent ground. */
  "dome-cut": [domeCutSmall, domeCut],
  rotunda: [rotundaSmall, rotunda],
  "white-house": [whiteHouseSmall, whiteHouse],
  pediment: [pedimentSmall, pediment],
  treasury: [treasurySmall, treasury],
  blossoms: [blossomsSmall, blossoms],
  "dome-door": [domeDoor],
  "white-house-door": [whiteHouseDoor],
  "mall-door": [mallDoor],
};

export type PhotoName = keyof typeof photos;
