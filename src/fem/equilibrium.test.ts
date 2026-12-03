import { describe, expect, it } from "vitest";
import { computePlanarMomentBalance, computePlanarContinuumForceBalanceMetrics } from "./equilibrium";
import type { PlaneStressCSTModel } from "../domain/model";

describe("planar global moment equilibrium", () => {
  it("balances external and nodal residual moments about the global origin", () => {
    const nodes = [
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 2, y: 0 },
      { id: "C", x: 0, y: 3 }
    ];
    const external = [0, 0, 0, 5, 0, 0];
    const residual = [0, 0, 0, -5, 0, 0];
    const result = computePlanarMomentBalance(nodes, external, residual);
    expect(result.appliedMoment).toBe(10);
    expect(result.nodalResidualMoment).toBe(-10);
    expect(result.residual).toBe(0);
  });

  it("rejects incomplete or non-finite nodal force vectors", () => {
    const nodes = [{ id: "A", x: 0, y: 0 }];
    expect(() => computePlanarMomentBalance(nodes, [], [0, 0])).toThrow(/two force components/);
    expect(() => computePlanarMomentBalance(nodes, [0, Number.NaN], [0, 0])).toThrow(/non-finite/);
  });
});

import type { PlaneStressQ4Model, Truss2DModel } from "../domain/model";
import { computeQ4ForceBalanceMetrics, computeTrussForceBalanceMetrics } from "./equilibrium";

function createLoadReferenceModel(scale = 1): PlaneStressQ4Model {
  return {
    nodes: [
      { id: "n1", x: 0, y: 0 }, { id: "n2", x: 1, y: 0 },
      { id: "n3", x: 1, y: 1 }, { id: "n4", x: 0, y: 1 }
    ],
    materials: [{ id: "steel", E: 2e11, nu: 0.3, thickness: 2 }],
    elements: [{ id: "e1", nodes: ["n1", "n2", "n3", "n4"], material: "steel" }],
    loads: [{ node: "n1", fx: 3 * scale, fy: 4 * scale }],
    supports: [],
    bodyForces: [{ id: "b1", element: "e1", bx: 2 * scale, by: 0 }],
    edgeTractions: [{ id: "t1", element: "e1", edge: 0, tx: 0, ty: 3 * scale }]
  };
}

describe("Q4 scale-aware global force-balance metrics", () => {
  it("uses the sum of load-source magnitudes as a non-cancelling reference", () => {
    const metrics = computeQ4ForceBalanceMetrics(createLoadReferenceModel(), { resultant: 1 });
    // Nodal 5 + body (2 * area 1 * thickness 2) 4 + edge (3 * length 1 * thickness 2) 6.
    expect(metrics.referenceForce).toBeCloseTo(15, 12);
    expect(metrics.absoluteResidual).toBe(1);
    expect(metrics.relativeResidual).toBeCloseTo(1 / 15, 12);
    expect(metrics.status).toBe("defined");
  });

  it("keeps the relative balance invariant under load-unit scaling", () => {
    const baseline = computeQ4ForceBalanceMetrics(createLoadReferenceModel(1), { resultant: 1e-8 });
    for (const scale of [1e-6, 1e-3, 1e3, 1e6]) {
      const scaled = computeQ4ForceBalanceMetrics(createLoadReferenceModel(scale), {
        resultant: 1e-8 * scale
      });
      expect(scaled.relativeResidual).toBeCloseTo(baseline.relativeResidual!, 12);
      expect(scaled.referenceForce).toBeCloseTo(baseline.referenceForce * scale, 10);
    }
  });

  it("reports an undefined relative metric when no external force scale exists", () => {
    const model = createLoadReferenceModel();
    model.loads = [];
    model.bodyForces = [];
    model.edgeTractions = [];
    const metrics = computeQ4ForceBalanceMetrics(model, { resultant: 0 });
    expect(metrics.referenceForce).toBe(0);
    expect(metrics.relativeResidual).toBeNull();
    expect(metrics.status).toBe("zero-reference-force");
  });

  it("rejects a non-finite or negative absolute residual", () => {
    const model = createLoadReferenceModel();
    expect(() => computeQ4ForceBalanceMetrics(model, { resultant: Number.NaN })).toThrow(/finite and non-negative/);
    expect(() => computeQ4ForceBalanceMetrics(model, { resultant: -1 })).toThrow(/finite and non-negative/);
  });
});

