import { describe, expect, it } from "vitest";
import { Q4_DEFAULT_WORKING_SET_BUDGET_BYTES } from "../q4-resource-budget";
import { runQ4ResourceScalingStudy } from "./q4-resource-scaling";

describe("Q4 TypeScript PCG resource scaling evidence", () => {
  it("measures regular and distorted meshes through the 64x64 qualification range", () => {
    const rows = runQ4ResourceScalingStudy([16, 24, 32, 40, 48, 56, 64]);
    expect(rows).toHaveLength(14);
    for (const row of rows) {
      expect(row.totalDofs).toBe(row.nodes * 2);
      expect(row.totalDofs).toBeLessThanOrEqual(10_000);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.estimatedWorkingSetBytes).toBeLessThanOrEqual(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
      expect(row.configuredMemoryBudgetBytes).toBe(Q4_DEFAULT_WORKING_SET_BUDGET_BYTES);
      expect(row.iterations).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.maximumDisplacement).toBeGreaterThan(0);
      expect(Number.isFinite(row.elapsedMs)).toBe(true);
      expect(row.timingSamplesMs).toHaveLength(5);
      expect(row.medianElapsedMs).toBe(row.elapsedMs);
      expect(row.p95ElapsedMs).toBeGreaterThanOrEqual(row.medianElapsedMs);
      expect(row.timingSamplesMs.every(Number.isFinite)).toBe(true);
      if (row.memoryMeasurementScope === "node-process-wide-delta-not-solver-isolated") {
        expect(row.processHeapUsedBeforeBytes).not.toBeNull();
        expect(row.processHeapUsedAfterBytes).not.toBeNull();
        expect(row.processRssBeforeBytes).not.toBeNull();
        expect(row.processRssAfterBytes).not.toBeNull();
      }
    }
    console.info("Q4_RESOURCE_SCALING_EVIDENCE", JSON.stringify(rows));
  }, 180_000);

  it("rejects duplicate, odd and too-small mesh sizes", () => {
    expect(() => runQ4ResourceScalingStudy([])).toThrow(/unique even mesh divisions/);
    expect(() => runQ4ResourceScalingStudy([16, 16])).toThrow(/unique even mesh divisions/);
    expect(() => runQ4ResourceScalingStudy([15])).toThrow(/unique even mesh divisions/);
    expect(() => runQ4ResourceScalingStudy([6])).toThrow(/unique even mesh divisions/);
  });
});
