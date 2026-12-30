import { z } from "zod";

export type Env = {
  DATABASE_URL: string;
};

export class EnvError extends Error {
  override name = "EnvError";
}

const databaseUrlError = "must be set to a postgres:// or postgresql:// URL";

const schema = z.object({
  // `abort` stops at the first failed check, so a bad value is reported once.
  DATABASE_URL: z
    .url({ error: databaseUrlError, abort: true })
    .regex(/^postgres(ql)?:\/\//, { error: databaseUrlError }),
});

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  // Every message is written above, so none can contain a variable's value.
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".")} ${issue.message}`,
  );
  throw new EnvError(`Invalid environment: ${problems.join("; ")}`);
}
