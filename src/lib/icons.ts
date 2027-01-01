// Drawn by hand for this site, as lines in a box of 24 by 24. An icon says what a figure or a
// link is about and never how good or bad it is.
export const icons = {
  arrow: "M4 12h15M13 6l6 6-6 6",
  home: "M3 11l9-8 9 8M5.500 9.500V21h13V9.500M10 21v-6h4v6",
  congress:
    "M3 21h18M5 21v-6h14v6M9 21v-6M15 21v-6M6 15a6 6 0 0 1 12 0M12 9V5M12 5h3V3h-3z",
  president: "M4 20l1-4L16 5l3 3L8 19zM13.500 7.500l3 3M11 21h9",
  courts:
    "M12 3v18M7 21h10M4 7h16M6.500 7L3.500 14h6zM17.500 7l-3 7h6zM3.500 14a3 3 0 0 0 6 0M14.500 14a3 3 0 0 0 6 0",
  agencies:
    "M4 21V8l8-5 8 5v13zM8 11h2M14 11h2M8 15h2M14 15h2M10.500 21v-3h3v3",
  money: "M2.500 6h19v12h-19zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6zM6 9v6M18 9v6",
  bill: "M6 2.500h8l4 4V21.500H6zM14 2.500v4h4M9 11h6M9 14.500h6M9 18h4",
  add: "M6 2.500h8l4 4V21.500H6zM14 2.500v4h4M12 10.500v7M8.500 14h7",
  motion: "M3 12h4l3-7 4 14 3-7h4",
  passed: "M4 12h11M11 7.500l4.500 4.500L11 16.500M20 4v16",
  law: "M7 15H4V3h16v12h-3M8 7h8M12 11a3.500 3.500 0 1 0 0 7a3.500 3.500 0 1 0 0-7zM10 17.500V22l2-1.500 2 1.500v-4.500",
  half: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 3v18M14.500 6.500v11M17.500 8.500v7",
  failed: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM6 18L18 6",
  vote: "M4 12h16v9H4zM8 15.500h8M8 12V4h8v8M10 7.500l1.500 1.500L14.500 6",
  yes: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12.500l3 3 5-6.500",
  no: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8.500 8.500l7 7M15.500 8.500l-7 7",
  present: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM8 12h8",
  absent: "M5 5h14v14H5zM9 12h6",
  people:
    "M9 4.500a3.500 3.500 0 1 0 0 7a3.500 3.500 0 1 0 0-7zM2.500 20a6.500 6.500 0 0 1 13 0M15.500 5a3.500 3.500 0 0 1 0 6.500M18 14.500a6.500 6.500 0 0 1 3.500 5.500",
  person: "M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM4.500 21a7.500 7.500 0 0 1 15 0",
  topic:
    "M3 3h8.500L21 12.500 12.500 21 3 11.500zM7.500 6.500a1 1 0 1 0 0 2a1 1 0 1 0 0-2z",
  parties: "M4 20V9h5v11zM15 20V4h5v16zM2 20h20",
  speech: "M4 4h16v12h-9l-4 4v-4H4zM8 8h8M8 12h5",
  calendar: "M4 5.500h16V21H4zM4 10h16M8 3v5M16 3v5",
  method:
    "M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14",
  search:
    "M10.500 4a6.500 6.500 0 1 0 0 13a6.500 6.500 0 1 0 0-13zM15.500 15.500L21 21",
} as const;

export type IconName = keyof typeof icons;
