import { describe, expect, it } from "vitest";
import {
  isSolverRequestSupported, SOLVER_CONTRACT_VERSION, validateSolverModelEnvelope,
  validateSolverRequest, type SolverCapabilities, type SolverRequest
} from "./solver-contract";
import type { PlaneStressQ4Model } from "../domain/model";

const q4: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [{ node: "C", fx: 100, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }]
};

const request: SolverRequest = {
  requestId: "req-001",
  model: {
    contractVersion: SOLVER_CONTRACT_VERSION, modelId: "model-001", units: "SI",
    analysis: { type: "linear-static", elementFamily: "q4-2d", formulation: "plane-stress" },
    model: q4
  },
  quantities: ["displacement", "reaction", "stress", "equilibrium"],
  tolerances: { relativeResidual: 1e-8, forceBalanceRelative: 1e-8 },
  resourceLimits: { maxDof: 1000 }
};

const capabilities: SolverCapabilities = {
  engineId: "reference-ts", engineVersion: "0.1.0", contractVersions: [1],
  dimensions: [2], elementFamilies: ["truss-2d", "cst-2d", "q4-2d"],
  formulations: ["plane-stress", "plane-strain"], analysisTypes: ["linear-static"],
  matrixClasses: ["spd"], maxDof: 10000
};

describe("versioned solver contract", () => {
  it("accepts a valid SI Q4 request and supported capability declaration", () => {
    expect(() => validateSolverRequest(request)).not.toThrow();
    expect(isSolverRequestSupported(request, capabilities)).toEqual({ supported: true, reasons: [] });
  });

  it("rejects unknown contract versions and missing physical formulation", () => {
    expect(() => validateSolverModelEnvelope({ ...request.model, contractVersion: 99 }))
      .toThrow(/unsupported contract version/i);
    expect(() => validateSolverModelEnvelope({
      ...request.model, analysis: { type: "linear-static", elementFamily: "q4-2d" }
    })).toThrow(/explicit plane-stress or plane-strain/i);
  });

  it("rejects malformed element connectivity and duplicate quantities", () => {
    expect(() => validateSolverModelEnvelope({
      ...request.model, model: { ...q4, elements: [{ ...q4.elements[0], nodes: ["A", "B", "C"] }] }
    })).toThrow(/invalid connectivity/i);
    expect(() => validateSolverRequest({ ...request, quantities: ["stress", "stress"] }))
      .toThrow(/unique supported quantities/i);
  });

  it("reports capability mismatches explicitly instead of silently selecting an engine", () => {
    const limited = { ...capabilities, elementFamilies: ["cst-2d"] as SolverCapabilities["elementFamilies"], maxDof: 7 };
    const result = isSolverRequestSupported(request, limited);
    expect(result.supported).toBe(false);
    expect(result.reasons).toContain("element-family");
    expect(result.reasons).toContain("engine-dof-capability");
  });


  it("compares actual model DOFs, not the requested maximum budget, with engine capacity", () => {
    const withinCapacity = { ...capabilities, maxDof: 8 };
    expect(isSolverRequestSupported(request, withinCapacity).supported).toBe(true);
    const tooSmallBudget = { ...request, resourceLimits: { maxDof: 7 } };
    expect(isSolverRequestSupported(tooSmallBudget, capabilities).reasons)
      .toContain("request-dof-budget");
  });

  it("rejects non-positive tolerances and invalid resource limits", () => {
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, relativeResidual: 0 }
    })).toThrow(/finite and positive/i);
    expect(() => validateSolverRequest({
      ...request, resourceLimits: { maxDof: 0 }
    })).toThrow(/finite and positive/i);
  });
});
