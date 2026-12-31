import { describe, expect, it } from "vitest";
import {
  assessSolverModelScope, isSolverRequestSupported, SOLVER_CONTRACT_VERSION, validateSolverModelEnvelope,
  validateSolverRequest, type SolverCapabilities, type SolverRequest
} from "./solver-contract";
import type { PlaneStressCSTModel, PlaneStressQ4Model, Q8Model2D } from "../domain/model";
import type { SolverResultData } from "./solver-contract";
import { restoreQ4WorkspaceResult } from "./solver-client";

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


const q8: Q8Model2D = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 },
    { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 }
  ],
  materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q8-1", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "steel" }],
  loads: [],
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
  dimensions: [2], elementFamilies: ["truss-2d", "cst-2d", "q4-2d", "q8-2d"],
  formulations: ["plane-stress", "plane-strain"], elementFormulations: ["standard", "pian-sumihara", "eas5"],
  analysisTypes: ["linear-static"], matrixClasses: ["spd"], maxDof: 10000,
  quantities: ["displacement", "reaction", "stress", "strain", "equilibrium"],
  solverAlgorithms: {
    "truss-2d": ["dense-direct"], "cst-2d": ["dense-direct", "sparse-pcg"],
    "q4-2d": ["dense-direct", "sparse-pcg", "sparse-direct"], "q8-2d": ["sparse-direct"]
  }
};

