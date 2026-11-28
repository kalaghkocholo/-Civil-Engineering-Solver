import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { createQ4RedRefinementPlan } from "./q4-red-refinement";
import { createQ4EdgeMidpointNodeId } from "./q4-edge-node-id";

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
  loads: [], supports: []
};

describe("Q4 red-refinement template planning", () => {
  it("creates four children, four edge midpoints and a center for one parent", () => {
    const plan = createQ4RedRefinementPlan(base, ["Q1"]);
    expect(plan.addedNodes).toHaveLength(5);
    expect(plan.addedElements).toHaveLength(4);
    expect(plan.removedElementIds).toEqual(["Q1"]);
    expect(plan.parentChildren[0].childElementIds).toEqual(["Q1/r0", "Q1/r1", "Q1/r2", "Q1/r3"]);
    expect(plan.addedElements.map(element => element.material)).toEqual(["Steel", "Steel", "Steel", "Steel"]);
    expect(plan.addedNodes.find(node => node.id === createQ4EdgeMidpointNodeId("B", "C"))).toMatchObject({ x: 1, y: 0.5 });
  });

  it("shares the common midpoint exactly once for adjacent selected parents", () => {
    const plan = createQ4RedRefinementPlan(base, ["Q1", "Q2"]);
    expect(plan.addedNodes).toHaveLength(9);
    expect(plan.addedNodes.filter(node => node.id === createQ4EdgeMidpointNodeId("B", "C"))).toHaveLength(1);
    expect(plan.addedElements).toHaveLength(8);
  });

  it("uses the exact same edge midpoint identifier as hanging-node constraints", () => {
    const plan = createQ4RedRefinementPlan(base, ["Q1"]);
    const midpoint = plan.addedNodes.find(node => node.id === createQ4EdgeMidpointNodeId("B", "C"));
    expect(midpoint?.id).toBe("__q4_hanging__B__C");
  });

  it("is deterministic and does not mutate the source model", () => {
    const first = createQ4RedRefinementPlan(base, ["Q2", "Q1"]);
    const second = createQ4RedRefinementPlan(base, ["Q1", "Q2"]);
    expect(first).toEqual(second);
    expect(base.elements).toHaveLength(2);
  });

  it("rejects unknown parents, duplicate selections, invalid geometry and ID collisions", () => {
    expect(() => createQ4RedRefinementPlan(base, ["missing"])).toThrow(/unknown/);
    expect(() => createQ4RedRefinementPlan(base, ["Q1", "Q1"])).toThrow(/unique/);
    const inverted = { ...base, elements: [{ ...base.elements[0], nodes: ["A", "D", "C", "B"] as [string,string,string,string] }] };
    expect(() => createQ4RedRefinementPlan(inverted, ["Q1"])).toThrow(/Jacobian/);
    const collision = { ...base, nodes: [...base.nodes, { id: "__q4_center__Q1", x: 0.5, y: 0.5 }] };
    expect(() => createQ4RedRefinementPlan(collision, ["Q1"])).toThrow(/collides/);
  });
});