describe("CST scale-aware global force-balance metrics", () => {
  it("integrates triangular body-force and edge-traction reference loads", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "a", x: 0, y: 0 },
        { id: "b", x: 1, y: 0 },
        { id: "c", x: 0, y: 1 }
      ],
      materials: [{ id: "m", E: 1e9, nu: 0.3, thickness: 2 }],
      elements: [{ id: "t", nodes: ["a", "b", "c"], material: "m" }],
      loads: [{ node: "a", fx: 3, fy: 4 }],
      supports: [],
      bodyForces: [{ id: "body", element: "t", bx: 2, by: 0 }],
      edgeTractions: [{ id: "edge", element: "t", edge: 0, tx: 0, ty: 3 }]
    };
    const metrics = computePlanarContinuumForceBalanceMetrics(model, { resultant: 2 });
    // Nodal 5 + body (2 * triangle area 0.5 * thickness 2) 2
    // + edge (3 * edge length 1 * thickness 2) 6 = 13.
    expect(metrics.referenceForce).toBeCloseTo(13, 12);
    expect(metrics.absoluteResidual).toBe(2);
    expect(metrics.relativeResidual).toBeCloseTo(2 / 13, 12);
    expect(metrics.status).toBe("defined");
  });

  it("is invariant under scaling all CST load sources and the residual", () => {
    const model: PlaneStressCSTModel = {
      nodes: [
        { id: "a", x: 0, y: 0 }, { id: "b", x: 1, y: 0 }, { id: "c", x: 0, y: 1 }
      ],
      materials: [{ id: "m", E: 1e9, nu: 0.3, thickness: 1 }],
      elements: [{ id: "t", nodes: ["a", "b", "c"], material: "m" }],
      loads: [{ node: "a", fx: 3, fy: 4 }],
      supports: [],
      bodyForces: [{ id: "body", element: "t", bx: 2, by: 0 }]
    };
    const baseline = computePlanarContinuumForceBalanceMetrics(model, { resultant: 1e-8 });
    for (const scale of [1e-6, 1e-3, 1e3, 1e6]) {
      const scaled: PlaneStressCSTModel = {
        ...model,
        loads: model.loads.map(load => ({ ...load, fx: load.fx * scale, fy: load.fy * scale })),
        bodyForces: model.bodyForces!.map(body => ({ ...body, bx: body.bx * scale, by: body.by * scale }))
      };
      const metrics = computePlanarContinuumForceBalanceMetrics(scaled, { resultant: 1e-8 * scale });
      expect(metrics.relativeResidual).toBeCloseTo(baseline.relativeResidual!, 12);
    }
  });
});

describe("truss scale-aware global force-balance metrics", () => {
  it("uses only applied nodal load magnitudes and scales homogeneously", () => {
    const model: Truss2DModel = {
      nodes: [{ id: "a", x: 0, y: 0 }, { id: "b", x: 1, y: 0 }],
      members: [{ id: "ab", a: "a", b: "b", E: 2e11, A: 0.01 }],
      loads: [{ node: "b", fx: 3, fy: 4 }, { node: "a", fx: -3, fy: 0 }],
      supports: []
    };
    const baseline = computeTrussForceBalanceMetrics(model, { resultant: 1e-8 });
    expect(baseline.referenceForce).toBe(8);
    expect(baseline.relativeResidual).toBeCloseTo(1.25e-9, 15);
    for (const scale of [1e-6, 1e-3, 1e3, 1e6]) {
      const scaled = computeTrussForceBalanceMetrics({
        ...model,
        loads: model.loads.map(load => ({ ...load, fx: load.fx * scale, fy: load.fy * scale }))
      }, { resultant: 1e-8 * scale });
      expect(scaled.relativeResidual).toBeCloseTo(baseline.relativeResidual!, 12);
    }
  });

  it("represents the relative metric as undefined for zero applied force", () => {
    const model: Truss2DModel = {
      nodes: [{ id: "a", x: 0, y: 0 }],
      members: [],
      loads: [],
      supports: [{ node: "a", ux: true, uy: true }]
    };
    const metrics = computeTrussForceBalanceMetrics(model, { resultant: 0 });
    expect(metrics.referenceForce).toBe(0);
    expect(metrics.relativeResidual).toBeNull();
    expect(metrics.status).toBe("zero-reference-force");
  });
});
