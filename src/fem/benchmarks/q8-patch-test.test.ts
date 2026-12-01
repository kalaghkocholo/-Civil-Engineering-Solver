import { describe, expect, it } from "vitest";
import { runQ8PatchTest, type Q8PatchMode } from "./q8-patch-test";

const modes: Q8PatchMode[] = [
  "rigid-translation-x",
  "rigid-translation-y",
  "rigid-rotation",
  "uniform-x-extension",
  "uniform-y-extension",
  "uniform-shear",
  "combined-affine"
];

describe("multi-element Q8 patch verification", () => {
  it.each(modes)("reproduces %s on a regular 2x2 patch with free interior DOFs", mode => {
    const result = runQ8PatchTest({ mode, geometry: "regular" });
    expect(result.elementCount).toBe(4);
    expect(result.interiorNodeCount).toBeGreaterThan(0);
    expect(result.freeDofCount).toBeGreaterThan(0);
    expect(result.jacobianStatus).toBe("valid");
    expect(result.minimumSampledDeterminantJ).toBeGreaterThan(0);
    expect(result.maximumDisplacementErrorRelative).toBeLessThan(1e-9);
    expect(result.maximumStrainErrorAbsolute).toBeLessThan(1e-9);
    expect(result.maximumStressErrorRelative).toBeLessThan(1e-9);
    expect(result.solverRelativeResidual).toBeLessThan(1e-10);
    expect(result.freeDofResidualRelative).toBeLessThan(1e-9);
    expect(result.forceBalanceRelative).toBeLessThan(1e-9);
    expect(result.momentBalanceRelative).toBeLessThan(1e-9);
  });

  it("reproduces the combined affine field on a skewed multi-element patch", () => {
    const result = runQ8PatchTest({
      mode: "combined-affine",
      geometry: "skewed",
      formulation: "plane-stress"
    });
    expect(result.jacobianStatus).toBe("valid");
    expect(result.maximumDisplacementErrorRelative).toBeLessThan(1e-9);
    expect(result.maximumStrainErrorAbsolute).toBeLessThan(1e-9);
    expect(result.maximumStressErrorRelative).toBeLessThan(1e-9);
    expect(result.forceBalanceRelative).toBeLessThan(1e-9);
    expect(result.momentBalanceRelative).toBeLessThan(1e-9);
  });

  it.each(["plane-stress", "plane-strain"] as const)(
    "reproduces the combined affine field on a distorted patch in %s",
    formulation => {
      const result = runQ8PatchTest({
        mode: "combined-affine",
        geometry: "distorted",
        formulation,
        distortionAmplitude: 0.035
      });
      expect(result.jacobianStatus).toBe("valid");
      expect(result.maximumDisplacementErrorRelative).toBeLessThan(1e-8);
      expect(result.maximumStrainErrorAbsolute).toBeLessThan(1e-8);
      expect(result.maximumStressErrorRelative).toBeLessThan(1e-8);
      expect(result.solverRelativeResidual).toBeLessThan(1e-9);
      expect(result.forceBalanceRelative).toBeLessThan(1e-8);
      expect(result.momentBalanceRelative).toBeLessThan(1e-8);
    }
  );

  it("rejects a one-element mesh, excessive mesh size and invalid distortion", () => {
    expect(() => runQ8PatchTest({ mode: "combined-affine", divisionsX: 1 })).toThrow(/at least a 2x2/);
    expect(() => runQ8PatchTest({ mode: "combined-affine", divisionsX: 9, divisionsY: 8 })).toThrow(/at most 64/);
    expect(() => runQ8PatchTest({ mode: "combined-affine", distortionAmplitude: 0.2 })).toThrow(/between 0 and 0.08/);
  });
});
