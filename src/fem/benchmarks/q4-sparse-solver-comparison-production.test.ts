// Dedicated evidence workflow: intentionally excluded from the default CI test pass.
declare const process: { env: Record<string, string | undefined> };
import { describe, expect, it } from "vitest";
import { runQ4SparseSolverComparison } from "./q4-sparse-solver-comparison";

const enabled = process.env.RUN_Q4_SOLVER_COMPARISON === "1";

describe("production Q4 sparse solver comparison", () => {
  it.skipIf(!enabled)("records repeated IC(0)-PCG and sparse Cholesky results", () => {
    const repetitions = Number(process.env.Q4_SOLVER_COMPARISON_REPETITIONS ?? "5");
    if (!Number.isSafeInteger(repetitions) || repetitions < 3 || repetitions > 20) {
      throw new Error("Q4_SOLVER_COMPARISON_REPETITIONS must be an integer from 3 to 20.");
    }
    const divisions = [12, 16, 20, 24, 28];
    const rows = runQ4SparseSolverComparison(divisions, { repetitions });
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      for (const metric of [row.pcg, row.sparseDirect]) {
        expect(metric.timingSamples).toBe(repetitions);
        expect(metric.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(metric.freeDofResidual).toBeLessThan(1e-3);
        expect(metric.forceBalance).toBeLessThan(1e-3);
        expect(metric.normalizedForceBalance).toBeLessThanOrEqual(1e-8);
        expect(metric.momentBalance).toBeLessThan(1e-3);
        expect(metric.normalizedMomentBalance).toBeLessThanOrEqual(1e-8);
        expect(Number.isFinite(metric.elapsedMs)).toBe(true);
      }
      expect(row.pcg.preconditioner).toBe("incomplete-cholesky-zero-fill-pcg");
      expect(row.sparseDirect.preconditioner).toBe("sparse-direct-cholesky");
      expect(row.qoiRelativeDifference).toBeLessThanOrEqual(1e-6);
      expect(row.maximumDisplacementDifference).toBeLessThan(1e-8);
      expect(row.maximumReactionDifference).toBeLessThan(1e-3);
    }
    const report = {
      schemaVersion: 1,
      gitCommit: process.env.GITHUB_SHA ?? "local",
      configuration: {
        divisions,
        repetitions,
        warmupRunsPerSolver: 1,
        scenarios: ["affine-patch", "loaded-cantilever"],
        methods: ["IC(0)-PCG", "sparse-direct-Cholesky"],
        directOrdering: "rcm",
        tolerance: 1e-11,
        units: "SI",
        memory: "Not measured by this runner; no peak-memory claim is made."
      },
      rows,
      interpretation: [
        "Both methods solve identical assembled Q4 SPD systems and are compared on the same meshes and loads.",
        "Timing is measured after one warm-up solve and summarized by median, minimum and maximum.",
        "Factor nonzeros and fill are available for direct Cholesky; PCG preconditioner storage is not currently instrumented.",
        "This is a runner-specific verification/performance comparison, not a universal solver crossover or industrial validation."
      ]
    };
    console.log("Q4_SPARSE_SOLVER_COMPARISON_JSON", JSON.stringify(report));
  }, 120_000);
});