describe("versioned solver contract", () => {

  it("accepts the independent Q8 model and rejects invalid Q8 edge topology/actions", () => {
    const q8Envelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-contract", units: "SI",
      analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" },
      model: q8
    };
    expect(() => validateSolverModelEnvelope(q8Envelope)).not.toThrow();
    const q8Request: SolverRequest = {
      ...request, model: q8Envelope,
      resourceLimits: { maxDof: 16 }
    };
    expect(isSolverRequestSupported(q8Request, capabilities)).toEqual({ supported: true, reasons: [] });
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope,
      model: { ...q8, elements: [{ ...q8.elements[0], nodes: ["A", "B", "C", "D", "AB", "BC", "CD"] }] }
    })).toThrow(/eight-node connectivity/i);
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope,
      model: { ...q8, edgePressures: [{ id: "p1", element: "Q8-1", edge: 8, pressure: 100 }] }
    })).toThrow(/invalid edge index/i);
  });

  it("validates Q8 quadrature settings and sparse-direct-only preferences", () => {
    const q8Envelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-contract-options", units: "SI",
      analysis: {
        type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress",
        integrationOrder: 5, boundaryIntegrationOrder: 3, allowUncertainJacobian: false
      }, model: q8
    };
    const q8Request: SolverRequest = {
      ...request, model: q8Envelope, resourceLimits: { maxDof: 16 },
      solverPreferences: { algorithm: "sparse-direct", ordering: "minimum-degree" }
    };
    expect(() => validateSolverRequest(q8Request)).not.toThrow();
    expect(() => validateSolverRequest({ ...q8Request, solverPreferences: { algorithm: "dense-direct" } }))
      .toThrow(/Q8 currently supports sparse-direct Cholesky only/i);
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope, analysis: { ...q8Envelope.analysis, integrationOrder: 4 }
    })).toThrow(/integration order must be 3 or 5/i);
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope, analysis: { ...q8Envelope.analysis, allowUncertainJacobian: "yes" }
    })).toThrow(/override must be boolean/i);
  });

  it("assesses supported, experimental and out-of-scope physics before solver dispatch", () => {
    expect(assessSolverModelScope(request.model)).toMatchObject({
      status: "implemented-case-bounded", elementFamily: "q4-2d", dimension: 2
    });
    expect(assessSolverModelScope({
      ...request.model, analysis: { type: "modal", elementFamily: "q4-2d", formulation: "plane-stress" }
    })).toMatchObject({ status: "unsupported", reasons: ["analysis-type-not-supported:modal"] });
    expect(assessSolverModelScope({
      ...request.model, analysis: { type: "linear-static", elementFamily: "solid-3d", dimension: 3 }
    })).toMatchObject({ status: "unsupported", reasons: expect.arrayContaining([
      "element-family-not-supported:solid-3d", "spatial-dimension-not-supported:3d"
    ]) });
    expect(assessSolverModelScope({
      ...request.model, analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-strain" }
    })).toMatchObject({ status: "experimental", elementFamily: "q8-2d" });
    expect(assessSolverModelScope({ model: q4 })).toMatchObject({ status: "invalid" });
  });

  it("rejects explicitly requested numerical algorithms absent from an engine's family-specific capability declaration", () => {
    const luRequest: SolverRequest = { ...request, solverPreferences: { algorithm: "sparse-direct-lu" } };
    expect(isSolverRequestSupported(luRequest, capabilities)).toMatchObject({
      supported: false, reasons: ["solver-algorithm:sparse-direct-lu"]
    });
    const q8Request: SolverRequest = {
      ...request,
      model: { ...request.model, analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" }, model: q8 } as SolverRequest["model"],
      resourceLimits: { maxDof: 100 },
      solverPreferences: { algorithm: "sparse-pcg" }
    };
    expect(isSolverRequestSupported(q8Request, capabilities).reasons).toContain("solver-algorithm:sparse-pcg");
  });

  it("accepts a valid SI Q4 request and supported capability declaration", () => {
    expect(() => validateSolverRequest(request)).not.toThrow();
    expect(isSolverRequestSupported(request, capabilities)).toEqual({ supported: true, reasons: [] });
  });

  it("accepts explicit sparse LU only for Q4 evaluation requests", () => {
    const luRequest: SolverRequest = {
      ...request,
      solverPreferences: { algorithm: "sparse-direct-lu" }
    };
    expect(() => validateSolverRequest(luRequest)).not.toThrow();

    const q8Envelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-lu-not-supported", units: "SI",
      analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" },
      model: q8
    };
    expect(() => validateSolverRequest({
      ...request, model: q8Envelope, resourceLimits: { maxDof: 100 },
      solverPreferences: { algorithm: "sparse-direct-lu" }
    })).toThrow(/only for explicit Rust Q4 evaluations/i);
  });

  it("requires an engine to declare B-bar capability for explicit Q4 B-bar requests", () => {
    const q4Analysis = request.model.analysis;
    if (q4Analysis.elementFamily !== "q4-2d") throw new Error("Expected Q4 base request.");
    const bbarRequest: SolverRequest = {
      ...request,
      model: {
        ...request.model,
        analysis: { ...q4Analysis, formulation: "plane-strain", elementFormulation: "bbar" }
      } as SolverRequest["model"]
    };
    expect(() => validateSolverRequest(bbarRequest)).not.toThrow();
    expect(isSolverRequestSupported(bbarRequest, capabilities).reasons).toContain("element-formulation:bbar");
    const bbarCapable = { ...capabilities, elementFormulations: ["bbar"] as SolverCapabilities["elementFormulations"] };
    expect(isSolverRequestSupported(bbarRequest, bbarCapable)).toEqual({ supported: true, reasons: [] });
    expect(() => validateSolverModelEnvelope({
      ...bbarRequest.model,
      analysis: { ...bbarRequest.model.analysis, formulation: "plane-stress" }
    })).toThrow(/B-bar formulation is available only for plane-strain/i);
  });

  it("rejects unknown contract versions and missing physical formulation", () => {
    expect(() => validateSolverModelEnvelope({ ...request.model, contractVersion: 99 }))
      .toThrow(/unsupported contract version/i);
    expect(() => validateSolverModelEnvelope({
      ...request.model, analysis: { type: "linear-static", elementFamily: "q4-2d" }
    })).toThrow(/explicit plane-stress or plane-strain/i);
  });

  it("rejects Q4 edge tractions on internal interfaces and isolated nodes", () => {
    const twoElementQ4 = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "E", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
        { id: "C", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
      ],
      materials: q4.materials,
      elements: [
        { id: "Q1", nodes: ["A", "B", "E", "D"], material: "steel" },
        { id: "Q2", nodes: ["B", "C", "F", "E"], material: "steel" }
      ],
      loads: [],
      supports: [{ node: "A", ux: 0, uy: 0 }]
    };
    const envelope = { ...request.model, model: twoElementQ4 };
    expect(() => validateSolverModelEnvelope({
      ...envelope,
      model: { ...twoElementQ4, edgeTractions: [{ id: "internal", element: "Q1", edge: 1, tx: 100, ty: 0 }] }
    })).toThrow(/exterior boundary edge/i);

    expect(() => validateSolverModelEnvelope({
      ...envelope,
      model: { ...twoElementQ4, nodes: [...twoElementQ4.nodes, { id: "ORPHAN", x: 3, y: 3 }] }
    })).toThrow(/isolated nodes/i);
  });

  it("rejects malformed element connectivity and duplicate quantities", () => {
    expect(() => validateSolverModelEnvelope({
      ...request.model, model: { ...q4, elements: [{ ...q4.elements[0], nodes: ["A", "B", "C"] }] }
    })).toThrow(/invalid connectivity/i);
    expect(() => validateSolverRequest({ ...request, quantities: ["stress", "stress"] }))
      .toThrow(/unique supported quantities/i);
  });

  it("rejects invalid physical values, duplicate IDs and dangling continuum references", () => {
    const invalidModels: unknown[] = [
      { ...q4, nodes: [{ ...q4.nodes[0], x: Number.NaN }, ...q4.nodes.slice(1)] },
      { ...q4, nodes: [...q4.nodes, { ...q4.nodes[0] }] },
      { ...q4, materials: [{ ...q4.materials[0], E: -1 }] },
      { ...q4, materials: [{ ...q4.materials[0], nu: 0.5 }] },
      { ...q4, elements: [{ ...q4.elements[0], nodes: ["A", "B", "missing", "D"] }] },
      { ...q4, nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }, { id: "D", x: 1, y: 1 }] },
      { ...q4, nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 2, y: 0 }, { id: "D", x: 0, y: 1 }] },
      { ...q4, elements: [{ ...q4.elements[0], material: "missing" }] },
      { ...q4, loads: [{ node: "missing", fx: 1, fy: 0 }] },
      { ...q4, supports: [{ node: "missing", ux: 0, uy: 0 }] },
      { ...q4, supports: [...q4.supports, q4.supports[0]] },
      { ...q4, edgeTractions: [{ id: "edge", element: "Q1", edge: 4, tx: 1, ty: 0 }] }
    ];
    for (const model of invalidModels) {
      expect(() => validateSolverModelEnvelope({ ...request.model, model })).toThrow();
    }
  });

  it("rejects malformed truss member, load and support data", () => {
    const trussEnvelope = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "truss-1", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: {
        nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }],
        members: [{ id: "M1", a: "A", b: "B", E: 200e9, A: 0.01 }],
        loads: [{ node: "B", fx: 1, fy: 0 }],
        supports: [{ node: "A", ux: true, uy: true }]
      }
    };
    expect(() => validateSolverModelEnvelope(trussEnvelope)).not.toThrow();
    expect(() => validateSolverModelEnvelope({
      ...trussEnvelope, model: { ...trussEnvelope.model, members: [{ ...trussEnvelope.model.members[0], E: 0 }] }
    })).toThrow(/member/);
    expect(() => validateSolverModelEnvelope({
      ...trussEnvelope, model: { ...trussEnvelope.model, loads: [{ node: "ghost", fx: 1, fy: 0 }] }
    })).toThrow(/load/);
  });

  it("rejects truss member lengths that overflow despite finite node coordinates", () => {
    const trussEnvelope = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "overflow-length", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: {
        nodes: [{ id: "A", x: -1e308, y: 0 }, { id: "B", x: 1e308, y: 0 }],
        members: [{ id: "M1", a: "A", b: "B", E: 200e9, A: 0.01 }],
        loads: [], supports: [{ node: "A", ux: true, uy: true }]
      }
    };
    expect(() => validateSolverModelEnvelope(trussEnvelope)).toThrow(/non-finite length/);
  });

  it("accepts dense and PCG preferences for CST while rejecting sparse-direct", () => {
    const cstModel: PlaneStressCSTModel = {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
      materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
      loads: [],
      supports: [{ node: "A", ux: 0, uy: 0 }]
    };
    const cstRequest: SolverRequest = {
      ...request,
      model: {
        contractVersion: SOLVER_CONTRACT_VERSION, modelId: "cst-preferences", units: "SI",
        analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
        model: cstModel
      }
    };
    expect(() => validateSolverRequest({ ...cstRequest, solverPreferences: { algorithm: "dense-direct" } })).not.toThrow();
    expect(() => validateSolverRequest({ ...cstRequest, solverPreferences: { algorithm: "sparse-pcg" } })).not.toThrow();
    expect(() => validateSolverRequest({ ...cstRequest, solverPreferences: { algorithm: "sparse-direct" } }))
      .toThrow(/sparse-direct is not supported/i);
  });

  it("rejects zero-area CST geometry before dispatching to a numerical engine", () => {
    const cstEnvelope = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "degenerate-cst", units: "SI",
      analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
      model: {
        nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 2, y: 0 }],
        materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
        elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
        loads: [], supports: [{ node: "A", ux: 0, uy: 0 }]
      }
    };
    expect(() => validateSolverModelEnvelope(cstEnvelope)).toThrow(/zero or invalid area/);
  });

  it("rejects zero-length truss members even when their node IDs differ", () => {
    const trussEnvelope = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "zero-length", units: "SI",
      analysis: { type: "linear-static", elementFamily: "truss-2d" },
      model: {
        nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 0, y: 0 }],
        members: [{ id: "M1", a: "A", b: "B", E: 200e9, A: 0.01 }],
        loads: [], supports: [{ node: "A", ux: true, uy: true }]
      }
    };
    expect(() => validateSolverModelEnvelope(trussEnvelope)).toThrow(/zero or non-finite length/);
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

  it("rejects requested quantities and resource ceilings the engine cannot guarantee", () => {
    const energyRequest = { ...request, quantities: ["strain-energy"] as SolverRequest["quantities"] };
    expect(isSolverRequestSupported(energyRequest, capabilities).reasons).toContain("quantity:strain-energy");
    const runtimeRequest = { ...request, resourceLimits: { maxDof: 1000, maxRuntimeMs: 5000 } };
    expect(isSolverRequestSupported(runtimeRequest, capabilities).reasons).toContain("runtime-budget-unsupported");
    const memoryRequest = { ...request, resourceLimits: { maxDof: 1000, maxMemoryBytes: 1024 * 1024 } };
    expect(isSolverRequestSupported(memoryRequest, capabilities).reasons).toContain("memory-budget-unsupported");
  });

  it("rejects unsafe-integer resource limits before JSON serialization", () => {
    expect(() => validateSolverRequest({
      ...request, resourceLimits: { maxDof: Number.MAX_SAFE_INTEGER + 1 }
    })).toThrow(/resource limits must be finite and positive/i);
    expect(() => validateSolverRequest({
      ...request, resourceLimits: { maxDof: 1000, maxRuntimeMs: Number.MAX_SAFE_INTEGER + 1 }
    })).toThrow(/maxRuntimeMs must be a positive integer/i);
    expect(() => validateSolverRequest({
      ...request, resourceLimits: { maxDof: 1000, maxMemoryBytes: Number.MAX_SAFE_INTEGER + 1 }
    })).toThrow(/maxMemoryBytes must be a positive integer/i);
  });

  it("rejects non-positive or non-relative tolerances and invalid resource limits", () => {
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, relativeResidual: 0 }
    })).toThrow(/finite and positive/i);
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, relativeResidual: 1 }
    })).toThrow(/in \(0, 1\)/i);
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, relativeResidual: 2 }
    })).toThrow(/in \(0, 1\)/i);
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, forceBalanceRelative: 1.5 }
    })).toThrow(/in \(0, 1\)/i);
    expect(() => validateSolverRequest({
      ...request, tolerances: { ...request.tolerances, absoluteResidual: 1e-12 }
    })).not.toThrow();
    expect(() => validateSolverRequest({
      ...request, resourceLimits: { maxDof: 0 }
    })).toThrow(/finite and positive/i);
  });
  it("fills zero reactions at unconstrained Q4 nodes when the contract returns support reactions only", () => {
    const supportOnlyResult: SolverResultData = {
      displacements: q4.nodes.map(node => ({ entityId: node.id, ux: 0, uy: 0 })),
      reactions: [{ entityId: "A", rx: -100, ry: 0 }],
      elementResults: [{
        entityId: "Q1",
        measure: 1,
        integrationPoints: [-1, 1].flatMap(xi => [-1, 1].map(eta => ({
          naturalCoordinates: { xi: xi / Math.sqrt(3), eta: eta / Math.sqrt(3) },
          jacobianDeterminant: 0.25,
          stress: { xx: 0, yy: 0, zz: 0, xy: 0 },
          strain: { xx: 0, yy: 0, xy: 0 },
          equivalentStress: 0
        })))
      }],
      equilibrium: {
        forceResidualN: 0,
        forceResidualComponentsN: { x: 0, y: 0 },
        momentBalance: { appliedMomentNm: 0, nodalResidualMomentNm: 0, residualNm: 0 },
        relativeForceImbalance: 0,
        relativeMomentImbalance: 0
      },
      solverDiagnostics: {
        matrixClass: "spd",
        method: "faer-sparse-llt",
        relativeResidual: 0,
        absoluteResidual: 0,
        runtimeMs: 1,
        converged: true
      }
    };
    const restored = restoreQ4WorkspaceResult(q4, supportOnlyResult);
    expect(restored.reactions).toEqual({
      A: { rx: -100, ry: 0 },
      B: { rx: 0, ry: 0 },
      C: { rx: 0, ry: 0 },
      D: { rx: 0, ry: 0 }
    });
  });


  it("accepts supported nodal, edge, pressure and body actions with partial prescribed supports", () => {
    const cstModel: PlaneStressCSTModel = {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
      materials: [{ id: "steel", E: 210e9, nu: 0.3, thickness: 0.01 }],
      elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
      loads: [{ node: "B", fx: 10, fy: -5 }],
      supports: [{ node: "A", ux: null, uy: -0.001 }],
      edgeTractions: [{ id: "cst-edge", element: "T1", edge: 2, tx: 100, ty: -20 }],
      bodyForces: [{ id: "cst-body", element: "T1", bx: 0, by: -7850 }]
    };
    const cstEnvelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "cst-actions", units: "SI",
      analysis: { type: "linear-static", elementFamily: "cst-2d", formulation: "plane-stress" },
      model: cstModel
    };
    expect(() => validateSolverModelEnvelope(cstEnvelope)).not.toThrow();

    const q4WithActions: PlaneStressQ4Model = {
      ...q4,
      loads: [{ node: "C", fx: 100, fy: -25 }],
      supports: [{ node: "A", ux: null, uy: -0.002 }],
      edgeTractions: [{ id: "q4-edge", element: "Q1", edge: 0, tx: 250, ty: 0 }],
      bodyForces: [{ id: "q4-body", element: "Q1", bx: 0, by: -7850 }]
    };
    expect(() => validateSolverModelEnvelope({ ...request.model, model: q4WithActions })).not.toThrow();

    const q8WithActions: Q8Model2D = {
      ...q8,
      loads: [{ node: "C", fx: 80, fy: -10 }],
      supports: [{ node: "A", ux: null, uy: -0.001 }],
      edgeTractions: [{ id: "q8-edge", element: "Q8-1", edge: 0, tx: 150, ty: 0 }],
      edgePressures: [{ id: "q8-pressure", element: "Q8-1", edge: 1, pressure: 500 }],
      bodyForces: [{ id: "q8-body", element: "Q8-1", bx: 0, by: -7850 }]
    };
    const q8Envelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-actions", units: "SI",
      analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" },
      model: q8WithActions
    };
    expect(() => validateSolverModelEnvelope(q8Envelope)).not.toThrow();

    expect(() => validateSolverModelEnvelope({
      ...cstEnvelope,
      model: { ...cstModel, edgeTractions: [{ id: "bad-edge", element: "T1", edge: 3, tx: 1, ty: 0 }] }
    })).toThrow(/invalid edge index/i);
    expect(() => validateSolverModelEnvelope({
      ...request.model,
      model: { ...q4WithActions, bodyForces: [{ id: "bad-body", element: "missing", bx: 0, by: 1 }] }
    })).toThrow(/invalid element reference/i);
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope,
      model: { ...q8WithActions, edgePressures: [{ id: "bad-pressure", element: "Q8-1", edge: 1, pressure: Number.NaN }] }
    })).toThrow(/edge pressure must be finite/i);
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope,
      model: { ...q8WithActions, supports: [{ node: "A", ux: Number.NaN, uy: null }] }
    })).toThrow(/invalid node reference or prescribed displacement/i);
  });

  it("rejects non-manifold Q4 meshes and Q8 shared-edge or interior-pressure inconsistencies", () => {
    const nonManifoldQ4: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
        { id: "E", x: 1, y: -1 }, { id: "F", x: 0, y: -1 },
        { id: "G", x: 1, y: 2 }, { id: "H", x: 0, y: 2 }
      ],
      materials: q4.materials,
      elements: [
        { id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" },
        { id: "Q2", nodes: ["B", "A", "F", "E"], material: "steel" },
        { id: "Q3", nodes: ["A", "B", "G", "H"], material: "steel" }
      ],
      loads: [],
      supports: [{ node: "A", ux: 0, uy: 0 }]
    };
    expect(() => validateSolverModelEnvelope({ ...request.model, model: nonManifoldQ4 }))
      .toThrow(/non-manifold edge/i);

    const q8Adjacent: Q8Model2D = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
        { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 },
        { id: "AB", x: 0.5, y: 0 }, { id: "BC", x: 1, y: 0.5 },
        { id: "CD", x: 0.5, y: 1 }, { id: "DA", x: 0, y: 0.5 },
        { id: "BE", x: 1.5, y: 0 }, { id: "EF", x: 2, y: 0.5 },
        { id: "FC", x: 1.5, y: 1 }, { id: "BC-copy", x: 1, y: 0.5 }
      ],
      materials: q8.materials,
      elements: [
        { id: "Q8-left", nodes: ["A", "B", "C", "D", "AB", "BC", "CD", "DA"], material: "steel" },
        { id: "Q8-right", nodes: ["B", "E", "F", "C", "BE", "EF", "FC", "BC-copy"], material: "steel" }
      ],
      loads: [],
      supports: [{ node: "A", ux: 0, uy: 0 }]
    };
    const q8Envelope: SolverRequest["model"] = {
      contractVersion: SOLVER_CONTRACT_VERSION, modelId: "q8-adjacent", units: "SI",
      analysis: { type: "linear-static", elementFamily: "q8-2d", formulation: "plane-stress" },
      model: q8Adjacent
    };
    expect(() => validateSolverModelEnvelope(q8Envelope)).toThrow(/same midside node/i);

    const conformingQ8: Q8Model2D = {
      ...q8Adjacent,
      elements: [
        q8Adjacent.elements[0],
        { ...q8Adjacent.elements[1], nodes: ["B", "E", "F", "C", "BE", "EF", "FC", "BC"] as Q8Model2D["elements"][number]["nodes"] }
      ],
      nodes: q8Adjacent.nodes.filter(node => node.id !== "BC-copy")
    };
    expect(() => validateSolverModelEnvelope({
      ...q8Envelope,
      model: {
        ...conformingQ8,
        edgePressures: [{ id: "internal-pressure", element: "Q8-left", edge: 1, pressure: 100 }]
      }
    })).toThrow(/exterior boundary edge/i);
  });

});


