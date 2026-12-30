import { configDefaults, defineConfig } from "vitest/config";

const databaseTests = "src/**/*.db.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, databaseTests],
        },
      },
      {
        test: {
          name: "db",
          include: [databaseTests],
          // The files share one database, so they cannot run at the same time.
          fileParallelism: false,
          globalSetup: "test/db/setup.ts",
        },
      },
    ],
  },
});
