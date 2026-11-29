import { describe, expect, it } from "vitest";
import { runQ4SparseOrderingBenchmark } from "./q4-sparse-ordering";

describe("Q4 sparse direct ordering benchmark", () => {
  it("compares all three orderings on affine patch and loaded cantilever cases without assuming a winner", () => {
    const rows = runQ4SparseOrderingBenchmark([12, 16, 20], { repetitions: 1 });
    expect(rows.map(row => row.scenario)).toEqual(["affine-patch", "cantilever", "affine-patch", "cantilever", "affine-patch", "cantilever"]);
    expect(rows.map(row => row.divisions)).toEqual([12, 12, 16, 16, 20, 20]);
    expect(rows.filter(row => row.scenario === "affine-patch").map(row => row.freeDofs)).toEqual([242, 450, 722]);
    expect(rows.filter(row => row.scenario === "cantilever").map(row => row.freeDofs)).toEqual([312, 544, 840]);
    for (const row of rows) {
      expect(row.totalDofs).toBe(row.nodes * 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.natural.timingSamples).toBe(1);
      expect(row.rcm.timingSamples).toBe(1);
      expect(row.minimumDegree.timingSamples).toBe(1);
      expect(row.natural.minElapsedMs).toBeLessThanOrEqual(row.natural.elapsedMs);
      expect(row.natural.maxElapsedMs).toBeGreaterThanOrEqual(row.natural.elapsedMs);
      expect(row.natural.factorNonzeros).toBeGreaterThan(0);
      expect(row.rcm.factorNonzeros).toBeGreaterThan(0);
      expect(row.minimumDegree.factorNonzeros).toBeGreaterThan(0);
      expect(row.natural.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(row.rcm.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(row.minimumDegree.fillInNonzeros).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(row.natural.elapsedMs)).toBe(true);
      expect(Number.isFinite(row.rcm.elapsedMs)).toBe(true);
      expect(Number.isFinite(row.minimumDegree.elapsedMs)).toBe(true);
      expect(row.natural.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.rcm.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.minimumDegree.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(row.natural.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(row.rcm.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(row.minimumDegree.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(row.natural.freeDofResidual).toBeLessThan(1e-3);
      expect(row.rcm.freeDofResidual).toBeLessThan(1e-3);
      expect(row.minimumDegree.freeDofResidual).toBeLessThan(1e-3);
      expect(row.natural.forceBalance).toBeLessThan(1e-3);
      expect(row.natural.maximumDisplacement).toBeGreaterThan(0);
      expect(row.rcm.forceBalance).toBeLessThan(1e-3);
      expect(row.rcm.maximumDisplacement).toBeGreaterThan(0);
      expect(row.minimumDegree.forceBalance).toBeLessThan(1e-3);
      expect(row.minimumDegree.maximumDisplacement).toBeGreaterThan(0);
      expect(row.maximumDisplacementDifference).toBeLessThan(1e-10);
      expect(row.maximumReactionDifference).toBeLessThan(1e-3);
    }
  }, 90_000);

  it("rejects invalid or duplicate mesh sizes", () => {
    expect(() => runQ4SparseOrderingBenchmark([])).toThrow(/unique integer mesh divisions/);
    expect(() => runQ4SparseOrderingBenchmark([8, 8])).toThrow(/unique integer mesh divisions/);
    expect(() => runQ4SparseOrderingBenchmark([1])).toThrow(/unique integer mesh divisions/);
    expect(() => runQ4SparseOrderingBenchmark([8], { repetitions: 0 })).toThrow(/repetitions must be an integer/);
    expect(() => runQ4SparseOrderingBenchmark([8], { repetitions: 21 })).toThrow(/repetitions must be an integer/);
  });
});
