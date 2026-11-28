import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { analyzeQ4AdaptiveTopology } from "./q4-adaptive-topology";
import { createQ4HangingNodeConstraintPlan } from "./q4-hanging-node";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
  ],
  materials: [{ id: "M", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [
    { id: "Q1", nodes: ["A", "B", "C", "D"], material: "M" },
    { id: "Q2", nodes: ["B", "E", "F", "C"], material: "M" }
  ],
  loads: [],
  supports: []
};

const previouslyRefined: PlaneStressQ4Model = {
  ...model,
  nodes: [
    ...model.nodes,
    { id: "H", x: 1, y: 0.5 },
    { id: "G", x: 2, y: 0.5 }
  ],
  elements: [
    { id: "Q1", nodes: ["A", "B", "C", "D"], material: "M" },
    { id: "Q2a", nodes: ["B", "E", "G", "H"], material: "M" },
    { id: "Q2b", nodes: ["H", "G", "F", "C"], material: "M" }
  ]
};

describe("Q4 hanging-node constraint planning", () => {
  it("creates one midpoint MPC when only one side of an interior edge is refined", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const plan = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]);
    expect(plan.constraints).toHaveLength(1);
    expect(plan.constraints[0]).toMatchObject({
      x: 1, y: 0.5, masterNodeIds: ["B", "C"], weights: [0.5, 0.5],
      dofs: ["ux", "uy"], refinedElementId: "Q1", coarseElementId: "Q2"
    });
    expect(plan.constraints[0].slaveNodeId).toContain("__q4_hanging__");
    expect(plan.note).toMatch(/adaptive cycles/);
  });

  it("creates no hanging constraint when both neighboring elements are refined", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const plan = createQ4HangingNodeConstraintPlan(model, topology, ["Q1", "Q2"]);
    expect(plan.constraints).toHaveLength(0);
  });

  it("creates no hanging constraint on a boundary edge", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const plan = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]);
    expect(plan.constraints.every(item => item.edgeKey !== topology.boundaryEdges[0].key)).toBe(true);
  });

  it("re-emits an existing hanging-node MPC on later adaptive cycles", () => {
    const topology = analyzeQ4AdaptiveTopology(previouslyRefined);
    const plan = createQ4HangingNodeConstraintPlan(previouslyRefined, topology, ["Q2a"]);
    const retained = plan.constraints.find(item => item.slaveNodeId === "H");
    expect(retained).toMatchObject({
      slaveNodeId: "H",
      masterNodeIds: ["B", "C"],
      weights: [0.5, 0.5],
      coarseElementId: "Q1"
    });
    // Refining Q2a also creates a new interface against Q2b.
    expect(plan.constraints).toHaveLength(2);
  });

  it("drops an old hanging-node MPC when the coarse-side element is also refined", () => {
    const topology = analyzeQ4AdaptiveTopology(previouslyRefined);
    const plan = createQ4HangingNodeConstraintPlan(previouslyRefined, topology, ["Q1"]);
    expect(plan.constraints).toHaveLength(0);
  });

  it("rejects unknown and duplicate selected elements", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    expect(() => createQ4HangingNodeConstraintPlan(model, topology, ["missing"])).toThrow(/unknown/);
    expect(() => createQ4HangingNodeConstraintPlan(model, topology, ["Q1", "Q1"])).toThrow(/unique/);
  });

  it("rejects generated slave identifiers that collide with existing nodes", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const collisionId = "__q4_hanging__B__C";
    const collided = { ...model, nodes: [...model.nodes, { id: collisionId, x: 1, y: 0.5 }] };
    expect(() => createQ4HangingNodeConstraintPlan(collided, topology, ["Q1"])).toThrow(/collides/);
  });
});
