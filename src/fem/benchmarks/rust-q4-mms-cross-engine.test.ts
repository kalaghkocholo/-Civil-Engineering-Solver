import { describe, expect, it } from "vitest";
import rustEvidence from "./fixtures/rust-q4-mms-evidence.json";
import rustPlaneStrainEvidence from "./fixtures/rust-q4-mms-plane-strain-evidence.json";
import { runQ4ManufacturedSolutionStudy } from "./q4-manufactured-solution";

describe("Rust/TypeScript Q4 MMS cross-engine comparison", () => {
  it("matches the independent Rust L2 errors and convergence orders on identical meshes", () => {
    const rustLevels = rustEvidence.meshLevels;
    const typescriptRows = runQ4ManufacturedSolutionStudy(
      rustLevels.map(level => level.divisions),
      "plane-stress"
    );

    expect(typescriptRows.map(row => row.divisions))
      .toEqual(rustLevels.map(level => level.divisions));
    expect(typescriptRows.map(row => row.nodes))
      .toEqual(rustLevels.map(level => level.nodes));
    expect(typescriptRows.map(row => row.elements))
      .toEqual(rustLevels.map(level => level.elements));

    for (let index = 0; index < rustLevels.length; index += 1) {
      const rust = rustLevels[index];
      const typescript = typescriptRows[index];
      const relativeErrorDifference = Math.abs(
        typescript.relativeL2DisplacementError - rust.relativeL2DisplacementError
      ) / rust.relativeL2DisplacementError;

      expect(relativeErrorDifference).toBeLessThan(5e-5);
      expect(typescript.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(typescript.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(typescript.momentBalanceResidual)).toBeLessThan(1e-8);

      if (index > 0) {
        expect(typescript.observedL2Order).not.toBeNull();
        expect(Math.abs(
          typescript.observedL2Order! - rustEvidence.observedL2Orders[index - 1]
        )).toBeLessThan(1e-4);
      }
    }

    console.info("Rust/TypeScript Q4 MMS comparison:", JSON.stringify({
      rustRun: rustEvidence.provenance.workflowRun,
      rows: typescriptRows.map((row, index) => ({
        divisions: row.divisions,
        rustRelativeL2: rustLevels[index].relativeL2DisplacementError,
        typescriptRelativeL2: row.relativeL2DisplacementError,
        relativeDifference: Math.abs(
          row.relativeL2DisplacementError - rustLevels[index].relativeL2DisplacementError
        ) / rustLevels[index].relativeL2DisplacementError,
        rustObservedOrder: index === 0 ? null : rustEvidence.observedL2Orders[index - 1],
        typescriptObservedOrder: row.observedL2Order
      }))
    }));
  }, 30_000);
  it("compares convergence rates, not pointwise errors, for Rust B-bar and TypeScript standard plane strain", () => {
    // These are intentionally different element formulations: Rust uses
    // element-average B-bar volumetric strain; TypeScript uses standard fully
    // integrated Q4. Their pointwise error magnitudes are not expected to match.
    const rustLevels = rustPlaneStrainEvidence.meshLevels;
    const typescriptRows = runQ4ManufacturedSolutionStudy(
      rustLevels.map(level => level.divisions),
      "plane-strain"
    );

    expect(typescriptRows.map(row => row.divisions))
      .toEqual(rustLevels.map(level => level.divisions));
    expect(typescriptRows.map(row => row.nodes))
      .toEqual(rustLevels.map(level => level.nodes));
    expect(typescriptRows.map(row => row.elements))
      .toEqual(rustLevels.map(level => level.elements));

    for (let index = 0; index < rustLevels.length; index += 1) {
      const rust = rustLevels[index];
      const typescript = typescriptRows[index];
      expect(typescript.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(typescript.forceBalance).toBeLessThan(1e-8);
      expect(Math.abs(typescript.momentBalanceResidual)).toBeLessThan(1e-8);
      if (index > 0) {
        expect(rust.relativeL2DisplacementError).toBeLessThan(
          rustLevels[index - 1].relativeL2DisplacementError
        );
        expect(typescript.relativeL2DisplacementError).toBeLessThan(
          typescriptRows[index - 1].relativeL2DisplacementError
        );
        expect(typescript.observedL2Order).not.toBeNull();
        expect(Math.abs(
          typescript.observedL2Order! - rustPlaneStrainEvidence.observedL2Orders[index - 1]
        )).toBeLessThan(1e-4);
      }
    }

    console.info("Rust B-bar / TypeScript standard Q4 plane-strain convergence-class comparison:", JSON.stringify({
      rustRun: rustPlaneStrainEvidence.provenance.workflowRun,
      formulationComparison: "B-bar versus standard fully integrated Q4; error magnitudes intentionally not equated",
      rows: typescriptRows.map((row, index) => ({
        divisions: row.divisions,
        rustRelativeL2: rustLevels[index].relativeL2DisplacementError,
        typescriptRelativeL2: row.relativeL2DisplacementError,
        rustObservedOrder: index === 0 ? null : rustPlaneStrainEvidence.observedL2Orders[index - 1],
        typescriptObservedOrder: row.observedL2Order
      }))
    }));
  }, 30_000);

});
