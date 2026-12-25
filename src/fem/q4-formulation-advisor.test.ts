import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { assessQ4Formulation } from "./q4-formulation-advisor";

function model(nu = 0.3): PlaneStressQ4Model {
  return {
    nodes: [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
      { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
    ],
    materials: [{ id: "m", E: 1000, nu, thickness: 0.2 }],
    elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" }],
    loads: [], supports: [{ node: "A", ux: 0, uy: 0 }]
  };
}

describe("Q4 formulation advisor", () => {
  it("uses standard Q4 as a conservative general-purpose baseline", () => {
    const result = assessQ4Formulation(model(), "plane-stress");
    expect(result.selectedFormulation).toBe("standard");
    expect(result.confidence).toBe("low");
    expect(result.nearIncompressibleScreen).toBe(false);
    expect(result.candidateOrder).toEqual(["standard", "pian-sumihara", "eas5"]);
    expect(result.meshQuality.warningCount).toBe(0);
  });

  it("keeps EAS5 opt-in for bending-dominant meshes even when generic quality screens pass", () => {
    const result = assessQ4Formulation(model(), "plane-stress", { behavior: "bending-dominant" });
    expect(result.selectedFormulation).toBe("standard");
    expect(result.confidence).toBe("low");
    expect(result.meshQuality.warningCount).toBe(0);
    expect(result.candidateOrder).toEqual(["standard", "pian-sumihara", "eas5"]);
    expect(result.warnings.join(" ")).toMatch(/EAS5 remains experimental and opt-in/);
    expect(result.evidenceNotes.join(" ")).toMatch(/formulation-specific bending locking/);
  });

  it("does not select a formulation from Poisson ratio alone", () => {
    const result = assessQ4Formulation(model(0.499), "plane-strain");
    expect(result.selectedFormulation).toBe("standard");
    expect(result.nearIncompressibleScreen).toBe(true);
    expect(result.maxBulkToShearRatio).toBeGreaterThan(400);
    expect(result.warnings.join(" ")).toMatch(/not an automatic formulation rule/);
    expect(result.warnings.join(" ")).toMatch(/dedicated hybrid/);
  });

  it("declines to switch formulations automatically when bending and near-incompressibility coincide", () => {
    const result = assessQ4Formulation(model(0.499), "plane-strain", { behavior: "bending-dominant" });
    expect(result.selectedFormulation).toBe("standard");
    expect(result.warnings.join(" ")).toMatch(/both flagged/);
    expect(result.candidateOrder[0]).toBe("standard");
  });

  it("retains the baseline and warns rather than treating poor mesh quality with a different formulation", () => {
    const stretched: PlaneStressQ4Model = {
      ...model(),
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 100, y: 0 },
        { id: "C", x: 100, y: 1 }, { id: "D", x: 0, y: 1 }
      ]
    };
    const result = assessQ4Formulation(stretched, "plane-stress", { behavior: "bending-dominant" });
    expect(result.selectedFormulation).toBe("standard");
    expect(result.meshQuality.warningCount).toBe(1);
    expect(result.warnings.join(" ")).toMatch(/not a substitute for repairing/);
    expect(result.candidateOrder[0]).toBe("standard");
  });

  it("rejects missing material references and invalid advisor modes", () => {
    expect(() => assessQ4Formulation({ ...model(), elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "missing" }] }))
      .toThrow(/missing material/);
    expect(() => assessQ4Formulation(model(), "plane-stress", { behavior: "unknown" as never }))
      .toThrow(/behavior/);
  });
});
