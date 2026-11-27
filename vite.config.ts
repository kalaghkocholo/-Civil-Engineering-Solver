import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { manifest: "manifest.json" },
  test: { environment: "node", include: ["src/**/*.test.ts"] }
});