describe("truss solver contract declared-scope rejection", () => {
  const base = {
    contractVersion: SOLVER_CONTRACT_VERSION,
    modelId: "scope-truss",
    units: "SI",
    analysis: { type: "linear-static", elementFamily: "truss-2d" },
    model: {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
      members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
      loads: [{ node: "B", fx: 1000, fy: 0 }],
      supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
    }
  };

  it.each([
    ["distributedLoads", "TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED"],
    ["thermalLoads", "TRUSS_THERMAL_LOAD_UNSUPPORTED"],
    ["selfWeight", "TRUSS_SELF_WEIGHT_UNSUPPORTED"],
    ["loadCases", "TRUSS_MULTIPLE_LOAD_CASES_UNSUPPORTED"],
    ["geometricNonlinearity", "TRUSS_NONLINEAR_ANALYSIS_UNSUPPORTED"],
    ["dynamic", "TRUSS_DYNAMIC_ANALYSIS_UNSUPPORTED"]
  ])("rejects unsupported truss property %s", (property, code) => {
    expect(() => validateSolverModelEnvelope({
      ...base, model: { ...base.model, [property]: true }
    })).toThrow(code);
  });

  it("rejects frame-member properties and nonzero prescribed truss displacements", () => {
    expect(() => validateSolverModelEnvelope({
      ...base, model: { ...base.model, members: [{ ...base.model.members[0], I: 1e-6 }] }
    })).toThrow("TRUSS_FRAME_BEHAVIOR_UNSUPPORTED");
    expect(() => validateSolverModelEnvelope({
      ...base, model: { ...base.model, supports: [{ node: "A", ux: 0.001, uy: true }] }
    })).toThrow("TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED");
  });

  it("rejects 3D node coordinates and preserves the SI-only contract", () => {
    expect(() => validateSolverModelEnvelope({
      ...base, model: { ...base.model, nodes: [{ id: "A", x: 0, y: 0, z: 0 }, base.model.nodes[1]] }
    })).toThrow("TRUSS_3D_UNSUPPORTED");
    expect(() => validateSolverModelEnvelope({ ...base, units: "mm" }))
      .toThrow(/invalid or uses an unsupported contract version/i);
  });
});
