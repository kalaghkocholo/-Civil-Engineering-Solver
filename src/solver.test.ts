import { describe, expect, it } from "vitest";
import { MAX_DENSE_DOF, solveTruss2D } from "./solver";
import type { Model } from "./domain/model";

const axialBar: Model = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 }],
  members: [{ id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 }],
  loads: [{ node: "B", fx: 10000, fy: 0 }],
  supports: [
    { node: "A", ux: true, uy: true },
    { node: "B", ux: false, uy: true }
  ]
};

describe("2D truss solver — analytical verification", () => {
  it("matches axial bar displacement, stress, force and support reaction", () => {
    const result = solveTruss2D(axialBar);
    expect(result.u.B.ux).toBeCloseTo(1e-5, 12);
    expect(result.u.B.uy).toBeCloseTo(0, 12);
    expect(result.stress.AB).toBeCloseTo(1e6, 5);
    expect(result.axialForce.AB).toBeCloseTo(10000, 6);
    expect(result.reactions.A.rx).toBeCloseTo(-10000, 6);
    expect(result.freeDofResidual).toBeLessThan(1e-8);
    expect(result.forceBalance.resultant).toBeLessThan(1e-8);
  });

  it("handles an inclined member and vertical load", () => {
    const model: Model = {
      nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 0, y: 3 }],
      members: [{ id: "vertical", a: "A", b: "B", E: 30e9, A: 0.02 }],
      loads: [{ node: "B", fx: 0, fy: -6000 }],
      supports: [
        { node: "A", ux: true, uy: true },
        { node: "B", ux: true, uy: false }
      ]
    };
    const result = solveTruss2D(model);
    expect(result.u.B.uy).toBeCloseTo(-3e-5, 12);
    expect(result.stress.vertical).toBeCloseTo(-300000, 5);
    expect(result.reactions.A.ry).toBeCloseTo(6000, 6);
  });


  it("solves a stable multi-member triangular truss and satisfies global equilibrium", () => {
    const model: Model = {
      nodes: [
        { id: "A", x: 0, y: 0 },
        { id: "B", x: 2, y: 0 },
        { id: "C", x: 1, y: 1 }
      ],
      members: [
        { id: "AB", a: "A", b: "B", E: 200e9, A: 0.01 },
        { id: "AC", a: "A", b: "C", E: 200e9, A: 0.01 },
        { id: "BC", a: "B", b: "C", E: 200e9, A: 0.01 }
      ],
      loads: [{ node: "C", fx: 1000, fy: -500 }],
      supports: [
        { node: "A", ux: true, uy: true },
        { node: "B", ux: false, uy: true }
      ]
    };
    const result = solveTruss2D(model);
    expect(Object.keys(result.axialForce)).toHaveLength(3);
    expect(result.freeDofResidual).toBeLessThan(1e-7);
    expect(result.forceBalance.resultant).toBeLessThan(1e-7);
    expect(result.reactions.A.rx + result.reactions.B.rx + 1000).toBeCloseTo(0, 7);
    expect(result.reactions.A.ry + result.reactions.B.ry - 500).toBeCloseTo(0, 7);
  });

  it("detects an unstable mechanism", () => {
    expect(() => solveTruss2D({
      ...axialBar,
      supports: [{ node: "A", ux: true, uy: false }]
    })).toThrow(/Singular|ill-conditioned/);
  });
});

describe("2D truss model validation", () => {
  it("rejects duplicate node IDs", () => {
    expect(() => solveTruss2D({
      ...axialBar,
      nodes: [...axialBar.nodes, { id: "A", x: 1, y: 1 }]
    })).toThrow(/unique/);
  });

  it("rejects missing member references", () => {
    expect(() => solveTruss2D({
      ...axialBar,
      members: [{ ...axialBar.members[0], b: "missing" }]
    })).toThrow(/missing node/);
  });

  it("rejects zero-length members", () => {
    expect(() => solveTruss2D({
      ...axialBar,
      members: [{ ...axialBar.members[0], b: "A" }]
    })).toThrow(/zero or invalid length/);
  });

  it("rejects models above the dense solver DOF limit before matrix allocation", () => {
    const nodes = Array.from({ length: MAX_DENSE_DOF / 2 + 1 }, (_, index) => ({
      id: `N${index}`, x: index, y: 0
    }));
    expect(() => solveTruss2D({ nodes, members: [], loads: [], supports: [] }))
      .toThrow(/Dense truss solver limit exceeded/);
  });

  it("rejects non-finite loads", () => {
    expect(() => solveTruss2D({
      ...axialBar,
      loads: [{ node: "B", fx: Number.NaN, fy: 0 }]
    })).toThrow(/finite/);
  });
});


describe("2D truss declared-scope rejection", () => {
  it("rejects member-distributed, thermal, self-weight and multiple-case input with stable codes", () => {
    const cases = [
      [{ ...axialBar, distributedLoads: [{ member: "AB", q: 1 }] }, "TRUSS_MEMBER_DISTRIBUTED_LOAD_UNSUPPORTED"],
      [{ ...axialBar, thermalLoads: [{ member: "AB", deltaT: 20 }] }, "TRUSS_THERMAL_LOAD_UNSUPPORTED"],
      [{ ...axialBar, selfWeight: true }, "TRUSS_SELF_WEIGHT_UNSUPPORTED"],
      [{ ...axialBar, loadCases: [{ id: "LC2" }] }, "TRUSS_MULTIPLE_LOAD_CASES_UNSUPPORTED"],
    ] as const;
    for (const [model, code] of cases) {
      try { solveTruss2D(model as Model); throw new Error("expected unsupported input rejection"); }
      catch (error) { expect((error as { code?: string }).code).toBe(code); }
    }
  });

  it("rejects frame behavior, nonlinearity, dynamics and 3D properties", () => {
    const cases = [
      [{ ...axialBar, members: [{ ...axialBar.members[0], I: 1e-6 }] }, "TRUSS_FRAME_BEHAVIOR_UNSUPPORTED"],
      [{ ...axialBar, geometricNonlinearity: true }, "TRUSS_NONLINEAR_ANALYSIS_UNSUPPORTED"],
      [{ ...axialBar, dynamic: true }, "TRUSS_DYNAMIC_ANALYSIS_UNSUPPORTED"],
      [{ ...axialBar, nodes: [{ ...axialBar.nodes[0], z: 0 }, axialBar.nodes[1]] }, "TRUSS_3D_UNSUPPORTED"],
    ] as const;
    for (const [model, code] of cases) {
      try { solveTruss2D(model as Model); throw new Error("expected unsupported input rejection"); }
      catch (error) { expect((error as { code?: string }).code).toBe(code); }
    }
  });

  it("rejects nonzero prescribed displacement and non-Boolean restraint flags", () => {
    try {
      solveTruss2D({ ...axialBar, supports: [{ node: "A", ux: 0.001, uy: true }] } as unknown as Model);
      throw new Error("expected nonzero displacement rejection");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("TRUSS_NONZERO_PRESCRIBED_DISPLACEMENT_UNSUPPORTED");
    }
    try {
      solveTruss2D({ ...axialBar, supports: [{ node: "A", ux: 0, uy: true }] } as unknown as Model);
      throw new Error("expected Boolean restraint rejection");
    } catch (error) {
      expect((error as { code?: string }).code).toBe("TRUSS_INVALID_RESTRAINT_FLAG");
    }
  });
});
