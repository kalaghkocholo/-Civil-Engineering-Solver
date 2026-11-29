import { describe, expect, it } from "vitest";
import type { PlaneStressCSTModel } from "../domain/model";
import type { PlaneStressCSTResult } from "./plane-stress-cst";
import {
  clipScalarPolygon, contourColor, contourRange, extractCSTPath, getElementContourValue, getNodalContourValues
} from "./plane-stress-postprocess";

const model: PlaneStressCSTModel = {
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 }, { id: "C", x: 0, y: 1 }],
  materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.01 }],
  elements: [{ id: "T1", nodes: ["A", "B", "C"], material: "steel" }],
  loads: [], supports: []
};
const result: PlaneStressCSTResult = {
  displacement: {
    A: { ux: 0, uy: 0 }, B: { ux: 0.002, uy: 0 }, C: { ux: 0, uy: -0.003 }
  },
  reactions: { A: { rx: 0, ry: 0 }, B: { rx: 0, ry: 0 }, C: { rx: 0, ry: 0 } },
  elements: {
    T1: {
      area: 0.5,
      strain: { ex: 1e-4, ey: -2e-4, gammaXY: 3e-4 },
      stress: { sx: 3e6, sy: -1e6, txy: 2e6 },
      vonMises: Math.sqrt(3e6 ** 2 - 3e6 * -1e6 + (-1e6) ** 2 + 3 * (2e6) ** 2)
    }
  },
  maxDisplacement: 0.003, freeDofResidual: 0,
  forceBalance: { x: 0, y: 0, resultant: 0 },
  momentBalance: { appliedMoment: 0, nodalResidualMoment: 0, residual: 0 }
};

describe("CST post-processing fields", () => {
  it("recovers nodal displacement components and magnitude without averaging element stress", () => {
    expect(getNodalContourValues(model, result, "ux")).toEqual({ A: 0, B: 0.002, C: 0 });
    expect(getNodalContourValues(model, result, "uy")).toEqual({ A: 0, B: 0, C: -0.003 });
    expect(getNodalContourValues(model, result, "displacement").B).toBeCloseTo(0.002, 14);
    expect(getNodalContourValues(model, result, "displacement").C).toBeCloseTo(0.003, 14);
  });

  it("calculates ordered in-plane principal stresses from the element stress tensor", () => {
    const major = getElementContourValue(result, "T1", "principal1");
    const minor = getElementContourValue(result, "T1", "principal2");
    expect(major).toBeGreaterThan(minor);
    expect(major).toBeCloseTo(1e6 + Math.sqrt(8) * 1e6, 6);
    expect(minor).toBeCloseTo(1e6 - Math.sqrt(8) * 1e6, 6);
    expect(getElementContourValue(result, "T1", "ex")).toBe(1e-4);
  });

  it("clips a linear triangle field to an iso-band with interpolated edge intersections", () => {
    const triangle = [
      { x: 0, y: 0, value: 0 },
      { x: 2, y: 0, value: 2 },
      { x: 0, y: 2, value: 2 }
    ];
    const band = clipScalarPolygon(clipScalarPolygon(triangle, 0.5, true), 1.5, false);
    expect(band).toHaveLength(4);
    expect(band.every(vertex => vertex.value >= 0.5 && vertex.value <= 1.5)).toBe(true);
    expect(band.some(vertex => vertex.x > 0)).toBe(true);
    expect(() => clipScalarPolygon(triangle, Number.NaN, true)).toThrow(/finite/);
  });

  it("creates finite contour ranges and deterministic clamped color values", () => {
    expect(contourRange([-2, 4, 1])).toEqual({ min: -2, max: 4 });
    expect(contourColor(0, { min: 0, max: 1 })).toBe("#285cbe");
    expect(contourColor(1, { min: 0, max: 1 })).toBe("#c63d37");
    expect(contourColor(5, { min: 0, max: 1 })).toBe("#c63d37");
    expect(contourColor(5, { min: 5, max: 5 })).toBe("#4ab170");
    expect(() => contourRange([])).toThrow(/non-empty/);
    expect(() => contourRange([0, Number.NaN])).toThrow(/finite/);
  });
});


