import { expect, test } from "vitest";
import { plainText } from "./plain-text";

test.each([
  ["CBO&#039;s January 2025 Baseline", "CBO's January 2025 Baseline"],
  ["Food &amp; Drug", "Food & Drug"],
  ["a &lt;b&gt; c", "a <b> c"],
  ["&amp;lt;", "&lt;"],
  ["less than < 5 & more", "less than < 5 & more"],
  ["<i>H.R. 1</i>, an act", "H.R. 1, an act"],
  ["CBO’s", "CBO’s"],
])("%s is read as %s", (html, text) => {
  expect(plainText(html)).toBe(text);
});
