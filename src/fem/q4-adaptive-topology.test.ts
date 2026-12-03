import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { createStructuredQ4Model } from "./mesh-generator";
import { analyzeQ4AdaptiveTopology, createQ4AdaptiveMeshRefinementPlan, createQ4RefinementClosurePlan } from "./q4-adaptive-topology";
import type { Q4StressErrorEstimate } from "./q4-stress-error";

const material = { id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 };
const mesh = (nx = 2, ny = 1) => createStructuredQ4Model(
  { width: nx, height: ny, divisionsX: nx, divisionsY: ny, materialId: "Steel" }, [material]
);

describe("Q4 adaptive topology", () => {
  it("classifies boundary and shared edges and builds symmetric neighbors", () => {
    const topology = analyzeQ4AdaptiveTopology(mesh());
    expect(topology.edges).toHaveLength(7);
    expect(topology.boundaryEdges).toHaveLength(6);
    expect(topology.interiorEdges).toHaveLength(1);
    expect(topology.elementNeighbors).toEqual({ Q1: ["Q2"], Q2: ["Q1"] });
  });

  it("rejects non-manifold edges, repeated nodes and missing connectivity", () => {
    const base = mesh(3, 1);
    const nonManifold = { ...base, elements: base.elements.map((e, i) => i < 2 ? { ...e, nodes: ["N1", "N2", "N5", "N4"] as [string,string,string,string] } : e) };
    expect(() => analyzeQ4AdaptiveTopology(nonManifold)).toThrow();
    const repeated = { ...base, elements: [{ ...base.elements[0], nodes: ["N1", "N2", "N2", "N4"] as [string,string,string,string] }] };
    expect(() => analyzeQ4AdaptiveTopology(repeated)).toThrow(/four distinct/);
    const missing = { ...base, elements: [{ ...base.elements[0], nodes: ["N1", "N2", "missing", "N4"] as [string,string,string,string] }] };
    expect(() => analyzeQ4AdaptiveTopology(missing)).toThrow(/missing node/);
  });

  it("detects partial coarse-fine edge neighbors and closes 2:1 refinement", () => {
    const nonconforming: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
        { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 0.5 },
        { id: "G", x: 2, y: 1 }, { id: "H", x: 1, y: 0.5 }
      ],
      materials: [material],
      elements: [
        { id: "coarse", nodes: ["A", "B", "C", "D"], material: "Steel" },
        { id: "fine-lower", nodes: ["B", "E", "F", "H"], material: "Steel" },
        { id: "fine-upper", nodes: ["H", "F", "G", "C"], material: "Steel" }
      ],
      loads: [], supports: []
    };
    const topology = analyzeQ4AdaptiveTopology(nonconforming);
    expect(topology.elementNeighbors.coarse).toEqual(["fine-lower", "fine-upper"]);
    const plan = createQ4RefinementClosurePlan(nonconforming, ["coarse"], {
      coarse: 1, "fine-lower": 0, "fine-upper": 0
    });
    expect(plan.selectedElementIds).toEqual(["coarse", "fine-lower", "fine-upper"]);
    expect(plan.closureElementIds).toEqual(["fine-lower", "fine-upper"]);
    expect(plan.resultingLevels).toEqual({ coarse: 2, "fine-lower": 1, "fine-upper": 1 });
  });

  it("rejects duplicate element connectivity and degenerate geometry", () => {
    const base = mesh(2, 1);
    expect(() => analyzeQ4AdaptiveTopology({ ...base, elements: [base.elements[0], { ...base.elements[0], id: "duplicate" }] })).toThrow(/duplicate element/);
    const degenerate = { ...base, nodes: base.nodes.map(n => n.id === "N2" ? { ...n, x: 0 } : n) };
    expect(() => analyzeQ4AdaptiveTopology(degenerate)).toThrow();
  });

  it("adds the minimum lower-level neighbor to preserve 2:1 balance", () => {
    const base = mesh(3, 1);
    const plan = createQ4RefinementClosurePlan(base, ["Q1"], { Q1: 1, Q2: 0, Q3: 0 });
    expect(plan.requestedElementIds).toEqual(["Q1"]);
    expect(plan.selectedElementIds).toEqual(["Q1", "Q2"]);
    expect(plan.closureElementIds).toEqual(["Q2"]);
    expect(plan.resultingLevels).toEqual({ Q1: 2, Q2: 1, Q3: 0 });
  });

  it("propagates closure to the next neighbor along a graded refinement chain", () => {
    const base = mesh(4, 1);
    const plan = createQ4RefinementClosurePlan(base, ["Q1", "Q2"], { Q1: 1, Q2: 1, Q3: 0, Q4: 0 });
    expect(plan.selectedElementIds).toEqual(["Q1", "Q2", "Q3"]);
    expect(plan.closureElementIds).toEqual(["Q3"]);
    expect(plan.resultingLevels).toEqual({ Q1: 2, Q2: 2, Q3: 1, Q4: 0 });
  });

  it("adds a neighbor exactly when the proposed level gap would exceed one", () => {
    const base = mesh(2, 1);
    const plan = createQ4RefinementClosurePlan(base, ["Q1"], { Q1: 0, Q2: 0 });
    expect(plan.selectedElementIds).toEqual(["Q1"]);
    expect(plan.closureElementIds).toEqual([]);
    expect(plan.resultingLevels.Q1 - plan.resultingLevels.Q2).toBe(1);
  });

  it("rejects unknown marks, invalid levels and initially unbalanced meshes", () => {
    const base = mesh();
    expect(() => createQ4RefinementClosurePlan(base, ["unknown"])).toThrow(/unknown Q4 element/);
    expect(() => createQ4RefinementClosurePlan(base, [], { Q1: -1 })).toThrow(/non-negative/);
    expect(() => createQ4RefinementClosurePlan(base, [], { Q1: 2, Q2: 0 })).toThrow(/not 2:1 balanced/);
    expect(() => createQ4RefinementClosurePlan(base, [], { other: 0 })).toThrow(/unknown Q4 element/);
  });
  it("connects Dörfler marking to the 2:1 topology closure plan", () => {
    const base = mesh(2, 1);
    const estimate: Q4StressErrorEstimate = {
      estimatorId: "q4-zz-spr-residual-v2",
      evidenceStatus: "heuristic-not-certified",
      guaranteedUpperBound: false,
      omittedContributions: ["singularity-and-data-oscillation", "equilibrated-stress-reconstruction", "computable-reliability-constant"],
      elements: [
        { elementId: "Q1", errorEnergy: 3, recoveredEnergy: 1, relativeError: 3 },
        { elementId: "Q2", errorEnergy: 1, recoveredEnergy: 1, relativeError: 1 }
      ],
      totalErrorEnergy: Math.sqrt(10), totalRecoveredEnergy: 1,
      globalRelativeError: Math.sqrt(10),
  relativeIndicatorStatus: "defined", recoveryMethod: "Q4-linear-polynomial-SPR", note: "test"
    };
    const plan = createQ4AdaptiveMeshRefinementPlan(base, estimate, 0.5, { Q1: 1, Q2: 0 });
    expect(plan.marking.selectedElementIds).toEqual(["Q1"]);
    expect(plan.closure.selectedElementIds).toEqual(["Q1", "Q2"]);
    expect(plan.closure.closureElementIds).toEqual(["Q2"]);
    expect(plan.topology.interiorEdges).toHaveLength(1);
    expect(plan.note).toMatch(/mesh is not mutated/);
  });

});
