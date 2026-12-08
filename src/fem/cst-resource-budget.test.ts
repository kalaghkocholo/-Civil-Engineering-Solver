import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import {
  assessCSTResourceBudget,
  CST_DEFAULT_WORKING_SET_BUDGET_BYTES,
  estimateTypeScriptCSTPcgWorkingSetBytes
} from "./cst-resource-budget";

const model: PlaneStressCSTModel = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "mat" }],
  materials: [{ id: "mat", E: 1000, nu: 0.25, thickness: 1 }],
  loads: [{ node: "C", fx: 1, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "B", ux: null, uy: 0 }]
};

describe("TypeScript CST PCG resource preflight", () => {
  it("bounds the full-DOF sparse pattern and accounts for element recovery records", () => {
    const estimate = estimateTypeScriptCSTPcgWorkingSetBytes(3, 1, 6, 1, 2);
    expect(estimate.nonzerosUpperBound).toBe(36);
    expect(estimate.bytes).toBeGreaterThan(24 * 1024 * 1024);
    expect(estimate.bytes).toBeLessThan(CST_DEFAULT_WORKING_SET_BUDGET_BYTES);
  });

  it("rejects a request whose configured memory budget is below the estimated working set", () => {
    const result = assessCSTResourceBudget(model, { maxMemoryBytes: 1 });
    expect(result).toMatchObject({
      totalDofs: 6,
      dofWithinLimit: true,
      memoryWithinLimit: false,
      status: "memory-limit",
      estimateMethod: "typescript-cst-map-pcg-working-set-upper-bound-v1"
    });
    expect(result.estimatedWorkingSetBytes).toBeGreaterThan(1);
  });

  it("accounts for load, support, edge-traction and body-force records", () => {
    const base = estimateTypeScriptCSTPcgWorkingSetBytes(3, 1, 6);
    const loaded = estimateTypeScriptCSTPcgWorkingSetBytes(3, 1, 6, 2, 3, 4, 5);
    expect(loaded.bytes).toBeGreaterThan(base.bytes);
  });
});
