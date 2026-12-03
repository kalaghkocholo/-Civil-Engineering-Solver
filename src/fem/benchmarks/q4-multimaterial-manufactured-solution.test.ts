import { describe, expect, it } from "vitest";
import {
  createQ4MultiMaterialMmsModel,
  runQ4MultiMaterialMmsStudy
} from "./q4-multimaterial-manufactured-solution";

describe("Q4 two-material plane-strain manufactured solution", () => {
  it("measures exact stress error and residual effectivity across a material interface", () => {
    const rows = runQ4MultiMaterialMmsStudy([4, 8, 16]);
    expect(rows.map(row => row.divisions)).toEqual([4, 8, 16]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.divisions + 1) ** 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.freeDofs).toBe(2 * (row.divisions - 1) ** 2);
      expect(row.exactStressErrorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.exactStressErrorEnergy)).toBe(true);
      expect(row.estimatorEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.estimatorEffectivityIndex)).toBe(true);
      expect(row.estimatorEffectivityIndex).toBeGreaterThan(0);
      expect(row.elementEquilibriumResidualEnergy).toBeGreaterThan(0);
      expect(row.materialInterfaceTractionJumpResidualEnergy).toBeGreaterThan(0);
      expect(Number.isFinite(row.sameMaterialTractionJumpResidualEnergy)).toBe(true);
      expect(row.boundaryTractionResidualEnergy).toBe(0);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      // The global resultant includes the accumulated support reactions; allow
      // a small round-off margin above the linear solver's relative residual.
      expect(row.forceBalance).toBeLessThan(2e-8);
      expect(row.forceBalanceReference).toBeGreaterThan(0);
      expect(row.relativeForceBalance).not.toBeNull();
      expect(row.relativeForceBalance!).toBeLessThanOrEqual(1e-10);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-8);
    }
    expect(rows[1].exactStressErrorEnergy).toBeLessThan(rows[0].exactStressErrorEnergy);
    expect(rows[2].exactStressErrorEnergy).toBeLessThan(rows[1].exactStressErrorEnergy);
    console.info("Q4_MULTI_MATERIAL_MMS_EFFECTIVITY=" + JSON.stringify(rows));
  }, 30_000);

  it("keeps relative force balance stable across load and stiffness scales", () => {
    const scaleCases = [
      { loadScale: 1e-6, stiffnessScale: 1 },
      { loadScale: 1, stiffnessScale: 1 },
      { loadScale: 1e6, stiffnessScale: 1 },
      { loadScale: 1, stiffnessScale: 1e-3 },
      { loadScale: 1, stiffnessScale: 1e3 },
      { loadScale: 1e6, stiffnessScale: 1e3 }
    ];
    const observations = scaleCases.map(scales => ({
      scales,
      rows: runQ4MultiMaterialMmsStudy([4, 8], scales)
    }));
    for (const observation of observations) {
      for (const row of observation.rows) {
        expect(row.forceBalanceReference).toBeGreaterThan(0);
        expect(row.relativeForceBalance).not.toBeNull();
        expect(Number.isFinite(row.relativeForceBalance)).toBe(true);
        expect(row.relativeForceBalance!).toBeLessThanOrEqual(1e-10);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      }
    }
    console.info("Q4_MULTI_MATERIAL_FORCE_BALANCE_SCALE_STUDY=" + JSON.stringify(
      observations.map(item => ({
        scales: item.scales,
        rows: item.rows.map(row => ({
          divisions: row.divisions,
          absoluteForceBalance: row.forceBalance,
          referenceForce: row.forceBalanceReference,
          relativeForceBalance: row.relativeForceBalance,
          solverRelativeResidual: row.relativeResidual
        }))
      }))
    ));
  }, 30_000);

  it("rejects non-positive or non-finite load and stiffness scales", () => {
    expect(() => createQ4MultiMaterialMmsModel(4, { loadScale: 0 })).toThrow(/scales must be finite and positive/);
    expect(() => createQ4MultiMaterialMmsModel(4, { stiffnessScale: Number.NaN })).toThrow(/scales must be finite and positive/);
    expect(() => runQ4MultiMaterialMmsStudy([4, 8], { loadScale: -1 })).toThrow(/scales must be finite and positive/);
  });

  it("keeps the material interface aligned and assigns both material regions", () => {
    const model = createQ4MultiMaterialMmsModel(4);
    const materials = new Set(model.elements.map(element => element.material));
    expect(materials).toEqual(new Set(["mms-left", "mms-right"]));
    for (const element of model.elements) {
      const xs = element.nodes.map(id => model.nodes.find(node => node.id === id)!.x);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.25, 12);
      if (element.material === "mms-left") expect(Math.max(...xs)).toBeLessThanOrEqual(0.5);
      if (element.material === "mms-right") expect(Math.min(...xs)).toBeGreaterThanOrEqual(0.5);
    }
  });

  it("rejects odd, non-increasing, and out-of-range mesh levels", () => {
    expect(() => createQ4MultiMaterialMmsModel(3)).toThrow(/even integer/);
    expect(() => runQ4MultiMaterialMmsStudy([4])).toThrow(/strictly increasing even/);
    expect(() => runQ4MultiMaterialMmsStudy([8, 4])).toThrow(/strictly increasing even/);
    expect(() => runQ4MultiMaterialMmsStudy([4, 4])).toThrow(/strictly increasing even/);
    expect(() => runQ4MultiMaterialMmsStudy([4, 34])).toThrow(/strictly increasing even/);
  });
});