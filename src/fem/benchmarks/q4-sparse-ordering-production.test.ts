// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4SparseOrderingBenchmark } from "./q4-sparse-ordering";

const enabled = process.env.RUN_Q4_ORDERING_PRODUCTION === "1";

describe("production Q4 sparse ordering evidence run", () => {
  it.skipIf(!enabled)("records repeated affine-patch and loaded-cantilever ordering results", () => {
    const repetitions = Number(process.env.Q4_ORDERING_REPETITIONS ?? "5");
    if (!Number.isSafeInteger(repetitions) || repetitions < 3 || repetitions > 20) {
      throw new Error("Q4_ORDERING_REPETITIONS must be an integer from 3 to 20.");
    }
    const divisions = [12, 16, 20];
    const rows = runQ4SparseOrderingBenchmark(divisions, { repetitions });
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      for (const metrics of [row.natural, row.rcm, row.minimumDegree]) {
        expect(metrics.timingSamples).toBe(repetitions);
        expect(metrics.relativeResidual).toBeLessThanOrEqual(1e-10);
        expect(metrics.freeDofResidual).toBeLessThan(1e-3);
        expect(metrics.forceBalance).toBeLessThan(1e-3);
        expect(metrics.maximumDisplacement).toBeGreaterThan(0);
        expect(metrics.factorNonzeros).toBeGreaterThan(0);
        expect(metrics.fillInNonzeros).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(metrics.elapsedMs)).toBe(true);
      }
      expect(row.maximumDisplacementDifference).toBeLessThan(1e-10);
      expect(row.maximumReactionDifference).toBeLessThan(1e-3);
    }
    const report = {
      schemaVersion: 1,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      configuration: {
        divisions,
        repetitions,
        warmupRunsPerOrdering: 1,
        scenarios: ["affine-patch", "loaded-cantilever"],
        orderings: ["natural", "rcm", "minimum-degree"],
        solver: "sparse-direct-Cholesky",
        units: "SI"
      },
      rows,
      interpretation: [
        "Timing is measured after one warm-up solve and summarized by median, minimum and maximum.",
        "The minimum-degree implementation is a deterministic exact graph heuristic, not AMD.",
        "The benchmark compares ordering effects for sparse Cholesky; it does not establish Cholesky superiority over PCG.",
        "The affine patch and cantilever are verification/performance fixtures, not validation of a production structure."
      ]
    };
    console.log("Q4_ORDERING_PRODUCTION_JSON", JSON.stringify(report));
  }, 60_000);
});
