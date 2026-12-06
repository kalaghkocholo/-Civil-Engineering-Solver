import { describe, expect, it } from "vitest";
import { s235Run45Reference as reference } from "./s235-run45-reference";

describe("S235 Run #45 imported reference snapshot", () => {
  it("preserves successful run provenance and the scientific assessment", () => {
    expect(reference.workflow.runId).toBe(47598879670);
    expect(reference.workflow.artifactId).toBe(15965229777);
    expect(reference.workflow.workflowStatus).toBe("success");
    expect(reference.workflow.ciStatus).toBe("success");
    expect(reference.provenance.assessment).toBe("insufficient_evidence");
  });

  it("preserves raw DIC counts and component metrics from the artifact", () => {
    expect(reference.rawDIC.evaluatedPoints + reference.rawDIC.skippedPoints)
      .toBe(reference.rawDIC.totalMeasuredRegionPoints);
    expect(reference.rawDIC.evaluatedPoints).toBe(5224);
    expect(reference.rawDIC.ux.rmseMm).toBeCloseTo(0.005181123660947339, 14);
    expect(reference.rawDIC.uy.rmseMm).toBeCloseTo(0.0011471607992037205, 14);
    expect(reference.rawDIC.combinedNormalizedL2).toBeCloseTo(0.1249861746258926, 14);
  });

  it("preserves every spatial band without changing point totals", () => {
    expect(reference.rawDIC.spatialBands8mm).toHaveLength(10);
    expect(reference.rawDIC.spatialBands8mm.reduce((sum, band) => sum + band.count, 0))
      .toBe(reference.rawDIC.evaluatedPoints);
    expect(reference.rawDIC.spatialBands8mm[0].uxMeanErrorMm).toBeLessThan(0);
    expect(reference.rawDIC.spatialBands8mm[9].uyMeanErrorMm).toBeGreaterThan(0);
  });
});
