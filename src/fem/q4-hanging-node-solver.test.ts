import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { analyzeQ4AdaptiveTopology } from "./q4-adaptive-topology";
import { createQ4HangingNodeConstraintPlan } from "./q4-hanging-node";
import { createQ4RedRefinementPlan } from "./q4-red-refinement";
import { materializeQ4RedRefinement } from "./q4-red-refinement-transfer";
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
      loads: [{ node: "B", fx: 10, fy: 0 }, { node: "B1", fx: 10, fy: 0 }],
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

});
