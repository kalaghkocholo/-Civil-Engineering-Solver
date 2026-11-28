import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { createQ4RedRefinementPlan } from "./q4-red-refinement";
import { materializeQ4RedRefinement } from "./q4-red-refinement-transfer";

const base: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
  ],
  materials: [{ id: "Steel", E: 210e9, nu: 0.3, thickness: 0.02 }],
  elements: [
    { id: "Q1", nodes: ["A", "B", "C", "D"], material: "Steel" },
    { id: "Q2", nodes: ["B", "E", "F", "C"], material: "Steel" }
  ],
  loads: [{ node: "C", fx: 10, fy: -20 }],
  supports: [
    { node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 },
    { node: "B", ux: null, uy: 0 }, { node: "C", ux: null, uy: 0 }
  ],
  edgeTractions: [{ id: "T", element: "Q1", edge: 0, tx: 100, ty: -50 }],
  bodyForces: [{ id: "G", element: "Q1", bx: 2, by: -3 }]
};

describe("Q4 red-refinement transfer and materialization", () => {
  it("transfers loads and supports and conserves global force and moment", () => {
    const plan = createQ4RedRefinementPlan(base, ["Q1"]);
    const result = materializeQ4RedRefinement(base, plan);
    expect(result.model.elements).toHaveLength(5);
    expect(result.model.loads).toEqual(base.loads);
    expect(result.model.edgeTractions).toHaveLength(2);
    expect(result.model.bodyForces).toHaveLength(4);
    expect(result.audit.difference.fx).toBeCloseTo(0, 9);
    expect(result.audit.difference.fy).toBeCloseTo(0, 9);
    expect(result.audit.difference.mz).toBeCloseTo(0, 9);
    expect(result.audit.preservedOriginalSupports).toBe(base.supports.length);
    expect(result.requiresHangingNodeMpc).toBe(true);
  });

  it("interpolates prescribed edge and center DOFs only when parent data is complete", () => {
    const fullyFixed: PlaneStressQ4Model = {
      ...base,
      supports: base.nodes.slice(0, 4).map(node => ({ node: node.id, ux: 0, uy: 0 }))
    };
    const result = materializeQ4RedRefinement(fullyFixed, createQ4RedRefinementPlan(fullyFixed, ["Q1"]));
    const supportByNode = new Map(result.model.supports.map(support => [support.node, support]));
    expect(supportByNode.get("__q4_hanging__A__B")).toMatchObject({ ux: 0, uy: 0 });
    expect(supportByNode.get("__q4_center__Q1")).toMatchObject({ ux: 0, uy: 0 });
  });

  it("keeps the mesh conforming when all adjacent parents are selected", () => {
    const result = materializeQ4RedRefinement(base, createQ4RedRefinementPlan(base, ["Q1", "Q2"]));
    expect(result.requiresHangingNodeMpc).toBe(false);
    expect(result.model.elements).toHaveLength(8);
    expect(result.audit.difference.mz).toBeCloseTo(0, 9);
  });

  it("rejects conflicting interpolated support values and malformed lineage", () => {
    const conflict: PlaneStressQ4Model = {
      ...base,
      supports: [
        { node: "A", ux: 0, uy: 0 }, { node: "B", ux: 2, uy: 0 },
        { node: "C", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 },
        { node: "E", ux: 10, uy: 0 }, { node: "F", ux: 10, uy: 0 }
      ]
    };
    expect(() => materializeQ4RedRefinement(conflict, createQ4RedRefinementPlan(conflict, ["Q1", "Q2"]))).toThrow(/Conflicting/);
    const plan = createQ4RedRefinementPlan(base, ["Q1"]);
    expect(() => materializeQ4RedRefinement(base, { ...plan, parentChildren: [] })).toThrow(/lineage/);
  });
});
