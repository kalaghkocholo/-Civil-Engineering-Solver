import { configDefaults, defineConfig } from "vitest/config";
import baseConfig from "./vite.config";
import { slowQ4BenchmarkFiles } from "./vitest.slow-files";

export default defineConfig({
  ...baseConfig,
  test: { environment: "node", include: [...slowQ4BenchmarkFiles], exclude: configDefaults.exclude },
});
