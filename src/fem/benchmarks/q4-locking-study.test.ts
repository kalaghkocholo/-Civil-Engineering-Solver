import { describe, expect, it } from "vitest";
import { runQ4LockingStudy } from "./q4-locking-study";

describe("Q4 locking evidence matrix", () => {
  it("runs Cook membrane and slenderness-controlled cantilever matrices with numerical diagnostics", () => {
    const report = runQ4LockingStudy();
    expect(report.schemaVersion).toBe(1);
    expect(report.cookMembrane.map(row => row.divisions)).toEqual([2, 4, 8, 16, 24, 30]);
    expect(report.cantilevers.map(row => row.slendernessRatio)).toEqual([4, 10, 20, 40]);
    for (const row of report.cookMembrane) {
      expect(row.tipUy).toBeGreaterThan(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
    }
    for (const study of report.cantilevers) {
      expect(study.reference).toBe("Timoshenko beam approximation");
      expect(study.rows).toHaveLength(3);
      for (const row of study.rows) {
        expect(row.tipDeflection).toBeGreaterThan(0);
        expect(Number.isFinite(row.relativeDeflectionError)).toBe(true);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
        expect(Number.isFinite(row.freeDofResidual)).toBe(true);
        expect(row.meshQuality.minScaledJacobian).toBeGreaterThan(0);
        expect(Number.isFinite(row.elapsedMs)).toBe(true);
        if (row.relativeResidual !== null) expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      }
    }
    expect(report.limitations.some(value => value.includes("does not compare EAS"))).toBe(true);
  }, 120_000);
});
