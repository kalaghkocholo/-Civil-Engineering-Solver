import { describe, expect, it } from "vitest";
import { createCookMembraneModel, runQ4CookMembraneStudy } from "./q4-cook-membrane";

describe("Cook membrane Q4 shear-locking benchmark", () => {
  it("reproduces the published standard-Q4 tip-displacement convergence trend", () => {
    const results = runQ4CookMembraneStudy([2, 4, 8, 16, 24, 31]);
    expect(results.map(row => row.divisions)).toEqual([2, 4, 8, 16, 24, 31]);
    results.forEach((row, index) => {
      expect(row.tipUy).toBeGreaterThan(0);
      expect(Number.isFinite(row.relativeErrorToReference)).toBe(true);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-8);
      expect(row.forceBalance).toBeLessThan(1e-8);
      expect(row.factorNonzeros).toBeGreaterThan(0);
      expect(row.freeDofs).toBe(row.totalDofs - 2 * (row.divisions + 1));
    });
    expect(results[0].tipUy).toBeLessThan(results[1].tipUy);
    expect(results[1].tipUy).toBeLessThan(results[2].tipUy);
    expect(results[2].tipUy).toBeLessThan(results[3].tipUy);
    expect(results[3].tipUy).toBeLessThan(results[4].tipUy);
    expect(results[4].tipUy).toBeLessThan(results[5].tipUy);
    expect(results[5].relativeErrorToReference).toBeLessThan(0.01);
  }, 30_000);

  it("builds the skew trapezoidal geometry and rejects invalid mesh levels", () => {
    const { model, tipNodeId } = createCookMembraneModel(4);
    const byId = new Map(model.nodes.map(node => [node.id, node]));
    expect(byId.get("N0_0")).toMatchObject({ x: 0, y: 0 });
    expect(byId.get("N4_0")).toMatchObject({ x: 48, y: 44 });
    expect(byId.get("N4_4")).toMatchObject({ x: 48, y: 60 });
    expect(byId.get("N0_4")).toMatchObject({ x: 0, y: 44 });
    expect(tipNodeId).toBe("N4_4");
    expect(() => createCookMembraneModel(0)).toThrow(/integer/);
    expect(() => createCookMembraneModel(32)).toThrow(/integer/);
  });
});
