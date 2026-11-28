import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { createStructuredQ4Model } from "./mesh-generator";
import { createStructuredQ4ConvergenceLevels } from "./q4-mesh-refinement";
import { auditQ4RefinementTransfer, computeQ4AppliedLoadResultant } from "./q4-refinement-transfer";

describe("Q4 refinement transfer audit", () => {
  const material = { id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 };
  const base = createStructuredQ4Model({ width: 2, height: 1, divisionsX: 2, divisionsY: 1, materialId: "Steel" }, [material]);
  const model: PlaneStressQ4Model = {
    ...base,
    supports: base.nodes.filter(node => node.x === 0).map(node => ({ node: node.id, ux: 0, uy: 0 })),
    loads: [{ node: "N3", fx: 25, fy: -10 }],
    edgeTractions: [{ id: "right", element: "Q2", edge: 1, tx: 1e5, ty: 2e4 }],
    bodyForces: [{ id: "gravity", element: "Q1", bx: 3, by: -9.81 }]
  };

  it("integrates nodal, edge and body loads into force and moment resultants", () => {
    const result = computeQ4AppliedLoadResultant(model);
    expect(result.fx).toBeCloseTo(25 + 1e5 * 0.01 + 3 * 1 * 0.01, 10);
    expect(result.fy).toBeCloseTo(-10 + 2e4 * 0.01 - 9.81 * 1 * 0.01, 10);
    expect(Number.isFinite(result.mz)).toBe(true);
  });

  it("confirms force, moment and original prescribed support preservation on generated levels", () => {
    const levels = createStructuredQ4ConvergenceLevels(model);
    for (const level of levels.slice(1)) {
      const audit = auditQ4RefinementTransfer(model, level.model);
      expect(audit.difference.fx).toBeCloseTo(0, 8);
      expect(audit.difference.fy).toBeCloseTo(0, 8);
      expect(audit.difference.mz).toBeCloseTo(0, 8);
      expect(audit.preservedOriginalSupports).toBe(model.supports.length);
    }
  });

  it("rejects a refined model that loses an original prescribed displacement", () => {
    const refined = createStructuredQ4ConvergenceLevels(model)[1].model;
    const broken = { ...refined, supports: refined.supports.filter(support => support.node !== "N1") };
    expect(() => auditQ4RefinementTransfer(model, broken)).toThrow(/changed or lost/);
  });

  it("rejects a refined model with a non-conservative applied load", () => {
    const refined = createStructuredQ4ConvergenceLevels(model)[1].model;
    const broken = { ...refined, loads: refined.loads.map(load => ({ ...load, fx: load.fx + 1 })) };
    expect(() => auditQ4RefinementTransfer(model, broken)).toThrow(/does not conserve applied fx/);
  });

  it("rejects invalid audit tolerances", () => {
    expect(() => auditQ4RefinementTransfer(model, model, -1)).toThrow(/tolerance/);
  });
});
