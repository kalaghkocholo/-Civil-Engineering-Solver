import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import { slowQ4BenchmarkFiles } from "./vitest.slow-files";
import react from "@vitejs/plugin-react";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const smokeBuildInputs = process.env.CIVIL_Q4_SMOKE_BUILD === "1"
  ? {
      app: resolve(projectRoot, "index.html"),
      rustQ4Smoke: resolve(projectRoot, "rust/wasm-q4-prototype/browser-smoke.html")
    }
  : undefined;

export default defineConfig({
  plugins: [react()],
  build: {
    manifest: "manifest.json",
    ...(smokeBuildInputs ? { rollupOptions: { input: smokeBuildInputs } } : {})
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: [...configDefaults.exclude, ...slowQ4BenchmarkFiles],
  }
});
