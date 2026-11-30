import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { analyzeQ4AdaptiveTopology } from "./q4-adaptive-topology";
import { createQ4HangingNodeConstraintPlan } from "./q4-hanging-node";
import { createQ4RedRefinementPlan } from "./q4-red-refinement";
import { materializeQ4RedRefinement } from "./q4-red-refinement-transfer";
import { computeQ4ElementMatrices } from "./q4-element";
import { solveQ4_2D } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
    { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
    { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
  ],
  materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
  elements: [
    { id: "Q1", nodes: ["A", "B", "C", "D"], material: "m" },
    { id: "Q2", nodes: ["B", "E", "F", "C"], material: "m" }
  ],
  loads: [{ node: "E", fx: 100, fy: 0 }, { node: "F", fx: 100, fy: 0 }],
  supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }]
};

describe("Q4 hanging-node MPC enforcement", () => {
  it("enforces exact midpoint displacement interpolation in a locally refined solve", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const constraints = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]);
    const plan = createQ4RedRefinementPlan(model, ["Q1"]);
    const refined = materializeQ4RedRefinement(model, plan);
    expect(refined.requiresHangingNodeMpc).toBe(true);
    const result = solveQ4_2D(refined.model, "plane-stress", constraints.constraints);
    const slave = constraints.constraints[0].slaveNodeId;
    const [a, b] = constraints.constraints[0].masterNodeIds;
    expect(result.displacement[slave].ux).toBeCloseTo((result.displacement[a].ux + result.displacement[b].ux) / 2, 12);
    expect(result.displacement[slave].uy).toBeCloseTo((result.displacement[a].uy + result.displacement[b].uy) / 2, 12);
    expect(result.freeDofResidual).toBeLessThan(1e-8);
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
    const sparse = solveQ4_2DSparse(refined.model, "plane-stress", { tolerance: 1e-10 }, constraints.constraints);
    for (const node of refined.model.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(result.displacement[node.id].ux, 8);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(result.displacement[node.id].uy, 8);
    }
    expect(sparse.freeDofResidual).toBeLessThan(1e-6);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-6);
    expect(Math.abs(sparse.momentBalance.residual)).toBeLessThan(1e-6);
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it("validates quarter-edge MPC geometry with the stored [1-t, t] weights", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const midpointConstraint = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]).constraints[0];
    const refined = materializeQ4RedRefinement(model, createQ4RedRefinementPlan(model, ["Q1"])).model;
    const quarterNode = { id: "quarter-edge-slave", x: 1, y: 0.25 };
    const threeQuarterNode = { id: "three-quarter-edge-slave", x: 1, y: 0.75 };
    const rightQuarterNode = { id: "right-quarter", x: 2, y: 0.25 };
    const rightMidpointNode = { id: "right-midpoint", x: 2, y: 0.5 };
    const rightThreeQuarterNode = { id: "right-three-quarter", x: 2, y: 0.75 };
    const quarterModel: PlaneStressQ4Model = {
      ...refined,
      nodes: [...refined.nodes, quarterNode, threeQuarterNode, rightQuarterNode, rightMidpointNode, rightThreeQuarterNode],
      elements: [
        ...refined.elements.filter(element => element.id !== "Q2"),
        { id: "Q2a", nodes: ["B", "E", rightQuarterNode.id, quarterNode.id], material: "m" },
        { id: "Q2b", nodes: [quarterNode.id, rightQuarterNode.id, rightMidpointNode.id, midpointConstraint.slaveNodeId], material: "m" },
        { id: "Q2c", nodes: [midpointConstraint.slaveNodeId, rightMidpointNode.id, rightThreeQuarterNode.id, threeQuarterNode.id], material: "m" },
        { id: "Q2d", nodes: [threeQuarterNode.id, rightThreeQuarterNode.id, "F", "C"], material: "m" }
      ]
    };
    const quarterConstraint = {
      ...midpointConstraint, slaveNodeId: quarterNode.id, x: quarterNode.x, y: quarterNode.y,
      weights: [0.75, 0.25] as [number, number]
    };
    const threeQuarterConstraint = {
      ...midpointConstraint, slaveNodeId: threeQuarterNode.id, x: threeQuarterNode.x, y: threeQuarterNode.y,
      weights: [0.25, 0.75] as [number, number]
    };
    const dense = solveQ4_2D(quarterModel, "plane-stress", [quarterConstraint, threeQuarterConstraint]);
    const sparse = solveQ4_2DSparse(quarterModel, "plane-stress", { tolerance: 1e-10 }, [quarterConstraint, threeQuarterConstraint]);
    const [a, b] = quarterConstraint.masterNodeIds;
    for (const result of [dense, sparse]) {
      expect(result.displacement[quarterNode.id].ux).toBeCloseTo(0.75 * result.displacement[a].ux + 0.25 * result.displacement[b].ux, 12);
      expect(result.displacement[quarterNode.id].uy).toBeCloseTo(0.75 * result.displacement[a].uy + 0.25 * result.displacement[b].uy, 12);
      expect(result.displacement[threeQuarterNode.id].ux).toBeCloseTo(0.25 * result.displacement[a].ux + 0.75 * result.displacement[b].ux, 12);
      expect(result.displacement[threeQuarterNode.id].uy).toBeCloseTo(0.25 * result.displacement[a].uy + 0.75 * result.displacement[b].uy, 12);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it("solves a connected loaded mesh with chained hanging-node MPCs in dense and sparse paths", () => {
    const chainedMesh: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "N", x: 0.5, y: 0 },
        { id: "M", x: 1, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "A1", x: 0, y: 1 }, { id: "N1", x: 0.5, y: 1 },
        { id: "M1", x: 1, y: 1 }, { id: "B1", x: 2, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
      elements: [
        { id: "Q1", nodes: ["A", "N", "N1", "A1"], material: "m" },
        { id: "Q2", nodes: ["N", "M", "M1", "N1"], material: "m" },
        { id: "Q3", nodes: ["M", "B", "B1", "M1"], material: "m" }
      ],
      loads: [{ node: "B", fx: 10, fy: 3 }, { node: "B1", fx: 10, fy: 4 }],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "A1", ux: 0, uy: 0 }]
    };
    const constraints = [
      {
        slaveNodeId: "M", x: 1, y: 0,
        masterNodeIds: ["A", "B"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q3", coarseElementId: "Q1", edgeKey: "A|B"
      },
      {
        slaveNodeId: "N", x: 0.5, y: 0,
        masterNodeIds: ["A", "M"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q1", coarseElementId: "Q2", edgeKey: "A|M"
      }
    ];
    const dense = solveQ4_2D(chainedMesh, "plane-stress", constraints);
    const sparse = solveQ4_2DSparse(chainedMesh, "plane-stress", { tolerance: 1e-10 }, constraints);
    const direct = solveQ4_2DSparse(chainedMesh, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    }, constraints);
    for (const node of chainedMesh.nodes) {
      expect(sparse.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 9);
      expect(sparse.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 9);
      expect(direct.displacement[node.id].ux).toBeCloseTo(dense.displacement[node.id].ux, 9);
      expect(direct.displacement[node.id].uy).toBeCloseTo(dense.displacement[node.id].uy, 9);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 7);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 7);
      expect(direct.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 7);
      expect(direct.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 7);
    }
    expect(dense.displacement.M.ux).toBeCloseTo(0.5 * (dense.displacement.A.ux + dense.displacement.B.ux), 12);
    expect(dense.displacement.N.ux).toBeCloseTo(0.5 * (dense.displacement.A.ux + dense.displacement.M.ux), 12);
    expect(sparse.freeDofResidual).toBeLessThan(1e-8);
    expect(direct.freeDofResidual).toBeLessThan(1e-8);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-8);
    expect(direct.forceBalance.resultant).toBeLessThan(1e-8);
    expect(Math.abs(direct.momentBalance.residual)).toBeLessThan(1e-8);
    expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });

  it("rejects missing nodes, duplicate slaves, self references and incompatible prescribed slave values", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const constraints = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]).constraints;
    const refined = materializeQ4RedRefinement(model, createQ4RedRefinementPlan(model, ["Q1"])).model;
    expect(() => solveQ4_2D(refined, "plane-stress", [{
      ...constraints[0], slaveNodeId: "absent"
    }])).toThrow(/missing slave or master/);
    expect(() => solveQ4_2D(refined, "plane-stress", [constraints[0], constraints[0]])).toThrow(/duplicate slave/);
    const extrapolating = { ...constraints[0], weights: [1.5, -0.5] as [number, number] };
    expect(() => solveQ4_2D(refined, "plane-stress", [extrapolating])).toThrow(/invalid interpolation data/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [extrapolating])).toThrow(/invalid interpolation data/);
    const offEdge = { ...constraints[0], x: constraints[0].x + 10 };
    expect(() => solveQ4_2D(refined, "plane-stress", [offEdge])).toThrow(/does not match.*geometry/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [offEdge])).toThrow(/does not match.*geometry/);
    const misweighted = { ...constraints[0], weights: [0.25, 0.75] as [number, number] };
    expect(() => solveQ4_2D(refined, "plane-stress", [misweighted])).toThrow(/does not match.*geometry/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [misweighted])).toThrow(/does not match.*geometry/);
    const endpointOnly = { ...constraints[0], weights: [1, 0] as [number, number] };
    expect(() => solveQ4_2D(refined, "plane-stress", [endpointOnly])).toThrow(/invalid interpolation data/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [endpointOnly])).toThrow(/invalid interpolation data/);
    const selfReferencing = {
      ...constraints[0], masterNodeIds: [constraints[0].slaveNodeId, constraints[0].masterNodeIds[1]] as [string, string]
    };
    expect(() => solveQ4_2D(refined, "plane-stress", [selfReferencing])).toThrow(/self-reference/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [selfReferencing])).toThrow(/self-reference/);

    const first = constraints[0];
    const chainSlave = "__test_chained_slave__";
    const [masterA, masterB] = first.masterNodeIds;
    const firstSlaveNode = refined.nodes.find(node => node.id === first.slaveNodeId)!;
    const secondMasterNode = refined.nodes.find(node => node.id === masterB)!;
    const chainedModel: PlaneStressQ4Model = {
      ...refined,
      nodes: [...refined.nodes, {
        id: chainSlave,
        x: (firstSlaveNode.x + secondMasterNode.x) / 2,
        y: (firstSlaveNode.y + secondMasterNode.y) / 2
      }]
    };
    const chainedConstraint = {
      ...first,
      slaveNodeId: chainSlave,
      x: (firstSlaveNode.x + secondMasterNode.x) / 2,
      y: (firstSlaveNode.y + secondMasterNode.y) / 2,
      masterNodeIds: [first.slaveNodeId, masterB] as [string, string],
      weights: [0.5, 0.5] as [number, number]
    };
    const chainedResult = solveQ4_2D(chainedModel, "plane-stress", [first, chainedConstraint]);
    expect(chainedResult.displacement[chainSlave].ux)
      .toBeCloseTo(0.5 * (chainedResult.displacement[first.slaveNodeId].ux + chainedResult.displacement[masterB].ux), 12);
    expect(chainedResult.displacement[chainSlave].uy)
      .toBeCloseTo(0.5 * (chainedResult.displacement[first.slaveNodeId].uy + chainedResult.displacement[masterB].uy), 12);
    const cycleAnchorA = refined.nodes.find(node => node.id === masterA)!;
    const cycleAnchorB = refined.nodes.find(node => node.id === masterB)!;
    const cycleNodeA = {
      id: "__cycle_A__",
      x: (2 * cycleAnchorA.x + cycleAnchorB.x) / 3,
      y: (2 * cycleAnchorA.y + cycleAnchorB.y) / 3
    };
    const cycleNodeB = {
      id: "__cycle_B__",
      x: (cycleAnchorA.x + 2 * cycleAnchorB.x) / 3,
      y: (cycleAnchorA.y + 2 * cycleAnchorB.y) / 3
    };
    const cycleModel = { ...refined, nodes: [...refined.nodes, cycleNodeA, cycleNodeB] };
    const cycleConstraintA = {
      ...first, slaveNodeId: cycleNodeA.id, x: cycleNodeA.x, y: cycleNodeA.y,
      masterNodeIds: [masterA, cycleNodeB.id] as [string, string]
    };
    const cycleConstraintB = {
      ...first, slaveNodeId: cycleNodeB.id, x: cycleNodeB.x, y: cycleNodeB.y,
      masterNodeIds: [masterB, cycleNodeA.id] as [string, string]
    };
    expect(() => solveQ4_2D(cycleModel, "plane-stress", [cycleConstraintA, cycleConstraintB]))
      .toThrow(/Cyclic Q4 hanging-node MPC/);
    expect(() => solveQ4_2DSparse(cycleModel, "plane-stress", {}, [cycleConstraintA, cycleConstraintB]))
      .toThrow(/Cyclic sparse Q4 hanging-node MPC/);
    const incompatible: PlaneStressQ4Model = {
      ...refined,
      supports: [...refined.supports, { node: constraints[0].slaveNodeId, ux: 1, uy: null }]
    };
    expect(() => solveQ4_2D(incompatible, "plane-stress", constraints)).toThrow(/requires all independent master DOFs/);
  });

  it("accepts a prescribed slave only when it matches prescribed master interpolation", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const constraints = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]).constraints;
    const refined = materializeQ4RedRefinement(model, createQ4RedRefinementPlan(model, ["Q1"])).model;
    const [a, b] = constraints[0].masterNodeIds;
    const withSupports: PlaneStressQ4Model = {
      ...refined,
      supports: [
        ...refined.supports,
        { node: a, ux: 0, uy: 0 },
        { node: b, ux: 2, uy: 4 },
        { node: constraints[0].slaveNodeId, ux: 1, uy: 2 }
      ]
    };
    const result = solveQ4_2D(withSupports, "plane-stress", constraints);
    expect(result.displacement[constraints[0].slaveNodeId].ux).toBeCloseTo(1, 12);
    expect(result.displacement[constraints[0].slaveNodeId].uy).toBeCloseTo(2, 12);
    const sparse = solveQ4_2DSparse(withSupports, "plane-stress", { tolerance: 1e-10 }, constraints);
    expect(sparse.displacement[constraints[0].slaveNodeId].ux).toBeCloseTo(1, 12);
    expect(sparse.displacement[constraints[0].slaveNodeId].uy).toBeCloseTo(2, 12);
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(sparse.forceBalance.resultant).toBeLessThan(1e-6);
  });
  it("enforces affine MPC offsets through chained constraints in dense, sparse-PCG and sparse-direct Q4", () => {
    const chainedMesh: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "N", x: 0.5, y: 0 },
        { id: "M", x: 1, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "A1", x: 0, y: 1 }, { id: "N1", x: 0.5, y: 1 },
        { id: "M1", x: 1, y: 1 }, { id: "B1", x: 2, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
      elements: [
        { id: "Q1", nodes: ["A", "N", "N1", "A1"], material: "m" },
        { id: "Q2", nodes: ["N", "M", "M1", "N1"], material: "m" },
        { id: "Q3", nodes: ["M", "B", "B1", "M1"], material: "m" }
      ],
      loads: [{ node: "B", fx: 10, fy: 0 }, { node: "B1", fx: 10, fy: 0 }],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "A1", ux: 0, uy: 0 }]
    };
    const constraints = [
      {
        slaveNodeId: "M", x: 1, y: 0,
        masterNodeIds: ["A", "B"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: [0.02, -0.01] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q3", coarseElementId: "Q1", edgeKey: "A|B"
      },
      {
        slaveNodeId: "N", x: 0.5, y: 0,
        masterNodeIds: ["A", "M"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: [0.01, 0.03] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q1", coarseElementId: "Q2", edgeKey: "A|M"
      }
    ];
    const dense = solveQ4_2D(chainedMesh, "plane-stress", constraints);
    const sparse = solveQ4_2DSparse(chainedMesh, "plane-stress", { tolerance: 1e-10 }, constraints);
    const direct = solveQ4_2DSparse(chainedMesh, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    }, constraints);
    const assertClose = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 9);
    for (const result of [dense, sparse, direct]) {
      assertClose(result.displacement.M.ux, 0.5 * (result.displacement.A.ux + result.displacement.B.ux) + 0.02);
      assertClose(result.displacement.M.uy, 0.5 * (result.displacement.A.uy + result.displacement.B.uy) - 0.01);
      assertClose(result.displacement.N.ux, 0.5 * (result.displacement.A.ux + result.displacement.M.ux) + 0.01);
      assertClose(result.displacement.N.uy, 0.5 * (result.displacement.A.uy + result.displacement.M.uy) + 0.03);
      expect(result.freeDofResidual).toBeLessThan(1e-7);
      expect(result.forceBalance.resultant).toBeLessThan(1e-7);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-7);
    }
    for (const node of chainedMesh.nodes) {
      assertClose(sparse.displacement[node.id].ux, dense.displacement[node.id].ux);
      assertClose(sparse.displacement[node.id].uy, dense.displacement[node.id].uy);
      assertClose(direct.displacement[node.id].ux, dense.displacement[node.id].ux);
      assertClose(direct.displacement[node.id].uy, dense.displacement[node.id].uy);
      expect(sparse.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 7);
      expect(sparse.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 7);
      expect(direct.reactions[node.id].rx).toBeCloseTo(dense.reactions[node.id].rx, 7);
      expect(direct.reactions[node.id].ry).toBeCloseTo(dense.reactions[node.id].ry, 7);
    }
    expect(sparse.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
    expect(direct.solver.relativeResidual).toBeLessThanOrEqual(1e-10);
  });


  it("includes affine offsets when validating prescribed slave displacements", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const baseConstraints = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]).constraints;
    const refined = materializeQ4RedRefinement(model, createQ4RedRefinementPlan(model, ["Q1"])).model;
    const [a, b] = baseConstraints[0].masterNodeIds;
    const prescribed: PlaneStressQ4Model = {
      ...refined,
      supports: [
        ...refined.supports,
        { node: a, ux: 0, uy: 0 },
        { node: b, ux: 2, uy: 4 },
        { node: baseConstraints[0].slaveNodeId, ux: 1, uy: 2 }
      ]
    };
    const incompatible = [{ ...baseConstraints[0], offsets: [0.5, 0] as [number, number] }];
    expect(() => solveQ4_2D(prescribed, "plane-stress", incompatible)).toThrow(/conflicts with its MPC interpolation/);
    expect(() => solveQ4_2DSparse(prescribed, "plane-stress", {}, incompatible)).toThrow(/conflicts with its MPC interpolation/);
  });

  it("rejects non-finite affine MPC offsets in both Q4 solver paths", () => {
    const topology = analyzeQ4AdaptiveTopology(model);
    const constraints = createQ4HangingNodeConstraintPlan(model, topology, ["Q1"]).constraints;
    const refined = materializeQ4RedRefinement(model, createQ4RedRefinementPlan(model, ["Q1"])).model;
    const invalid = { ...constraints[0], offsets: [Number.NaN, 0] as [number, number] };
    expect(() => solveQ4_2D(refined, "plane-stress", [invalid])).toThrow(/offsets must be a finite/);
    expect(() => solveQ4_2DSparse(refined, "plane-stress", {}, [invalid])).toThrow(/offsets must be a finite/);
  });


  it("matches an independently assembled affine MPC reduced-system reference", () => {
    const referenceModel: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "N", x: 0.5, y: 0 },
        { id: "M", x: 1, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "A1", x: 0, y: 1 }, { id: "N1", x: 0.5, y: 1 },
        { id: "M1", x: 1, y: 1 }, { id: "B1", x: 2, y: 1 }
      ],
      materials: [{ id: "m", E: 1000, nu: 0.25, thickness: 1 }],
      elements: [
        { id: "Q1", nodes: ["A", "N", "N1", "A1"], material: "m" },
        { id: "Q2", nodes: ["N", "M", "M1", "N1"], material: "m" },
        { id: "Q3", nodes: ["M", "B", "B1", "M1"], material: "m" }
      ],
      loads: [{ node: "B", fx: 10, fy: 0 }, { node: "B1", fx: 10, fy: 0 }],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "A1", ux: 0, uy: 0 }]
    };
    const offset: [number, number] = [0.02, -0.01];
    const constraints = [
      {
        slaveNodeId: "M", x: 1, y: 0,
        masterNodeIds: ["A", "B"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: offset,
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q3", coarseElementId: "Q1", edgeKey: "A|B"
      },
      {
        slaveNodeId: "N", x: 0.5, y: 0,
        masterNodeIds: ["A", "M"] as [string, string],
        weights: [0.5, 0.5] as [number, number],
        offsets: [0.01, 0.03] as [number, number],
        dofs: ["ux", "uy"] as ["ux", "uy"],
        refinedElementId: "Q1", coarseElementId: "Q2", edgeKey: "A|M"
      }
    ];
    const solved = solveQ4_2D(referenceModel, "plane-stress", constraints);
    const sparsePcg = solveQ4_2DSparse(referenceModel, "plane-stress", { tolerance: 1e-11, maxIterations: 5000 }, constraints);
    const sparseDirect = solveQ4_2DSparse(referenceModel, "plane-stress", {
      linearSolver: "sparse-direct", ordering: "rcm"
    }, constraints);

    // Independent reference assembly: form K and F from element contributions,
    // then explicitly construct T and g for u = Tq + g (one affine MPC row
    // per displacement component). This deliberately does not call the
    // production MPC transformation or reduction helpers.
    const nodeIndex = new Map(referenceModel.nodes.map((node, index) => [node.id, index]));
    const dofCount = 2 * referenceModel.nodes.length;
    const globalK = Array.from({ length: dofCount }, () => Array(dofCount).fill(0) as number[]);
    const globalF = Array(dofCount).fill(0) as number[];
    const material = referenceModel.materials[0];
    for (const element of referenceModel.elements) {
      const elementNodes = element.nodes.map(id => referenceModel.nodes[nodeIndex.get(id)!]) as
        [typeof referenceModel.nodes[number], typeof referenceModel.nodes[number], typeof referenceModel.nodes[number], typeof referenceModel.nodes[number]];
      const ke = computeQ4ElementMatrices(elementNodes, material, "plane-stress").stiffness;
      const elementDofs = element.nodes.flatMap(id => {
        const index = nodeIndex.get(id)!;
        return [2 * index, 2 * index + 1];
      });
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        globalK[elementDofs[i]][elementDofs[j]] += ke[i][j];
      }
    }
    for (const load of referenceModel.loads) {
      const index = nodeIndex.get(load.node)!;
      globalF[2 * index] += load.fx;
      globalF[2 * index + 1] += load.fy;
    }

    const slaveM = nodeIndex.get("M")!;
    const slaveN = nodeIndex.get("N")!;
    const masterA = nodeIndex.get("A")!;
    const masterB = nodeIndex.get("B")!;
    const independentDofs = Array.from({ length: dofCount }, (_, dof) => dof)
      .filter(dof => ![2 * slaveM, 2 * slaveM + 1, 2 * slaveN, 2 * slaveN + 1].includes(dof));
    const reducedIndex = new Map(independentDofs.map((dof, index) => [dof, index]));
    const transform = Array.from({ length: dofCount }, () => new Map<number, number>());
    for (const dof of independentDofs) transform[dof].set(reducedIndex.get(dof)!, 1);
    // Explicitly expand M = 0.5 A + 0.5 B + g_M.
    transform[2 * slaveM].set(reducedIndex.get(2 * masterA)!, 0.5);
    transform[2 * slaveM].set(reducedIndex.get(2 * masterB)!, 0.5);
    transform[2 * slaveM + 1].set(reducedIndex.get(2 * masterA + 1)!, 0.5);
    transform[2 * slaveM + 1].set(reducedIndex.get(2 * masterB + 1)!, 0.5);
    // Independently substitute M into N = 0.5 A + 0.5 M + g_N.
    transform[2 * slaveN].set(reducedIndex.get(2 * masterA)!, 0.75);
    transform[2 * slaveN].set(reducedIndex.get(2 * masterB)!, 0.25);
    transform[2 * slaveN + 1].set(reducedIndex.get(2 * masterA + 1)!, 0.75);
    transform[2 * slaveN + 1].set(reducedIndex.get(2 * masterB + 1)!, 0.25);
    const affine = Array(dofCount).fill(0) as number[];
    affine[2 * slaveM] = offset[0];
    affine[2 * slaveM + 1] = offset[1];
    affine[2 * slaveN] = 0.5 * offset[0] + 0.01;
    affine[2 * slaveN + 1] = 0.5 * offset[1] + 0.03;

    const effectiveForce = globalF.map((value, row) =>
      value - globalK[row].reduce((sum, coefficient, column) => sum + coefficient * affine[column], 0)
    );
    const reducedK = Array.from({ length: independentDofs.length }, () =>
      Array(independentDofs.length).fill(0) as number[]);
    const reducedF = Array(independentDofs.length).fill(0) as number[];
    for (let row = 0; row < dofCount; row++) {
      for (const [i, wi] of transform[row]) {
        reducedF[i] += wi * effectiveForce[row];
        for (let column = 0; column < dofCount; column++) {
          for (const [j, wj] of transform[column]) {
            reducedK[i][j] += wi * globalK[row][column] * wj;
          }
        }
      }
    }

    const fixed = new Set([
      reducedIndex.get(2 * nodeIndex.get("A")!)!,
      reducedIndex.get(2 * nodeIndex.get("A")! + 1)!,
      reducedIndex.get(2 * nodeIndex.get("A1")!)!,
      reducedIndex.get(2 * nodeIndex.get("A1")! + 1)!
    ]);
    const free = independentDofs.map((_, index) => index).filter(index => !fixed.has(index));
    const matrix = free.map(row => free.map(column => reducedK[row][column]));
    const rhs = free.map(row => reducedF[row]);

    // Small-system partial-pivot Gaussian elimination, independent of either
    // production solver implementation.
    const augmented = matrix.map((row, index) => [...row, rhs[index]]);
    for (let column = 0; column < free.length; column++) {
      let pivot = column;
      for (let row = column + 1; row < free.length; row++) {
        if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
      }
      if (Math.abs(augmented[pivot][column]) < 1e-12) throw new Error("Independent affine reference system is singular.");
      [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
      const diagonal = augmented[column][column];
      for (let j = column; j <= free.length; j++) augmented[column][j] /= diagonal;
      for (let row = 0; row < free.length; row++) {
        if (row === column) continue;
        const factor = augmented[row][column];
        for (let j = column; j <= free.length; j++) augmented[row][j] -= factor * augmented[column][j];
      }
    }
    const independentSolution = Array(independentDofs.length).fill(0) as number[];
    free.forEach((index, position) => { independentSolution[index] = augmented[position][free.length]; });
    const referenceDisplacement = affine.map((value, dof) => value
      + [...transform[dof]].reduce((sum, [index, coefficient]) => sum + coefficient * independentSolution[index], 0));

    for (const node of referenceModel.nodes) {
      const index = nodeIndex.get(node.id)!;
      expect(solved.displacement[node.id].ux).toBeCloseTo(referenceDisplacement[2 * index], 9);
      expect(solved.displacement[node.id].uy).toBeCloseTo(referenceDisplacement[2 * index + 1], 9);
    }
    const reducedResidual = free.map(row => reducedF[row]
      - reducedK[row].reduce((sum, coefficient, column) => sum + coefficient * independentSolution[column], 0));
    expect(Math.hypot(...reducedResidual)).toBeLessThan(1e-8);
    expect(solved.freeDofResidual).toBeLessThan(1e-8);
    for (const backend of [sparsePcg, sparseDirect]) {
      expect(backend.freeDofResidual).toBeLessThan(1e-8);
      expect(backend.solver.relativeResidual).toBeLessThanOrEqual(1e-8);
      for (const node of referenceModel.nodes) {
        const index = nodeIndex.get(node.id)!;
        expect(backend.displacement[node.id].ux).toBeCloseTo(referenceDisplacement[2 * index], 8);
        expect(backend.displacement[node.id].uy).toBeCloseTo(referenceDisplacement[2 * index + 1], 8);
      }
    }

    // Independently recover generalized support reactions from T^T(Ku-F).
    const fullResidual = globalK.map((row, index) =>
      row.reduce((sum, coefficient, column) => sum + coefficient * referenceDisplacement[column], 0)
      - globalF[index]
    );
    const generalizedResidual = Array(independentDofs.length).fill(0) as number[];
    for (let dof = 0; dof < dofCount; dof++) {
      for (const [index, coefficient] of transform[dof]) {
        generalizedResidual[index] += coefficient * fullResidual[dof];
      }
    }
    const supportDofs = [["A", 0], ["A", 1], ["A1", 0], ["A1", 1]] as const;
    for (const [nodeId, component] of supportDofs) {
      const dof = 2 * nodeIndex.get(nodeId)! + component;
      const reducedDof = reducedIndex.get(dof)!;
      const actual = component === 0 ? solved.reactions[nodeId].rx : solved.reactions[nodeId].ry;
      expect(actual).toBeCloseTo(generalizedResidual[reducedDof], 8);
      const sparsePcgReaction = component === 0 ? sparsePcg.reactions[nodeId].rx : sparsePcg.reactions[nodeId].ry;
      const sparseDirectReaction = component === 0 ? sparseDirect.reactions[nodeId].rx : sparseDirect.reactions[nodeId].ry;
      expect(sparsePcgReaction).toBeCloseTo(generalizedResidual[reducedDof], 7);
      expect(sparseDirectReaction).toBeCloseTo(generalizedResidual[reducedDof], 7);
    }
    const supportReactionX = solved.reactions.A.rx + solved.reactions.A1.rx;
    const supportReactionY = solved.reactions.A.ry + solved.reactions.A1.ry;
    const appliedX = referenceModel.loads.reduce((sum, load) => sum + load.fx, 0);
    const appliedY = referenceModel.loads.reduce((sum, load) => sum + load.fy, 0);
    expect(supportReactionX + appliedX).toBeCloseTo(0, 8);
    expect(supportReactionY + appliedY).toBeCloseTo(0, 8);
    const appliedMoment = referenceModel.loads.reduce((sum, load) => {
      const node = referenceModel.nodes[nodeIndex.get(load.node)!];
      return sum + node.x * load.fy - node.y * load.fx;
    }, 0);
    const supportMoment = (["A", "A1"] as const).reduce((sum, nodeId) => {
      const node = referenceModel.nodes[nodeIndex.get(nodeId)!];
      const reaction = solved.reactions[nodeId];
      return sum + node.x * reaction.ry - node.y * reaction.rx;
    }, 0);
    expect(supportMoment + appliedMoment).toBeCloseTo(0, 8);
  });


});