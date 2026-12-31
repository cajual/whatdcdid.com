const ordinalRules = new Intl.PluralRules("en-US", { type: "ordinal" });

/** 119 as "119th", 121 as "121st". */
export function ordinal(n: number): string {
  const suffixes = { one: "st", two: "nd", few: "rd" } as const;
  const rule = ordinalRules.select(n);
  return `${n}${rule in suffixes ? suffixes[rule as keyof typeof suffixes] : "th"}`;
}
