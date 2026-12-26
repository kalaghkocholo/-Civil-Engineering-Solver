import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import type { WorkspaceQ4SolveResult } from "./solver-client";
import { q4ShapeFunctions } from "./q4-element";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "./q4-eas5";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";
import { extractQ4Path } from "./q4-path-probe";

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
    { id: "C", x: 2, y: 1 }, { id: "D", x: 0, y: 1 }
  ],
  materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
  loads: [], supports: []
};

const point = (xi: number, eta: number, value: number) => ({
  xi, eta, determinantJ: 0.5,
  strain: { ex: value, ey: 2 * value, gammaXY: 3 * value },
  stress: { sx: 10 * value, sy: 20 * value, txy: 30 * value, sz: 0 },
  vonMises: 40 * value
});
const result = {
  displacement: {
    A: { ux: 0, uy: 0 }, B: { ux: 2, uy: 0 },
    C: { ux: 2, uy: 1 }, D: { ux: 0, uy: 1 }
  },
  reactions: {},
  elements: { Q1: { area: 2, integrationPoints: [
    point(-1 / Math.sqrt(3), -1 / Math.sqrt(3), 1),
    point(-1 / Math.sqrt(3), 1 / Math.sqrt(3), 4),
    point(1 / Math.sqrt(3), -1 / Math.sqrt(3), 2),
    point(1 / Math.sqrt(3), 1 / Math.sqrt(3), 3)
  ] } },
  maxDisplacement: Math.sqrt(5), freeDofResidual: 0,
  forceBalance: { x: 0, y: 0, resultant: 0 }
} as unknown as WorkspaceQ4SolveResult;

