import { getViteConfig } from "astro/config";
import { configDefaults, defineConfig } from "vitest/config";

const databaseTests = "src/**/*.db.test.ts";
const componentTests = "src/components/**/*.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, databaseTests, componentTests],
        },
      },
      // Astro's own Vite configuration, which compiles the .astro files the tests import.
      getViteConfig({
        test: { name: "components", include: [componentTests] },
      }),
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
