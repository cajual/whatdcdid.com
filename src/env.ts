import { z } from "zod";

export type Env = {
  DATABASE_URL: string;
};

export type IngestEnv = Env & {
  CONGRESS_API_KEY: string;
  /** Whether the ingest may pay for explainers. */
  EXPLAINERS: boolean;
  ANTHROPIC_API_KEY?: string | undefined;
};

export class EnvError extends Error {
  override name = "EnvError";
}

const databaseUrlError = "must be set to a postgres:// or postgresql:// URL";

const congressApiKeyError =
  "must be set to a Congress.gov API key: letters, digits, - and _ only";

const anthropicApiKeyError =
  "must be unset, empty, or a Claude API key: letters, digits, - and _ only";

const schema = z.object({
  // `abort` stops at the first failed check, so a bad value is reported once.
  DATABASE_URL: z
    .url({ error: databaseUrlError, abort: true })
    .regex(/^postgres(ql)?:\/\//, { error: databaseUrlError }),
});

const ingestSchema = schema.extend({
  // The key is sent as a header. A stray space or line break would make the header
  // invalid, and the error for that quotes the value.
  CONGRESS_API_KEY: z
    .string({ error: congressApiKeyError })
    .regex(/^[\w-]+$/, { error: congressApiKeyError }),
  EXPLAINERS: z
    .string()
    .optional()
    .transform((value) => value === "on"),
  // Without it the ingest runs and writes no explainers. `.env.example` leaves it empty, which
  // means the same. A bad value is an error for the reason given above.
  ANTHROPIC_API_KEY: z
    .string()
    .regex(/^[\w-]*$/, { error: anthropicApiKeyError })
    .transform((key) => key || undefined)
    .optional(),
});

type EnvSource = Record<string, string | undefined>;

/** What the web server needs. It starts without the Congress.gov key. */
export function loadEnv(source: EnvSource): Env {
  return parse(schema, source);
}

/**
 * What the ingest command needs. A shell can have a Claude API key for another tool, so the key is
 * not even read unless EXPLAINERS is `on`.
 */
export function loadIngestEnv(source: EnvSource): IngestEnv {
  const { ANTHROPIC_API_KEY, ...rest } = source;
  return parse(ingestSchema, rest.EXPLAINERS === "on" ? source : rest);
}

function parse<T>(envSchema: z.ZodType<T>, source: EnvSource): T {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  // Every message is written above, so none can contain a variable's value.
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".")} ${issue.message}`,
  );
  throw new EnvError(`Invalid environment: ${problems.join("; ")}`);
}