describe("CST straight path extraction", () => {
  it("interpolates nodal displacement linearly inside triangles", () => {
    const probe = extractCSTPath(model, result, {
      start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, samples: 3
    }, "ux");
    expect(probe.recovery).toBe("nodal-linear");
    expect(probe.samples.map(sample => sample.value)).toEqual([0, 0.001, 0.002]);
    expect(probe.insideCount).toBe(3);
  });

  it("samples material-region averaged CST nodal tensors and derives von Mises from components", () => {
    const contributions = ["A", "B", "C"].map((nodeId, index) => ({
      nodeId, elementId: "T1", materialId: "steel", regionId: "steel:" + nodeId + ":0",
      elementState: { stress: { sx: 0, sy: 0, txy: 0, sz: 0, vonMises: 0 },
        strain: { ex: 0, ey: 0, gammaXY: 0 } },
      averagedState: { stress: { sx: 10 + 10 * index, sy: 2, txy: 1, sz: 0, vonMises: 900 },
        strain: { ex: 0.01 * index, ey: 0, gammaXY: 0 } }, smoothingDeltaNorm: 0
    }));
    const recovery = { method: "CST-area-weighted-material-region-average",
      contributions, note: "test", maxSmoothingDeltaNorm: 0 } as any;
    const path = { start: { x: 1 / 3, y: 1 / 3 }, end: { x: 1 / 3, y: 1 / 3 }, samples: 2 };
    const probe = extractCSTPath(model, result, path, "sx", { recoveryMethod: "averaged", recovery });
    expect(probe.recovery).toBe("material-region-nodal-average");
    expect(probe.samples[0].value).toBeCloseTo(20, 10);
    expect(probe.samples[0].regionIds).toHaveLength(3);
    const vm = extractCSTPath(model, result, path, "vonMises", { recoveryMethod: "averaged", recovery });
    expect(vm.samples[0].value).toBeCloseTo(Math.sqrt(0.5 * (20 ** 2 + 18 ** 2 + 2 ** 2) + 3), 10);
    expect(vm.samples[0].value).not.toBeCloseTo(900, 6);
  });

  it("samples a multi-segment path by cumulative arc length", () => {
    const probe = extractCSTPath(model, result, {
      points: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }], samples: 5
    }, "ux");
    expect(probe.samples.map(sample => sample.distance)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(probe.samples.map(sample => sample.x)).toEqual([0, 0.25, 0.5, 0.5, 0.5]);
    expect(probe.samples.map(sample => sample.value)).toEqual([0, 0.0005, 0.001, 0.001, 0.001]);
  });

  it("keeps CST element stress constant and records element identity", () => {
    const probe = extractCSTPath(model, result, {
      start: { x: 0.1, y: 0.1 }, end: { x: 0.7, y: 0.1 }, samples: 3
    }, "sx");
    expect(probe.recovery).toBe("element-constant");
    expect(probe.samples.map(sample => sample.value)).toEqual([3e6, 3e6, 3e6]);
    expect(probe.samples.every(sample => sample.elementId === "T1")).toBe(true);
  });

  it("does not extrapolate points outside the triangular mesh", () => {
    const probe = extractCSTPath(model, result, {
      start: { x: -1, y: 2 }, end: { x: 2, y: 2 }, samples: 3
    }, "vonMises");
    expect(probe.outsideCount).toBe(3);
    expect(probe.samples.every(sample => sample.value === null)).toBe(true);
  });

  it("rejects degenerate path sampling requests", () => {
    expect(() => extractCSTPath(model, result, {
      start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, samples: 1
    }, "ux")).toThrow(/between 2 and 1001/);
  });
  it("keeps displacement and stress fields aligned on identical physical path samples", () => {
    const fields = ["ux", "uy", "vonMises"] as const;
    const probes = fields.map(field => extractCSTPath(model, result, {
      start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, samples: 3
    }, field));
    expect(probes.map(probe => probe.samples.map(sample => sample.distance))).toEqual([
      [0, 0.5, 1], [0, 0.5, 1], [0, 0.5, 1]
    ]);
    expect(probes[0].samples.map(sample => sample.value)).toEqual([0, 0.001, 0.002]);
    expect(probes[1].samples.map(sample => sample.value)).toEqual([0, 0, 0]);
    expect(probes[2].samples.every(sample => sample.value === result.elements.T1.vonMises)).toBe(true);
  });

});
