import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressMaterial2D, Q8EdgeTraction2D } from "../domain/model";
import { assembleQ8GlobalSystem, solveQ8_2D, type Q8Model2D } from "./q8-global";
import { evaluateQ8ElementStateAtNaturalPoint } from "./q8-element";

const nodes: Node2D[] = [
  { id: "n1", x: 0, y: 0 }, { id: "n2", x: 2, y: 0 },
  { id: "n3", x: 2, y: 1 }, { id: "n4", x: 0, y: 1 },
  { id: "n5", x: 1, y: 0 }, { id: "n6", x: 2, y: 0.5 },
  { id: "n7", x: 1, y: 1 }, { id: "n8", x: 0, y: 0.5 }
];
const material: PlaneStressMaterial2D = { id: "steel", E: 200e9, nu: 0.3, thickness: 0.1 };
const base: Q8Model2D = {
  nodes, materials: [material],
  elements: [{ id: "e1", nodes: ["n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8"], material: "steel" }],
  loads: [], supports: [
    { node: "n1", ux: 0, uy: 0 },
    { node: "n4", ux: 0, uy: null }
  ]
};

const twoElementPatch: Q8Model2D = {
  nodes: [
    { id: "a", x: 0, y: 0 }, { id: "b", x: 1, y: 0 }, { id: "c", x: 1, y: 1 }, { id: "d", x: 0, y: 1 },
    { id: "e", x: 2, y: 0 }, { id: "f", x: 2, y: 1 },
    { id: "ab", x: 0.5, y: 0 }, { id: "bc", x: 1, y: 0.5 }, { id: "cd", x: 0.5, y: 1 }, { id: "da", x: 0, y: 0.5 },
    { id: "be", x: 1.5, y: 0 }, { id: "ef", x: 2, y: 0.5 }, { id: "fc", x: 1.5, y: 1 }
  ],
  materials: [material],
  elements: [
    { id: "left", nodes: ["a", "b", "c", "d", "ab", "bc", "cd", "da"], material: "steel" },
    { id: "right", nodes: ["b", "e", "f", "c", "be", "ef", "fc", "bc"], material: "steel" }
  ],
  loads: [], supports: []
};

