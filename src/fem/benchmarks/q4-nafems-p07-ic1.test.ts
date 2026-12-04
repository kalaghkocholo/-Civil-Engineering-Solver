import { describe, expect, it } from "vitest";
import {
  createNafemsP07Ic1Model,
  runNafemsP07Ic1Study,
  NAFEMS_P07_IC1_REFERENCE_STRESS_PA
} from "./q4-nafems-p07-ic1";

describe("NAFEMS P07 IC1 tapered membrane Q4 benchmark", () => {
  it("reproduces the published geometry, material, supports and end-traction resultant", () => {
    const model = createNafemsP07Ic1Model(4);
    expect(model.nodes).toHaveLength(25);
    expect(model.elements).toHaveLength(16);
    expect(model.materials[0]).toEqual({
      id: "nafems-p07-ic1-steel", E: 210e9, nu: 0.3, thickness: 0.1
    });
    expect(model.nodes.find(node => node.x === 0 && node.y === 0)).toBeDefined();
    expect(model.nodes.find(node => node.x === 0 && node.y === 4)).toBeDefined();
    expect(model.nodes.find(node => node.x === 4 && node.y === 1)).toBeDefined();
    expect(model.nodes.find(node => node.x === 4 && node.y === 3)).toBeDefined();
    const rightEdgeLength = model.edgeTractions!.reduce((sum, traction) => {
      const element = model.elements.find(item => item.id === traction.element)!;
      const a = model.nodes.find(node => node.id === element.nodes[1])!;
      const b = model.nodes.find(node => node.id === element.nodes[2])!;
      return sum + Math.hypot(b.x - a.x, b.y - a.y);
    }, 0);
    expect(rightEdgeLength).toBeCloseTo(2, 12);
    const resultant = model.edgeTractions!.reduce(
      (sum, traction) => sum + Math.hypot(traction.tx, traction.ty) * rightEdgeLength / model.edgeTractions!.length * 0.1,
      0
    );
    expect(resultant).toBeCloseTo(20e6, 6);
    expect(model.supports).toHaveLength(5);
    const target = model.nodes.find(node => node.x === 0 && node.y === 2)!;
    expect(model.supports.find(support => support.node === target.id)).toEqual({
      node: target.id, ux: 0, uy: 0
    });
    expect(NAFEMS_P07_IC1_REFERENCE_STRESS_PA).toBe(61.3e6);
  });

  it("runs a four-level mesh study with finite stress recovery and balanced loads", () => {
    const rows = runNafemsP07Ic1Study([2, 4, 8, 16]);
    expect(rows.map(row => row.divisions)).toEqual([2, 4, 8, 16]);
    for (const row of rows) {
      expect(row.nodes).toBe((row.divisions + 1) ** 2);
      expect(row.elements).toBe(row.divisions ** 2);
      expect(row.freeDofs).toBeGreaterThan(0);
      expect(row.referenceStressMPa).toBe(61.3);
      expect(Number.isFinite(row.recoveredStressMPa)).toBe(true);
      expect(row.recoveredStressMPa).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeStressErrorPercent)).toBe(true);
      expect(row.relativeForceImbalance).toBeLessThan(1e-8);
      expect(Math.abs(row.momentResidualNm)).toBeLessThan(1e-3);
      expect(row.reducedSystemResidual).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
      expect(row.stressRecoveryMethod).toBe("Q4-gauss-point-extrapolation-and-area-weighted-material-region-average");
      expect(["within-1-percent", "within-5-percent", "outside-5-percent"]).toContain(row.comparisonBand);
    }
    for (let index = 1; index < rows.length; index++) {
      expect(rows[index].relativeStressErrorPercent).toBeLessThan(rows[index - 1].relativeStressErrorPercent);
    }
    expect(rows[3].recoveredStressMPa).toBeCloseTo(61.3855762, 5);
    expect(rows[3].relativeStressErrorPercent).toBeLessThan(0.2);
    console.info("NAFEMS_P07_IC1_Q4_MESH_STUDY=" + JSON.stringify(rows));
  }, 60_000);

  it("rejects odd, out-of-range and non-increasing mesh sequences", () => {
    expect(() => createNafemsP07Ic1Model(3)).toThrow(/even integer/);
    expect(() => createNafemsP07Ic1Model(18)).toThrow(/even integer/);
    expect(() => runNafemsP07Ic1Study([2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic1Study([4, 2])).toThrow(/strictly increasing/);
    expect(() => runNafemsP07Ic1Study([2, 2])).toThrow(/strictly increasing/);
  });
});
