import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Some suites run whole multi-year simulations and pass vitest's 5 s default only on fast machines.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // zenodo-package holds a frozen copy of the source, tests included; only the live tests count.
    exclude: [...configDefaults.exclude, "zenodo-package/**"],
  },
});
