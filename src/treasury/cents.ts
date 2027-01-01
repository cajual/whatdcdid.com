// Amounts are dollars to the cent. They are text in the API and in Postgres, and whole cents in a
// bigint wherever the site compares or adds them. A JavaScript number would do for today's
// amounts one by one, but it stops being exact to the cent at 90 trillion dollars.

const pattern = /^(-?)(\d+)(?:\.(\d{1,2}))?$/;

/** "-12.50" as -1250n. */
export function toCents(dollars: string): bigint {
  const match = pattern.exec(dollars);
  if (!match) throw new TypeError("the text is not an amount in dollars");
  const [, sign, whole = "", cents = ""] = match;
  const value = BigInt(whole + cents.padEnd(2, "0"));
  return sign ? -value : value;
}

/** -1250n as "-12.50", the form Postgres reads and returns. */
export function fromCents(cents: bigint): string {
  const digits = String(cents < 0n ? -cents : cents).padStart(3, "0");
  return `${cents < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export const sumOf = (amounts: bigint[]): bigint =>
  amounts.reduce((sum, amount) => sum + amount, 0n);
