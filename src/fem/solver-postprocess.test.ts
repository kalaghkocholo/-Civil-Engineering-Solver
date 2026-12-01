import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import type { SolverModelEnvelope, SolverResultEnvelope } from "./solver-contract";
import {
  createContinuumPostprocessView, getContinuumElementSampleMeanScalars, getContinuumIntegrationPointScalars,
  getContinuumNodalScalarValues
} from "./solver-postprocess";

const cst: PlaneStressCSTModel = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
  materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
  loads: [], supports: []
};
const q4: PlaneStressQ4Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }],
  materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [], supports: []
};
const q8: Q8Model2D = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 }, { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 }
  ],
  materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q8-1", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "steel" }],
  loads: [], supports: []
};

function makeEnvelope(
  family: "cst-2d" | "q4-2d" | "q8-2d",
  sourceModel: PlaneStressCSTModel | PlaneStressQ4Model | Q8Model2D,
  count: number
): { model: SolverModelEnvelope; result: SolverResultEnvelope } {
  const element = sourceModel.elements[0];
  const model = {
    contractVersion: 1 as const, modelId: family + "-model", units: "SI" as const,
    analysis: { type: "linear-static" as const, elementFamily: family, formulation: "plane-stress" as const },
    model: sourceModel
  } as SolverModelEnvelope;
  const result: SolverResultEnvelope = {
    contractVersion: 1, requestId: "request-1", modelId: model.modelId,
    engine: { engineId: "test-engine", engineVersion: "1.0.0" },
    status: "completed",
    results: {
      displacements: sourceModel.nodes.map((node, index) => ({ entityId: node.id, ux: index * 1e-6, uy: -index * 2e-6 })),
      reactions: sourceModel.nodes.map(node => ({ entityId: node.id, rx: 0, ry: 0 })),
      elementResults: [{
        entityId: element.id, measure: 1,
        integrationPoints: Array.from({ length: count }, (_, index) => ({
          naturalCoordinates: { xi: index / Math.max(1, count - 1), eta: -0.5 },
          jacobianDeterminant: 0.25,
          position: { x: index / Math.max(1, count), y: 0.5 },
          stress: { xx: 10 + index, yy: 20 + index, zz: 0, xy: 3 },
          strain: { xx: 1e-6 + index, yy: 2e-6, xy: 3e-6 },
          equivalentStress: 30 + index
        }))
      }],
      solverDiagnostics: {
        matrixClass: "spd", method: "test", relativeResidual: 1e-12, absoluteResidual: 1e-8,
        runtimeMs: 1, converged: true
      }
    },
    diagnostics: []
  };
  return { model, result };
}

describe("family-agnostic continuum post-processing view", () => {
  it.each([
    ["CST", "cst-2d", cst, 1],
    ["Q4", "q4-2d", q4, 4],
    ["Q8 3x3", "q8-2d", q8, 9],
    ["Q8 5x5", "q8-2d", q8, 25]
  ] as const)("preserves raw integration-point data for %s", (_label, family, source, count) => {
    const { model, result } = makeEnvelope(family, source, count);
    const view = createContinuumPostprocessView(model, result);
    expect(view.family).toBe(family);
    expect(view.elements[0].integrationPoints).toHaveLength(count);
    expect(view.elements[0].integrationPoints.map(point => point.index)).toEqual(Array.from({ length: count }, (_, i) => i));
    expect(getContinuumIntegrationPointScalars(view, "sx").map(item => item.value)).toEqual(
      Array.from({ length: count }, (_, i) => 10 + i)
    );
    expect(getContinuumIntegrationPointScalars(view, "vonMises")).toHaveLength(count);
  });

  it("provides an explicitly labelled arithmetic integration-point mean for element contour display", () => {
    const { model, result } = makeEnvelope("q8-2d", q8, 9);
    const view = createContinuumPostprocessView(model, result);
    const means = getContinuumElementSampleMeanScalars(view, "sx");
    expect(means).toEqual([{
      elementId: "Q8-1", value: 14, sampleCount: 9, reduction: "arithmetic-sample-mean"
    }]);
  });

  it("provides common nodal displacement and reaction fields without inventing nodal stress", () => {
    const { model, result } = makeEnvelope("q4-2d", q4, 4);
    const view = createContinuumPostprocessView(model, result);
    expect(getContinuumNodalScalarValues(view, "displacement")[2].value).toBeCloseTo(Math.hypot(2e-6, -4e-6));
    expect(getContinuumNodalScalarValues(view, "rx")).toHaveLength(4);
    expect(view.nodes.every(node => !("stress" in node))).toBe(true);
  });

  it("rejects incomplete element coverage, mismatched model identity and invalid point counts", () => {
    const { model, result } = makeEnvelope("cst-2d", cst, 1);
    expect(() => createContinuumPostprocessView(model, { ...result, modelId: "other-model" }))
      .toThrow(/model ID does not match/);
    const missing = { ...result, results: { ...result.results!, elementResults: [] } };
    expect(() => createContinuumPostprocessView(model, missing)).toThrow(/does not cover every model element/);
    const malformed = {
      ...result,
      results: {
        ...result.results!,
        elementResults: [{ ...result.results!.elementResults![0], integrationPoints: [] }]
      }
    };
    expect(() => createContinuumPostprocessView(model, malformed)).toThrow(/must preserve/);
  });

  it("rejects non-finite raw stress values instead of propagating them to contours", () => {
    const { model, result } = makeEnvelope("q4-2d", q4, 4);
    const malformed = {
      ...result,
      results: {
        ...result.results!,
        elementResults: [{
          ...result.results!.elementResults![0],
          integrationPoints: result.results!.elementResults![0].integrationPoints!.map((point, index) =>
            index === 0 ? { ...point, stress: { ...point.stress!, xx: Number.NaN } } : point
          )
        }]
      }
    };
    expect(() => createContinuumPostprocessView(model, malformed)).toThrow(/sigma-x/);
  });

  it("rejects an incomplete solver envelope", () => {
    const { model, result } = makeEnvelope("q4-2d", q4, 4);
    expect(() => createContinuumPostprocessView(model, { ...result, status: "failed", results: undefined }))
      .toThrow(/requires a completed solver result/);
  });
});
