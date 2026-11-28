import { describe, expect, it } from "vitest";
import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { solveQ4_2D } from "./plane-stress-q4";
import { estimateQ4StressError } from "./q4-stress-error";
import { recoverQ4NodalStressSPR } from "./stress-recovery";

describe("Q4 independent affine-patch verification", () => {
  it("recovers the exact constant stress field with SPR and a vanishing energy indicator", () => {
    const material = { id: "elastic", E: 210e9, nu: 0.29, thickness: 0.015 };
    const ex = 1.2e-4, ey = -0.7e-4, gamma = 2.5e-4;
    const displacementAt = (x: number, y: number) => ({
      ux: 3.0e-4 + ex * x + gamma * y / 2,
      uy: -2.0e-4 + ey * y + gamma * x / 2
    });
    const nodes: Node2D[] = [];
    for (let j = 0; j <= 2; j++) {
      for (let i = 0; i <= 2; i++) {
        nodes.push({ id: `N${j * 3 + i}`, x: i * 0.8, y: j * 0.6 });
      }
    }
    const nodeId = (i: number, j: number) => `N${j * 3 + i}`;
    const elements = [];
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 2; i++) {
        elements.push({
          id: `Q${j * 2 + i}`,
          nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)] as [string, string, string, string],
          material: material.id
        });
      }
    }
    const model: PlaneStressQ4Model = {
      nodes,
      materials: [material],
      elements,
      loads: [],
      // Prescribed affine values make this a manufactured exact-displacement patch.
      supports: nodes.map(node => ({ node: node.id, ...displacementAt(node.x, node.y) }))
    };

    const solved = solveQ4_2D(model, "plane-stress");
    const factor = material.E / (1 - material.nu ** 2);
    const expected = {
      sx: factor * (ex + material.nu * ey),
      sy: factor * (ey + material.nu * ex),
      txy: material.E / (2 * (1 + material.nu)) * gamma
    };

    for (const element of Object.values(solved.elements)) {
      for (const point of element.integrationPoints) {
        expect(point.strain.ex).toBeCloseTo(ex, 11);
        expect(point.strain.ey).toBeCloseTo(ey, 11);
        expect(point.strain.gammaXY).toBeCloseTo(gamma, 11);
        expect(point.stress.sx).toBeCloseTo(expected.sx, 3);
        expect(point.stress.sy).toBeCloseTo(expected.sy, 3);
        expect(point.stress.txy).toBeCloseTo(expected.txy, 3);
      }
    }

    const spr = recoverQ4NodalStressSPR(model, solved, "plane-stress", { maxNormalizedJump: 0.05 });
    expect(spr.method).toBe("Q4-linear-polynomial-SPR");
    expect(spr.contributions).toHaveLength(16);
    for (const contribution of spr.contributions) {
      expect(contribution.averagedState.stress.sx).toBeCloseTo(expected.sx, 2);
      expect(contribution.averagedState.stress.sy).toBeCloseTo(expected.sy, 2);
      expect(contribution.averagedState.stress.txy).toBeCloseTo(expected.txy, 2);
      expect(contribution.sprPolynomialOrder).toBe(1);
    }

    const indicator = estimateQ4StressError(model, solved, "plane-stress", spr);
    expect(indicator.recoveryMethod).toBe("Q4-linear-polynomial-SPR");
    expect(indicator.globalRelativeError).toBeLessThan(1e-10);
    expect(indicator.totalErrorEnergy).toBeLessThan(1e-3);
    expect(solved.forceBalance.resultant).toBeLessThan(1e-3);
  });
});
