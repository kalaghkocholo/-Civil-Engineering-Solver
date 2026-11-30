import { describe, expect, it } from "vitest";

declare const process: { env: Record<string, string | undefined> };
import {
  createMatchedCookMembraneQ4Model,
  createMatchedCookMembraneQ8Model,
  runMatchedDofCookMembraneQ4Q8Study
} from "./q4-q8-cook-membrane";

describe("matched-DOF Q4/Q8 Cook membrane benchmark", () => {
  it("constructs the same trapezoidal domain and loaded-edge midpoint for both element families", () => {
    const q4 = createMatchedCookMembraneQ4Model({ divisionsX: 4, divisionsY: 4 });
    const q8 = createMatchedCookMembraneQ8Model({ divisionsX: 2, divisionsY: 2 });
    const q4Nodes = new Map(q4.model.nodes.map(node => [node.id, node]));
    const q8Nodes = new Map(q8.model.nodes.map(node => [node.id, node]));
    expect(q4Nodes.get("Q4N0_0")).toMatchObject({ x: 0, y: 0 });
    expect(q4Nodes.get("Q4N4_4")).toMatchObject({ x: 48, y: 60 });
    expect(q8Nodes.get("Q8N0_0")).toMatchObject({ x: 0, y: 0 });
    expect(q8Nodes.get("Q8N4_4")).toMatchObject({ x: 48, y: 60 });
    expect(q4Nodes.get(q4.tipNodeId)?.y).toBe(52);
    expect(q8Nodes.get(q8.tipNodeId)?.y).toBe(52);
    expect(q4.model.edgeTractions).toHaveLength(4);
    expect(q8.model.edgeTractions).toHaveLength(2);
    expect(() => createMatchedCookMembraneQ4Model({ divisionsX: 4, divisionsY: 3 })).toThrow(/even Y/);
    expect(() => createMatchedCookMembraneQ8Model({ divisionsX: 2, divisionsY: 3 })).toThrow(/even Y/);
  });

  it("compares displacement and common-physical-point stress at four near-matched DOF levels", () => {
    const study = runMatchedDofCookMembraneQ4Q8Study();
    if (process.env.RUN_COOK_Q4_Q8_EVIDENCE === "1") {
      console.log("COOK_Q4_Q8_JSON " + JSON.stringify({ schemaVersion: 2, commit: process.env.GITHUB_SHA ?? "local", study }));
    }
    expect(study.rows).toHaveLength(4);
    expect(study.stressIntegration).toContain("exact overlay partition");
    expect(study.stressIntegration).toContain("4×4 Gauss");
    expect(Object.values(study.stressQuadratureSensitivity).every(Number.isFinite)).toBe(true);
    expect(Object.values(study.stressQuadratureSensitivity).every(value => value >= 0)).toBe(true);
    expect(study.refinedStressReference.divisionsX).toBe(24);
    expect(study.refinedStressReference.divisionsY).toBe(20);
    expect(study.refinedStressReference.nodalDofs).toBeGreaterThan(1642);
    expect(study.refinedStressReference.nodalDofs).toBeLessThanOrEqual(4000);
    expect(study.refinedStressReference.solverDofs).toBeGreaterThan(0);
    expect(study.refinedStressReference.linearSolverRelativeResidual).toBeLessThanOrEqual(1e-8);
    expect(study.refinedStressReference.forceBalanceRelative).toBeLessThanOrEqual(1e-8);
    expect(study.refinedStressReference.momentBalanceRelative).toBeLessThanOrEqual(1e-8);
    expect(study.refinedStressReference.integratedL2DifferenceFromPreviousQ8).toBeGreaterThanOrEqual(0);
    expect(study.refinedStressReference.integratedEnergyDifferenceFromPreviousQ8).toBeGreaterThanOrEqual(0);
    const expectedGaps = [
      Math.abs(40 - 42) / 42,
      Math.abs(126 - 130) / 130,
      Math.abs(338 - 346) / 346,
      Math.abs(1682 - 1642) / 1682
    ];
    study.rows.forEach((row, index) => {
      expect(row.q4.map(result => result.formulation)).toEqual(["standard", "pian-sumihara", "eas5"]);
      expect(row.q8.formulation).toBe("q8-isoparametric");
      expect(row.q4.every(result => result.nodalDofs === row.q4[0].nodalDofs)).toBe(true);
      expect(row.dofGapByQ4Formulation.standard).toBeCloseTo(expectedGaps[index], 10);
      expect(row.dofGapByQ4Formulation["pian-sumihara"]).toBeCloseTo(expectedGaps[index], 10);
      expect(row.dofGapByQ4Formulation.eas5).toBeCloseTo(expectedGaps[index], 10);
      for (const result of [...row.q4, row.q8]) {
        expect(result.nodalDofs).toBeGreaterThan(0);
        expect(result.solverDofs).toBeGreaterThan(0);
        expect(Number.isFinite(result.tipUy)).toBe(true);
        expect(result.relativeErrorToReference).toBeGreaterThanOrEqual(0);
        expect(result.linearSolverRelativeResidual).toBeLessThanOrEqual(1e-8);
        expect(result.forceBalanceRelative).toBeLessThanOrEqual(1e-8);
        expect(result.momentBalanceRelative).toBeLessThanOrEqual(1e-8);
        expect(result.freeDofResidual).toBeLessThan(1e-6);
        expect(result.factorNonzeros).toBeGreaterThan(0);
        expect(result.stressSamples).toHaveLength(25);
        expect(result.stressSamples.every(sample =>
          [sample.x, sample.y, sample.sx, sample.sy, sample.txy, sample.vonMises].every(Number.isFinite)
        )).toBe(true);
        expect(result.stressTensorRelativeErrorToFineQ8Reference).not.toBeNull();
        expect(result.vonMisesRelativeErrorToFineQ8Reference).not.toBeNull();
        expect(result.stressTensorRelativeErrorToFineQ8Reference!).toBeGreaterThanOrEqual(0);
        expect(result.integratedStressL2ErrorToFineQ8Reference).not.toBeNull();
        expect(result.integratedStressEnergyErrorToFineQ8Reference).not.toBeNull();
        expect(result.integratedStressL2ErrorToRefinedQ8Reference).not.toBeNull();
        expect(result.integratedStressEnergyErrorToRefinedQ8Reference).not.toBeNull();
        expect(result.integratedStressL2ErrorToRefinedQ8Reference!).toBeGreaterThanOrEqual(0);
        expect(result.integratedStressEnergyErrorToRefinedQ8Reference!).toBeGreaterThanOrEqual(0);
        expect(result.integratedStressL2ErrorToFineQ8Reference!).toBeGreaterThanOrEqual(0);
        expect(result.integratedStressEnergyErrorToFineQ8Reference!).toBeGreaterThanOrEqual(0);
      }
      for (const result of row.q4) {
        expect(result.stressSamples.map(sample => [sample.x, sample.y])).toEqual(
          study.sampleCoordinates.map(sample => [sample.x, sample.y])
        );
      }
      expect(row.q8.stressSamples.map(sample => [sample.x, sample.y])).toEqual(
        study.sampleCoordinates.map(sample => [sample.x, sample.y])
      );
      if (index < study.rows.length - 1) {
        expect(row.q8.stressChangeToNextRefinement).not.toBeNull();
        expect(row.q4.every(result => result.stressChangeToNextRefinement !== null)).toBe(true);
        expect(row.q8.integratedStressL2ChangeToNextRefinement).not.toBeNull();
        expect(row.q8.integratedStressEnergyChangeToNextRefinement).not.toBeNull();
        expect(row.q4.every(result => result.integratedStressL2ChangeToNextRefinement !== null
          && result.integratedStressEnergyChangeToNextRefinement !== null)).toBe(true);
      } else {
        expect(row.q8.stressTensorRelativeErrorToFineQ8Reference).toBe(0);
        expect(row.q8.stressChangeToNextRefinement).toBeNull();
        expect(row.q8.integratedStressL2ErrorToFineQ8Reference).toBe(0);
        expect(row.q8.integratedStressEnergyErrorToFineQ8Reference).toBe(0);
        expect(row.q8.integratedStressL2ChangeToNextRefinement).toBeNull();
        expect(row.q8.integratedStressEnergyChangeToNextRefinement).toBeNull();
      }
    });
    for (let formulationIndex = 0; formulationIndex < 3; formulationIndex++) {
      expect(study.rows[0].q4[formulationIndex].relativeErrorToReference)
        .toBeGreaterThan(study.rows[1].q4[formulationIndex].relativeErrorToReference);
      expect(study.rows[1].q4[formulationIndex].relativeErrorToReference)
        .toBeGreaterThan(study.rows[2].q4[formulationIndex].relativeErrorToReference);
    }
    expect(study.rows[0].q8.relativeErrorToReference).toBeGreaterThan(study.rows[1].q8.relativeErrorToReference);
    expect(study.rows[1].q8.relativeErrorToReference).toBeGreaterThan(study.rows[2].q8.relativeErrorToReference);
    expect(study.rows[3].dofGapByQ4Formulation.standard).toBeLessThan(0.025);
  }, 240_000);
});
