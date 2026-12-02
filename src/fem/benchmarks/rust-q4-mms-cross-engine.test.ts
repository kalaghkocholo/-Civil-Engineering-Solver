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
  it("matches the independent Rust plane-strain B-bar MMS on identical meshes", () => {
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
          typescript.observedL2Order! - rustPlaneStrainEvidence.observedL2Orders[index - 1]
        )).toBeLessThan(1e-4);
      }
    }

    console.info("Rust/TypeScript plane-strain B-bar MMS comparison:", JSON.stringify({
      rustRun: rustPlaneStrainEvidence.provenance.workflowRun,
      rows: typescriptRows.map((row, index) => ({
        divisions: row.divisions,
        rustRelativeL2: rustLevels[index].relativeL2DisplacementError,
        typescriptRelativeL2: row.relativeL2DisplacementError,
        relativeDifference: Math.abs(
          row.relativeL2DisplacementError - rustLevels[index].relativeL2DisplacementError
        ) / rustLevels[index].relativeL2DisplacementError,
        rustObservedOrder: index === 0 ? null : rustPlaneStrainEvidence.observedL2Orders[index - 1],
        typescriptObservedOrder: row.observedL2Order
      }))
    }));
  }, 30_000);

});
