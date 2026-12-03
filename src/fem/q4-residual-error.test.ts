import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import type { PlaneStressQ4Result } from "./plane-stress-q4";
import { estimateQ4ResidualContributions } from "./q4-residual-error";

function patch(): PlaneStressQ4Model {
  return {
    nodes: [
      { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
      { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 },
      { id: "E", x: 2, y: 0 }, { id: "F", x: 2, y: 1 }
    ],
    materials: [
      { id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 },
      { id: "aluminium", E: 70e9, nu: 0.33, thickness: 0.02 }
    ],
    elements: [
      { id: "L", nodes: ["A", "B", "C", "D"], material: "steel" },
      { id: "R", nodes: ["B", "E", "F", "C"], material: "steel" }
    ],
    loads: [],
    // The decomposition tests prescribe all patch-boundary DOFs so that
    // Neumann-boundary residuals are intentionally excluded from these cases.
    supports: ["A", "B", "C", "D", "E", "F"].map(node => ({
      node, ux: 0, uy: 0
    })),
    edgeTractions: [
      { id: "left", element: "L", edge: 3, tx: -10e6, ty: 0 },
      { id: "bottom-left", element: "L", edge: 0, tx: 0, ty: 0 },
      { id: "top-left", element: "L", edge: 2, tx: 0, ty: 0 },
      { id: "bottom-right", element: "R", edge: 0, tx: 0, ty: 0 },
      { id: "right", element: "R", edge: 1, tx: 10e6, ty: 0 },
      { id: "top-right", element: "R", edge: 2, tx: 0, ty: 0 }
    ]
  };
}

function result(leftSx: number, rightSx: number): PlaneStressQ4Result {
  const g = 1 / Math.sqrt(3);
  const points = [-g, g].flatMap(xi => [-g, g].map(eta => ({ xi, eta })));
  const state = (sx: number) => ({
    area: 1,
    integrationPoints: points.map(({ xi, eta }) => ({
      xi, eta, determinantJ: 0.25,
      stress: { sx, sy: 0, txy: 0, sz: 0 },
      strain: { ex: 0, ey: 0, gammaXY: 0 },
      vonMises: Math.abs(sx)
    }))
  });
  return { elements: { L: state(leftSx), R: state(rightSx) } } as unknown as PlaneStressQ4Result;
}

describe("Q4 residual contribution decomposition", () => {
  it("isolates same-material interior traction jumps from boundary residuals", () => {
    const model = patch();
    model.edgeTractions = model.edgeTractions?.map(traction =>
      traction.id === "right" ? { ...traction, tx: 12e6 } : traction
    );
    const estimate = estimateQ4ResidualContributions(model, result(10e6, 12e6));
    expect(estimate.totalInteriorJumpEnergy).toBeGreaterThan(0);
    expect(estimate.totalMaterialInterfaceJumpEnergy).toBe(0);
    expect(estimate.totalBoundaryTractionEnergy).toBeLessThan(1e-12);
    expect(estimate.totalElementEquilibriumEnergy).toBe(0);
  });

  it("isolates traction discontinuity across a material interface", () => {
    const model = patch();
    model.elements[1].material = "aluminium";
    model.edgeTractions = model.edgeTractions?.map(traction =>
      traction.id === "right" ? { ...traction, tx: 12e6 } : traction
    );
    const estimate = estimateQ4ResidualContributions(model, result(10e6, 12e6));
    expect(estimate.totalMaterialInterfaceJumpEnergy).toBeGreaterThan(0);
    expect(estimate.totalInteriorJumpEnergy).toBeLessThan(1e-12);
    expect(estimate.totalBoundaryTractionEnergy).toBeLessThan(1e-12);
  });

  it("does not report an interface traction residual for equal tractions across different elastic moduli", () => {
    const model = patch();
    model.elements[1].material = "aluminium";
    const estimate = estimateQ4ResidualContributions(model, result(10e6, 10e6));

    // The stress traction is continuous although the two materials have
    // different Young's moduli; the interface residual must depend on traction,
    // not on the jump in material parameters or strain.
    expect(model.materials[0].E).not.toBe(model.materials[1].E);
    expect(estimate.totalMaterialInterfaceJumpEnergy).toBeLessThan(1e-12);
    expect(estimate.totalInteriorJumpEnergy).toBe(0);
    expect(estimate.totalElementEquilibriumEnergy).toBe(0);
  });

  it("isolates Neumann boundary mismatch when prescribed traction is absent", () => {
    const model = patch();
    delete model.edgeTractions;
    model.supports = [];
    const estimate = estimateQ4ResidualContributions(model, result(10e6, 10e6));
    expect(estimate.totalBoundaryTractionEnergy).toBeGreaterThan(0);
    expect(estimate.totalInteriorJumpEnergy).toBe(0);
    expect(estimate.totalMaterialInterfaceJumpEnergy).toBe(0);
  });

  it("detects nonzero element equilibrium residual from body force", () => {
    const model = patch();
    model.bodyForces = [{ id: "body", element: "L", bx: 1000, by: 0 }];
    const estimate = estimateQ4ResidualContributions(model, result(0, 0));
    expect(estimate.totalElementEquilibriumEnergy).toBeGreaterThan(0);
  });

  it("returns zero Neumann residual for an affine constant-stress patch with matching edge tractions", () => {
    const model: PlaneStressQ4Model = {
      nodes: [
        { id: "A", x: 0, y: 0 }, { id: "B", x: 1, y: 0 },
        { id: "C", x: 1, y: 1 }, { id: "D", x: 0, y: 1 }
      ],
      materials: [{ id: "steel", E: 200e9, nu: 0.3, thickness: 0.02 }],
      elements: [{ id: "Q", nodes: ["A", "B", "C", "D"], material: "steel" }],
      loads: [],
      // The left edge removes rigid-body modes; the other three edges are natural.
      supports: [
        { node: "A", ux: 0, uy: 0 },
        { node: "D", ux: 0, uy: 0 }
      ],
      edgeTractions: [
        { id: "bottom", element: "Q", edge: 0, tx: 0, ty: 0 },
        { id: "right", element: "Q", edge: 1, tx: 10e6, ty: 0 },
        { id: "top", element: "Q", edge: 2, tx: 0, ty: 0 }
      ]
    };
    const g = 1 / Math.sqrt(3);
    const integrationPoints = [-g, g].flatMap(xi => [-g, g].map(eta => ({
      xi, eta, determinantJ: 0.25,
      stress: { sx: 10e6, sy: 0, txy: 0, sz: 0 },
      strain: { ex: 0, ey: 0, gammaXY: 0 },
      vonMises: 10e6
    })));
    const result = {
      elements: {
        Q: { area: 1, integrationPoints }
      }
    } as unknown as PlaneStressQ4Result;

    const estimate = estimateQ4ResidualContributions(model, result);
    expect(estimate.totalBoundaryTractionEnergy).toBeLessThan(1e-12);
    expect(estimate.totalElementEquilibriumEnergy).toBeLessThan(1e-12);
    expect(estimate.totalInteriorJumpEnergy).toBe(0);
    expect(estimate.totalMaterialInterfaceJumpEnergy).toBe(0);
  });
});