describe("Q4 straight path extraction", () => {
  it("uses isoparametric interpolation for nodal displacement", () => {
    const probe = extractQ4Path(model, result, {
      start: { x: 0, y: 0.5 }, end: { x: 2, y: 0.5 }, samples: 3
    }, "ux");
    expect(probe.recovery).toBe("nodal-isoparametric");
    expect(probe.samples.map(sample => sample.value)).toEqual([0, 1, 2]);
    expect(probe.samples.every(sample => sample.elementId === "Q1")).toBe(true);
  });

  it("samples a multi-segment path using cumulative distance and preserves nodal interpolation", () => {
    const probe = extractQ4Path(model, result, {
      points: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 1, y: 1 }], samples: 4
    }, "ux");
    expect(probe.samples.map(sample => sample.distance)).toEqual([0, 0.5, 1, 1.5]);
    expect(probe.samples.map(sample => sample.x)).toEqual([0, 0.5, 1, 1]);
    expect(probe.samples.map(sample => sample.y)).toEqual([0.5, 0.5, 0.5, 1]);
    expect(probe.samples.map(sample => sample.value)).toEqual([0, 0.5, 1, 1]);
  });

  it("reconstructs stress from four Gauss points and labels the recovery method", () => {
    const probe = extractQ4Path(model, result, {
      start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.5 }, samples: 2
    }, "sx");
    expect(probe.recovery).toBe("bilinear-gauss-point-reconstruction");
    expect(probe.samples[0].value).toBeCloseTo(25, 12);
  });


  it("derives von Mises from reconstructed stress components rather than interpolating the invariant", () => {
    const tensorPoints = [
      { ...point(-1 / Math.sqrt(3), -1 / Math.sqrt(3), 1), stress: { sx: 10, sy: 2, txy: 1, sz: 0 }, vonMises: 900 },
      { ...point(-1 / Math.sqrt(3), 1 / Math.sqrt(3), 1), stress: { sx: 10, sy: 2, txy: 1, sz: 0 }, vonMises: 900 },
      { ...point(1 / Math.sqrt(3), -1 / Math.sqrt(3), 1), stress: { sx: 10, sy: 2, txy: 1, sz: 0 }, vonMises: 900 },
      { ...point(1 / Math.sqrt(3), 1 / Math.sqrt(3), 1), stress: { sx: 10, sy: 2, txy: 1, sz: 0 }, vonMises: 900 }
    ];
    const tensorResult = {
      ...result,
      elements: { Q1: { area: 2, integrationPoints: tensorPoints } }
    } as WorkspaceQ4SolveResult;
    const probe = extractQ4Path(model, tensorResult, {
      start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.5 }, samples: 2
    }, "vonMises");
    const expected = Math.sqrt(0.5 * ((10 - 2) ** 2 + 2 ** 2 + 10 ** 2) + 3);
    expect(probe.samples[0].value).toBeCloseTo(expected, 12);
    expect(probe.samples[0].value).not.toBeCloseTo(900, 6);
  });

  it("preserves the solver's Gauss-point ordering at a Gauss location", () => {
    const xi = -1 / Math.sqrt(3), eta = 1 / Math.sqrt(3);
    const x = 1 + xi, y = 0.5 + 0.5 * eta;
    const probe = extractQ4Path(model, result, {
      start: { x, y }, end: { x, y }, samples: 2
    }, "sx");
    expect(probe.samples[0].value).toBeCloseTo(40, 10);
  });

  it("samples element-extrapolated and region-averaged nodal tensors without blending regions", () => {
    const contributions = model.elements[0].nodes.map((nodeId, index) => ({
      nodeId, elementId: "Q1", materialId: "steel", regionId: "steel:" + nodeId + ":0",
      elementState: { stress: { sx: 10 + 4 * index, sy: 2, txy: 1, sz: 0, vonMises: 999 },
        strain: { ex: 0.01 * index, ey: 0, gammaXY: 0 } },
      averagedState: { stress: { sx: 30, sy: 4, txy: 2, sz: 0, vonMises: 999 },
        strain: { ex: 0.02, ey: 0, gammaXY: 0 } },
      smoothingDeltaNorm: 0
    }));
    const recovery = { method: "Q4-gauss-point-extrapolation-and-area-weighted-material-region-average",
      contributions, note: "test", maxSmoothingDeltaNorm: 0 } as any;
    const path = { start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.5 }, samples: 2 };
    const extrapolated = extractQ4Path(model, result, path, "sx", { recoveryMethod: "extrapolated", recovery });
    const averaged = extractQ4Path(model, result, path, "sx", { recoveryMethod: "averaged", recovery });
    expect(extrapolated.recovery).toBe("element-nodal-extrapolation");
    expect(extrapolated.samples[0].value).toBeCloseTo(16, 10);
    expect(averaged.recovery).toBe("material-region-nodal-average");
    expect(averaged.samples[0].value).toBeCloseTo(30, 10);
    expect(averaged.samples[0].regionIds).toHaveLength(4);
  });

  it("recomputes path von Mises from recovered nodal tensor components", () => {
    const contributions = model.elements[0].nodes.map(nodeId => ({
      nodeId, elementId: "Q1", materialId: "steel", regionId: "r",
      elementState: { stress: { sx: 10, sy: 2, txy: 1, sz: 0, vonMises: 900 },
        strain: { ex: 0, ey: 0, gammaXY: 0 } },
      averagedState: { stress: { sx: 10, sy: 2, txy: 1, sz: 0, vonMises: 900 },
        strain: { ex: 0, ey: 0, gammaXY: 0 } }, smoothingDeltaNorm: 0
    }));
    const recovery = { method: "Q4-gauss-point-extrapolation-and-area-weighted-material-region-average",
      contributions, note: "test", maxSmoothingDeltaNorm: 0 } as any;
    const probe = extractQ4Path(model, result, {
      start: { x: 1, y: 0.5 }, end: { x: 1, y: 0.5 }, samples: 2
    }, "vonMises", { recoveryMethod: "extrapolated", recovery });
    expect(probe.samples[0].value).toBeCloseTo(Math.sqrt(0.5 * (64 + 4 + 100) + 3), 10);
    expect(probe.samples[0].value).not.toBeCloseTo(900, 6);
  });

  it("evaluates EAS5 path stress directly from the enhanced-strain field", () => {
    const trapezoid: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 2, y: 0 },
        { id: "C", x: 1.7, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
      elements: [{ id: "Q1", nodes: ["A", "B", "C", "D"], material: "steel" }],
      loads: [{ node: "B", fx: 1, fy: 0 }, { node: "C", fx: 1, fy: 0 }],
      supports: [{ node: "A", ux: 0, uy: 0 }, { node: "D", ux: 0, uy: 0 }]
    };
    const solved = solveQ4_2DSparse(trapezoid, "plane-stress", { elementFormulation: "eas5" });
    const eas5Result = solved as unknown as WorkspaceQ4SolveResult;
    const xi = 0.37, eta = -0.41;
    const shape = q4ShapeFunctions(xi, eta);
    const physical = {
      x: shape.reduce((sum, weight, index) => sum + weight * trapezoid.nodes[index].x, 0),
      y: shape.reduce((sum, weight, index) => sum + weight * trapezoid.nodes[index].y, 0)
    };
    const element = trapezoid.elements[0];
    const nodes = element.nodes.map(id => trapezoid.nodes.find(node => node.id === id)!) as [
      (typeof trapezoid.nodes)[number], (typeof trapezoid.nodes)[number],
      (typeof trapezoid.nodes)[number], (typeof trapezoid.nodes)[number]
    ];
    const material = trapezoid.materials[0];
    const dofs = element.nodes.flatMap(id => [
      solved.displacement[id].ux, solved.displacement[id].uy
    ]) as [number, number, number, number, number, number, number, number];
    const expected = evaluateQ4EAS5StateAtNaturalPoint(
      nodes, computeQ4EAS5ElementMatrices(nodes, material, "plane-stress"),
      dofs, material, xi, eta, "plane-stress"
    );
    const probe = extractQ4Path(trapezoid, eas5Result, {
      start: physical, end: physical, samples: 2
    }, "sx", { formulation: "plane-stress" });
    expect(eas5Result.elementFormulation).toBe("eas5");
    expect(probe.recovery).toBe("direct-eas5-enhanced-strain-field");
    expect(probe.samples[0].value).toBeCloseTo(expected.stress.sx, 6);
  });

  it("retains out-of-domain samples as null rather than extrapolating beyond the mesh", () => {
    const probe = extractQ4Path(model, result, {
      start: { x: -1, y: 0.5 }, end: { x: 3, y: 0.5 }, samples: 5
    }, "vonMises");
    expect(probe.outsideCount).toBe(2);
    expect(probe.samples[0].value).toBeNull();
    expect(probe.samples[1].value).not.toBeNull();
    expect(probe.samples[4].value).toBeNull();
  });

  it("uses element-relative tolerances for very small SI geometries", () => {
    const tinyModel: PlaneStressQ4Model = {
      ...model,
      nodes: model.nodes.map(node => ({ ...node, x: node.x * 1e-9, y: node.y * 1e-9 }))
    };
    const probe = extractQ4Path(tinyModel, result, {
      start: { x: 0.5e-9, y: 0.5e-9 }, end: { x: 0.5e-9, y: 0.5e-9 }, samples: 2
    }, "ux");
    expect(probe.insideCount).toBe(2);
    expect(probe.samples[0].value).toBeCloseTo(0.5, 10);
  });

  it("rejects invalid sampling counts and non-finite path coordinates", () => {
    expect(() => extractQ4Path(model, result, {
      start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, samples: 1
    }, "sx")).toThrow(/between 2 and 1001/);
    expect(() => extractQ4Path(model, result, {
      start: { x: Number.NaN, y: 0 }, end: { x: 1, y: 1 }
    }, "sx")).toThrow(/finite/);
  });
  it("keeps displacement and Gauss-reconstructed stress fields aligned on identical path samples", () => {
    const fields = ["ux", "uy", "vonMises"] as const;
    const probes = fields.map(field => extractQ4Path(model, result, {
      start: { x: 0, y: 0.5 }, end: { x: 2, y: 0.5 }, samples: 3
    }, field));
    expect(probes.map(probe => probe.samples.map(sample => sample.distance))).toEqual([
      [0, 1, 2], [0, 1, 2], [0, 1, 2]
    ]);
    expect(probes[0].samples.map(sample => sample.value)).toEqual([0, 1, 2]);
    expect(probes[1].samples.map(sample => sample.value)).toEqual([0.5, 0.5, 0.5]);
    expect(probes[2].samples.every(sample => Number.isFinite(sample.value))).toBe(true);
  });

  it("inverts a strongly skewed convex Q4 mapping before interpolating nodal fields", () => {
    const skewNodes = [
      { id: "A", x: 0, y: 0 },
      { id: "B", x: 3, y: 0.2 },
      { id: "C", x: 2.6, y: 2 },
      { id: "D", x: -0.5, y: 1.2 }
    ];
    const xi = 0.73, eta = -0.61;
    const shape = [
      (1 - xi) * (1 - eta) / 4,
      (1 + xi) * (1 - eta) / 4,
      (1 + xi) * (1 + eta) / 4,
      (1 - xi) * (1 + eta) / 4
    ];
    const physical = {
      x: shape.reduce((sum, weight, index) => sum + weight * skewNodes[index].x, 0),
      y: shape.reduce((sum, weight, index) => sum + weight * skewNodes[index].y, 0)
    };
    const skewModel: PlaneStressQ4Model = {
      ...model,
      nodes: skewNodes
    };
    const skewResult = {
      ...result,
      displacement: Object.fromEntries(skewNodes.map((node, index) => {
        const natural = [{ xi: -1, eta: -1 }, { xi: 1, eta: -1 }, { xi: 1, eta: 1 }, { xi: -1, eta: 1 }][index];
        return [node.id, { ux: natural.xi + 2 * natural.eta, uy: 0.5 * natural.xi - natural.eta }];
      }))
    } as WorkspaceQ4SolveResult;
    const ux = extractQ4Path(skewModel, skewResult, {
      start: physical, end: physical, samples: 2
    }, "ux");
    const uy = extractQ4Path(skewModel, skewResult, {
      start: physical, end: physical, samples: 2
    }, "uy");
    expect(ux.insideCount).toBe(2);
    expect(uy.insideCount).toBe(2);
    expect(ux.samples[0].value).toBeCloseTo(xi + 2 * eta, 9);
    expect(uy.samples[0].value).toBeCloseTo(0.5 * xi - eta, 9);
  });

});
