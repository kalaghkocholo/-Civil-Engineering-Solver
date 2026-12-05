import { describe, expect, it } from "vitest";
import {
  createQuarterLameCylinderModel,
  lamePlaneStrainRadialDisplacement,
  lamePlaneStrainStresses,
  runQ4LameCylinderStudy
} from "./q4-lame-cylinder";

describe("near-incompressible Lamé cylinder Q4 benchmark", () => {
  it("builds a quarter annulus with pressure and symmetry boundary conditions", () => {
    const { model } = createQuarterLameCylinderModel({
      innerRadius: 1, outerRadius: 2, pressure: 1, youngsModulus: 1000,
      poissonRatio: 0.499, thickness: 1, radialDivisions: 4, angularDivisions: 8
    });
    expect(model.nodes).toHaveLength(45);
    expect(model.elements).toHaveLength(32);
    expect(model.edgeTractions).toHaveLength(8);
    expect(model.supports).toHaveLength(10);
    expect(model.edgeTractions?.every(load => load.edge === 3)).toBe(true);
  });

  it("matches exact plane-strain Lamé displacement and stress boundary values", () => {
    const options = { innerRadius: 1, outerRadius: 2, pressure: 1, youngsModulus: 1000, poissonRatio: 0.25 };
    expect(lamePlaneStrainRadialDisplacement(1, options)).toBeGreaterThan(0);
    expect(lamePlaneStrainRadialDisplacement(2, options)).toBeGreaterThan(0);
    expect(lamePlaneStrainRadialDisplacement(1, options)).toBeGreaterThan(
      lamePlaneStrainRadialDisplacement(2, options)
    );

    const inner = lamePlaneStrainStresses(1, options);
    const outer = lamePlaneStrainStresses(2, options);
    expect(inner.radialStress).toBeCloseTo(-1, 12);
    expect(inner.hoopStress).toBeCloseTo(5 / 3, 12);
    expect(inner.axialStress).toBeCloseTo(1 / 6, 12);
    expect(outer.radialStress).toBeCloseTo(0, 12);
    expect(outer.hoopStress).toBeCloseTo(2 / 3, 12);
    expect(outer.axialStress).toBeCloseTo(1 / 6, 12);
    expect(() => lamePlaneStrainStresses(0.9, options)).toThrow(/innerRadius <= radius/);
  });

  it("records four-level near-incompressible Lamé mesh sensitivity at fixed physical stress radii", () => {
    const rows = runQ4LameCylinderStudy({
      poissonRatio: 0.499,
      radialDivisions: [4, 8, 16, 24],
      angularDivisions: [8, 16, 32, 48],
      elementFormulation: "eas5"
    });
    expect(rows).toHaveLength(4);
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      expect(row.maximumElementEdgeLength).toBeGreaterThan(0);
      if (index > 0) {
        expect(row.maximumElementEdgeLength).toBeLessThan(rows[index - 1].maximumElementEdgeLength);
      }
      expect(Number.isFinite(row.innerRelativeError)).toBe(true);
      expect(Number.isFinite(row.outerRelativeError)).toBe(true);
      expect(row.stressSamples).toHaveLength(3);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-5);
      expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
    }
    // Preserve the raw error sequence: no monotone trend or GCI is assumed in advance.
    console.info("LAME_FOUR_LEVEL_MESH_SENSITIVITY=" + JSON.stringify(rows.map(row => ({
      radialDivisions: row.radialDivisions,
      angularDivisions: row.angularDivisions,
      maximumElementEdgeLength: row.maximumElementEdgeLength,
      innerRelativeError: row.innerRelativeError,
      outerRelativeError: row.outerRelativeError,
      radialStressErrors: row.stressSamples.map(sample => sample.normalizedRadialError),
      hoopStressErrors: row.stressSamples.map(sample => sample.normalizedHoopError)
    }))));
  }, 60_000);

  it.each([0.45, 0.49, 0.499])(
    "compares available formulations over a near-incompressible Poisson-ratio sweep (nu=%s)",
    poissonRatio => {
      for (const elementFormulation of ["standard", "pian-sumihara", "eas5"] as const) {
        const rows = runQ4LameCylinderStudy({
          poissonRatio,
          radialDivisions: [4, 8],
          angularDivisions: [8, 16],
          elementFormulation
        });
        expect(rows).toHaveLength(2);
        for (const row of rows) {
          expect(row.elementFormulation).toBe(elementFormulation);
          expect(row.poissonRatio).toBe(poissonRatio);
          expect(row.innerRelativeError).toBeGreaterThanOrEqual(0);
          expect(row.outerRelativeError).toBeGreaterThanOrEqual(0);
          expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
          expect(row.forceBalance).toBeLessThan(1e-5);
          expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
          expect(Number.isFinite(row.solverIterations)).toBe(true);
          expect(row.stressSamples).toHaveLength(3);
          for (const sample of row.stressSamples) {
            expect(sample.gaussRadius).toBeGreaterThanOrEqual(1);
            expect(sample.gaussRadius).toBeLessThanOrEqual(2);
            expect(sample.samplingDistance).toBeGreaterThanOrEqual(0);
            expect(sample.analyticalRadialStress).toBeLessThan(0);
            expect(sample.analyticalHoopStress).toBeGreaterThan(0);
            expect(Number.isFinite(sample.finiteElementRadialStress)).toBe(true);
            expect(Number.isFinite(sample.finiteElementHoopStress)).toBe(true);
            expect(Number.isFinite(sample.normalizedRadialError)).toBe(true);
            expect(Number.isFinite(sample.normalizedHoopError)).toBe(true);
          }
        }
      }
    }, 60_000
  );

  it("runs standard and Pian-Sumihara near-incompressible plane-strain solves", () => {
    for (const elementFormulation of ["standard", "pian-sumihara"] as const) {
      const rows = runQ4LameCylinderStudy({
        radialDivisions: [4, 8], angularDivisions: [8, 16], elementFormulation
      });
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(row.elementFormulation).toBe(elementFormulation);
        expect(row.innerRadialDisplacement).toBeGreaterThan(0);
        expect(row.outerRadialDisplacement).toBeGreaterThan(0);
        expect(Number.isFinite(row.innerRelativeError)).toBe(true);
        expect(Number.isFinite(row.outerRelativeError)).toBe(true);
        expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
        expect(row.forceBalance).toBeLessThan(1e-5);
        expect(Math.abs(row.momentBalanceResidual)).toBeLessThan(1e-5);
      }
    }
  }, 60_000);
});