describe("independent Q8 global model and assembly", () => {
  it("blocks Q8 analysis when the geometry Jacobian is certified invalid", () => {
    const folded: Q8Model2D = {
      ...base,
      nodes: nodes.map(node => node.id === "n6" ? { ...node, x: -2 } : node)
    };
    expect(() => solveQ8_2D(folded)).toThrow(/non-positive Jacobian/);
  });

  it("requires an explicit override for a Q8 mapping with a zero-Jacobian boundary", () => {
    // Mapping x=(xi+1)^2/2, y=eta has det(J)=xi+1:
    // positive in the interior, zero on the left reference edge.
    const boundaryDegenerate: Q8Model2D = {
      ...base,
      nodes: [
        { id: "n1", x: 0, y: -1 }, { id: "n2", x: 2, y: -1 },
        { id: "n3", x: 2, y: 1 }, { id: "n4", x: 0, y: 1 },
        { id: "n5", x: 0.5, y: -1 }, { id: "n6", x: 2, y: 0 },
        { id: "n7", x: 0.5, y: 1 }, { id: "n8", x: 0, y: 0 }
      ]
    };
    expect(() => solveQ8_2D(boundaryDegenerate)).toThrow(/could not be certified/);
    const result = solveQ8_2D(boundaryDegenerate, "plane-stress", { allowUncertainJacobian: true });
    expect(result.meshQuality.jacobianStatus).toBe("uncertain");
  });

  it("assembles a symmetric 16x16 element stiffness into sparse global rows", () => {
    const assembled = assembleQ8GlobalSystem(base);
    expect(assembled.dofCount).toBe(16);
    expect(assembled.stiffness).toHaveLength(16);
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      expect(assembled.stiffness[i].get(j) ?? 0).toBeCloseTo(assembled.stiffness[j].get(i) ?? 0, 5);
    }
    expect(assembled.elementData.get("e1")?.area).toBeCloseTo(2, 12);
  });

  it("integrates a constant Q8 edge traction into a consistent three-node load vector", () => {
    const model: Q8Model2D = { ...base, edgeTractions: [{ id: "t1", element: "e1", edge: 2, tx: 1000, ty: 0 }] };
    const assembled = assembleQ8GlobalSystem(model);
    expect(assembled.externalResultant.x).toBeCloseTo(200, 10);
    expect(assembled.externalResultant.y).toBeCloseTo(0, 12);
    const sumX = assembled.force.filter((_, i) => i % 2 === 0).reduce((sum, value) => sum + value, 0);
    expect(sumX).toBeCloseTo(200, 10);
    expect(assembled.force[2 * 6]).toBeCloseTo(1000 * 2 * 0.1 * 2 / 3, 8);
    expect(assembled.force[2 * 2]).toBeCloseTo(1000 * 2 * 0.1 / 6, 8);
  });


  it("sums Q8 nodal, body, traction and pressure magnitudes without vector cancellation", () => {
    const model: Q8Model2D = {
      ...base,
      loads: [{ node: "n3", fx: 3, fy: 4 }],
      bodyForces: [{ id: "b1", element: "e1", bx: 100, by: -50 }],
      edgeTractions: [{ id: "t1", element: "e1", edge: 2, tx: 1000, ty: 0 }],
      edgePressures: [{ id: "p1", element: "e1", edge: 2, pressure: 1000 }]
    };
    const assembled = assembleQ8GlobalSystem(model);
    const expected = 5 + Math.hypot(100, 50) * 2 * 0.1 + 1000 * 2 * 0.1 + 1000 * 2 * 0.1;
    expect(assembled.externalLoadMagnitude).toBeCloseTo(expected, 10);
  });

  it("keeps relative Q8 force balance invariant when all load sources are scaled", () => {
    const scales = [1e-6, 1e-3, 1, 1e3, 1e6];
    const observations = [];
    for (const scale of scales) {
      const model: Q8Model2D = {
        ...base,
        loads: [{ node: "n3", fx: 3 * scale, fy: 4 * scale }],
        bodyForces: [{ id: "b1", element: "e1", bx: 100 * scale, by: -50 * scale }],
        edgeTractions: [{ id: "t1", element: "e1", edge: 2, tx: 1000 * scale, ty: 0 }],
        edgePressures: [{ id: "p1", element: "e1", edge: 2, pressure: 1000 * scale }]
      };
      const result = solveQ8_2D(model);
      expect(result.forceBalanceReference).toBeGreaterThan(0);
      expect(result.relativeForceBalance).not.toBeNull();
      expect(result.relativeForceBalance!).toBeLessThan(1e-10);
      observations.push({
        scale,
        referenceForce: result.forceBalanceReference,
        absoluteResidual: result.forceBalance.resultant,
        relativeForceBalance: result.relativeForceBalance
      });
    }
    const reference = observations[2].relativeForceBalance!;
    for (const row of observations) expect(row.relativeForceBalance).toBeCloseTo(reference, 10);
    console.info("Q8_FORCE_BALANCE_SCALE_STUDY=" + JSON.stringify(observations));
  });

  it("reports zero relative force balance for a load-free Q8 model", () => {
    const model: Q8Model2D = { ...base, loads: [], bodyForces: [], edgeTractions: [], edgePressures: [] };
    const result = solveQ8_2D(model);
    expect(result.forceBalanceReference).toBe(0);
    expect(result.relativeForceBalance).toBe(0);
  });

  it("keeps boundary quadrature independently selectable at three and five Gauss points", () => {
    const model: Q8Model2D = { ...base, edgeTractions: [{ id: "t1", element: "e1", edge: 2, tx: 1000, ty: 0 }] };
    const standard = assembleQ8GlobalSystem(model, "plane-stress", 3, 3);
    const reference = assembleQ8GlobalSystem(model, "plane-stress", 3, 5);
    expect(standard.externalResultant.x).toBeCloseTo(200, 10);
    expect(reference.externalResultant.x).toBeCloseTo(200, 10);
    expect(reference.force).toHaveLength(standard.force.length);
    reference.force.forEach((value, index) => expect(value).toBeCloseTo(standard.force[index], 10));
  });

  it("uses the outward edge normal and compressive sign convention for pressure", () => {
    const model: Q8Model2D = { ...base, edgePressures: [{ id: "p1", element: "e1", edge: 2, pressure: 1000 }] };
    const assembled = assembleQ8GlobalSystem(model);
    expect(assembled.externalResultant.x).toBeCloseTo(0, 10);
    expect(assembled.externalResultant.y).toBeCloseTo(-200, 10);
  });

  it("integrates uniform body-force density with the element's thickness and area", () => {
    const model: Q8Model2D = { ...base, bodyForces: [{ id: "b1", element: "e1", bx: 100, by: -50 }] };
    const assembled = assembleQ8GlobalSystem(model);
    expect(assembled.externalResultant.x).toBeCloseTo(20, 10);
    expect(assembled.externalResultant.y).toBeCloseTo(-10, 10);
    expect(assembled.force.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0)).toBeCloseTo(20, 10);
    expect(assembled.force.filter((_, i) => i % 2 === 1).reduce((a, b) => a + b, 0)).toBeCloseTo(-10, 10);
  });

  it("solves a restrained Q8 model and recovers reactions with global force and moment balance", () => {
    const model: Q8Model2D = { ...base, edgeTractions: [{ id: "t1", element: "e1", edge: 2, tx: 1000, ty: 0 }] };
    const result = solveQ8_2D(model);
    expect(result.solver.method).toBe("sparse-cholesky");
    expect(result.meshQuality.jacobianStatus).toBe("valid");
    expect(result.solver.relativeResidual).toBeLessThan(1e-10);
    expect(result.forceBalance.resultant).toBeLessThan(1e-7);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-7);
    expect(result.dofAccounting).toEqual({ nodalDofs: 16, dirichletConstrainedDofs: 3, solverDofs: 13 });
    expect(result.reactions.n1.rx).toBeDefined();
  });

  it("assembles a two-element Q8 patch with one shared midside node and exactly three rigid modes", () => {
    const assembled = assembleQ8GlobalSystem(twoElementPatch);
    expect(assembled.dofCount).toBe(26);
    const modes = [
      twoElementPatch.nodes.flatMap(() => [1, 0]),
      twoElementPatch.nodes.flatMap(() => [0, 1]),
      twoElementPatch.nodes.flatMap(node => [-node.y, node.x])
    ];
    for (const mode of modes) {
      let maxResidual = 0, scale = 0;
      for (let row = 0; row < assembled.dofCount; row++) {
        let value = 0;
        for (const [column, coefficient] of assembled.stiffness[row]) value += coefficient * mode[column];
        maxResidual = Math.max(maxResidual, Math.abs(value));
        scale = Math.max(scale, ...[...assembled.stiffness[row].values()].map(Math.abs));
      }
      expect(maxResidual / Math.max(1, scale * 26)).toBeLessThan(1e-12);
    }
  });


  it("reproduces an affine displacement patch across a multi-element Q8 mesh", () => {
    const ex = 1.2e-4, ey = -0.7e-4, gamma = 0.9e-4;
    const translationX = 2.5e-3, translationY = -1.7e-3;
    const supports = twoElementPatch.nodes.map(node => ({
      node: node.id,
      ux: translationX + ex * node.x + 0.5 * gamma * node.y,
      uy: translationY + 0.5 * gamma * node.x + ey * node.y
    }));
    const result = solveQ8_2D({ ...twoElementPatch, supports });
    for (const node of twoElementPatch.nodes) {
      expect(result.displacement[node.id].ux).toBeCloseTo(
        translationX + ex * node.x + 0.5 * gamma * node.y, 13
      );
      expect(result.displacement[node.id].uy).toBeCloseTo(
        translationY + 0.5 * gamma * node.x + ey * node.y, 13
      );
    }
    expect(result.solver.dimension).toBe(0);
    expect(result.dofAccounting).toEqual({ nodalDofs: 26, dirichletConstrainedDofs: 26, solverDofs: 0 });
    expect(result.forceBalance.resultant).toBeLessThan(1e-5);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-5);
  });

  it("solves a two-element Q8 constant-strain patch with only minimal rigid-body restraints", () => {
    const ex = 1.2e-4, ey = -0.7e-4, gamma = 0.9e-4;
    const translationX = 2.5e-3, translationY = -1.7e-3;
    const { E, nu } = material;
    const sx = E / (1 - nu * nu) * (ex + nu * ey);
    const sy = E / (1 - nu * nu) * (nu * ex + ey);
    const tau = E / (2 * (1 + nu)) * gamma;
    const ux = (x: number, y: number) => translationX + ex * x + 0.5 * gamma * y;
    const uy = (x: number, y: number) => translationY + 0.5 * gamma * x + ey * y;

    const edgeTractions: Q8EdgeTraction2D[] = [
      { id: "left-edge", element: "left", edge: 3, tx: -sx, ty: -tau },
      { id: "bottom-left", element: "left", edge: 0, tx: -tau, ty: -sy },
      { id: "bottom-right", element: "right", edge: 0, tx: -tau, ty: -sy },
      { id: "top-left", element: "left", edge: 2, tx: tau, ty: sy },
      { id: "top-right", element: "right", edge: 2, tx: tau, ty: sy },
      { id: "right-edge", element: "right", edge: 1, tx: sx, ty: tau }
    ];
    const result = solveQ8_2D({
      ...twoElementPatch,
      edgeTractions,
      supports: [
        { node: "a", ux: ux(0, 0), uy: uy(0, 0) },
        { node: "b", ux: null, uy: uy(1, 0) }
      ]
    });

    for (const node of twoElementPatch.nodes) {
      expect(result.displacement[node.id].ux).toBeCloseTo(ux(node.x, node.y), 10);
      expect(result.displacement[node.id].uy).toBeCloseTo(uy(node.x, node.y), 10);
    }
    const expectedSx = sx, expectedSy = sy, expectedTxy = tau;
    const nodeById = new Map(twoElementPatch.nodes.map(node => [node.id, node]));
    for (const element of twoElementPatch.elements) {
      const elementNodes = element.nodes.map(id => nodeById.get(id)!) as [
        Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D
      ];
      const elementDisplacement = element.nodes.flatMap(id => [
        result.displacement[id].ux, result.displacement[id].uy
      ]) as [
        number, number, number, number, number, number, number, number,
        number, number, number, number, number, number, number, number
      ];
      for (const xi of [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)]) {
        for (const eta of [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)]) {
          const state = evaluateQ8ElementStateAtNaturalPoint(
            elementNodes, material, elementDisplacement, xi, eta, "plane-stress"
          );
          expect(state.strain.ex).toBeCloseTo(ex, 10);
          expect(state.strain.ey).toBeCloseTo(ey, 10);
          expect(state.strain.gammaXY).toBeCloseTo(gamma, 10);
          expect(state.stress.sx).toBeCloseTo(expectedSx, 1);
          expect(state.stress.sy).toBeCloseTo(expectedSy, 1);
          expect(state.stress.txy).toBeCloseTo(expectedTxy, 1);
        }
      }
    }
    expect(result.solver.dimension).toBe(23);
    expect(result.solver.relativeResidual).toBeLessThan(1e-10);
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(result.forceBalance.resultant).toBeLessThan(1e-6);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-6);
  });

  it("solves a restrained two-element Q8 patch without hidden mechanisms", () => {
    const model: Q8Model2D = {
      ...twoElementPatch,
      loads: [{ node: "e", fx: 1000, fy: -250 }],
      supports: [
        { node: "a", ux: 0, uy: 0 },
        { node: "b", ux: null, uy: 0 }
      ]
    };
    const result = solveQ8_2D(model);
    expect(result.solver.dimension).toBe(23);
    expect(result.solver.relativeResidual).toBeLessThan(1e-10);
    expect(result.freeDofResidual).toBeLessThan(1e-5);
    expect(result.forceBalance.resultant).toBeLessThan(1e-7);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-6);
    expect(Object.keys(result.displacement)).toHaveLength(13);
  });

  it("rejects adjacent Q8 elements whose common edge has duplicate midside nodes", () => {
    const bad: Q8Model2D = {
      ...twoElementPatch,
      nodes: [...twoElementPatch.nodes, { id: "bc-copy", x: 1, y: 0.5 }],
      elements: [
        twoElementPatch.elements[0],
        { ...twoElementPatch.elements[1], nodes: ["b", "e", "f", "c", "be", "ef", "fc", "bc-copy"] }
      ]
    };
    expect(() => assembleQ8GlobalSystem(bad)).toThrow(/same midside node/);
  });

  it("rejects a load applied to an interior edge", () => {
    const secondNodes: Node2D[] = [
      { id: "n9", x: 4, y: 0 }, { id: "n10", x: 4, y: 1 },
      { id: "n11", x: 3, y: 0 }, { id: "n12", x: 4, y: 0.5 },
      { id: "n13", x: 3, y: 1 }
    ];
    const model: Q8Model2D = {
      ...base, nodes: [...nodes, ...secondNodes],
      elements: [
        base.elements[0],
        { id: "e2", nodes: ["n2", "n9", "n10", "n3", "n11", "n12", "n13", "n6"], material: "steel" }
      ],
      supports: [...base.supports, { node: "n9", ux: null, uy: null }],
      edgeTractions: [{ id: "bad", element: "e1", edge: 1, tx: 1, ty: 0 }]
    };
    expect(() => assembleQ8GlobalSystem(model)).toThrow(/exterior boundary edge/);
  });

  it("rejects insufficient restraints before factorization", () => {
    const model: Q8Model2D = { ...base, supports: [{ node: "n1", ux: 0, uy: null }] };
    expect(() => solveQ8_2D(model)).toThrow(/rigid-body modes/);
  });

  it("handles a fully prescribed Q8 system without invoking a zero-size factorization", () => {
    const model: Q8Model2D = {
      ...base,
      supports: nodes.map(node => ({ node: node.id, ux: 0, uy: 0 }))
    };
    const result = solveQ8_2D(model);
    expect(result.solver.dimension).toBe(0);
    expect(result.solver.relativeResidual).toBe(0);
    expect(result.dofAccounting.solverDofs).toBe(0);
  });

  it("assembles nodal loads and reconstructs nonzero prescribed rigid translation", () => {
    const model: Q8Model2D = {
      ...base,
      loads: [{ node: "n3", fx: 12, fy: -7 }],
      supports: nodes.map(node => ({ node: node.id, ux: 0.001, uy: -0.002 }))
    };
    const assembled = assembleQ8GlobalSystem(model);
    expect(assembled.force[4]).toBe(12);
    expect(assembled.force[5]).toBe(-7);
    const result = solveQ8_2D(model);
    expect(result.displacement.n3.ux).toBeCloseTo(0.001, 14);
    expect(result.displacement.n3.uy).toBeCloseTo(-0.002, 14);
    expect(result.forceBalance.resultant).toBeLessThan(1e-6);
  });
});
