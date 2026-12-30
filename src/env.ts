import { z } from "zod";

export type Env = {
  DATABASE_URL: string;
};

export class EnvError extends Error {
  override name = "EnvError";
}

const schema = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: "must be set to a postgres:// or postgresql:// URL",
  }),
});

export function loadEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  // Every message is written in the schema above, so none can contain a variable's value.
  const problems = result.error.issues.map(
    (issue) => `${issue.path.join(".")} ${issue.message}`,
  );
  throw new EnvError(`Invalid environment: ${problems.join("; ")}`);
}
