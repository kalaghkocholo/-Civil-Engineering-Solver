import { describe, expect, it } from "vitest";
import { createStructuredQ4Model } from "./mesh-generator";
import { runQ4MeshConvergenceStudy } from "./q4-mesh-convergence";
import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "./q4-eas5";

function cantilever(divisionsX: number, divisionsY: number, totalForce = 1000): PlaneStressQ4Model {
  const material = { id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 };
  const model = createStructuredQ4Model({
    width: 2, height: 1, divisionsX, divisionsY, materialId: material.id
  }, [material]);
  const right = Array.from({ length: divisionsY }, (_, j) => ({
    id: `TR${j}`, element: `Q${j * divisionsX + divisionsX}`, edge: 1 as const,
    tx: totalForce / (1 * material.thickness), ty: 0
  }));
  const left = model.nodes.filter(node => Math.abs(node.x) < 1e-12)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  return { ...model, supports: left, edgeTractions: right };
}

describe("EAS5 multi-element constant-strain patch", () => {
  it.each(["plane-stress", "plane-strain"] as const)(
    "reproduces an affine displacement field over a distorted four-element mesh in %s",
    formulation => {
      const material = { id: "PatchSteel", E: 210e9, nu: 0.3, thickness: 0.2 };
      const base = createStructuredQ4Model({
        width: 2, height: 1, divisionsX: 2, divisionsY: 2, materialId: material.id
      }, [material]);
      const nodes: Node2D[] = base.nodes.map(node =>
        node.id === "N5" ? { ...node, x: node.x + 0.12, y: node.y - 0.08 } : node
      );
      const affine = (node: Node2D) => ({
        ux: 1e-3 + 2e-4 * node.x + 3e-4 * node.y,
        uy: -2e-3 - 1e-4 * node.x + 4e-4 * node.y
      });
      const supports = nodes.filter(node =>
        Math.abs(node.x) < 1e-12 || Math.abs(node.x - 2) < 1e-12
        || Math.abs(node.y) < 1e-12 || Math.abs(node.y - 1) < 1e-12
      ).map(node => {
        const value = affine(node);
        return { node: node.id, ux: value.ux, uy: value.uy };
      });
      const model: PlaneStressQ4Model = { ...base, nodes, supports };
      const result = solveQ4_2DSparse(model, formulation, { elementFormulation: "eas5" });
      const center = nodes.find(node => node.id === "N5")!;
      const expectedCenter = affine(center);
      expect(result.displacement[center.id].ux).toBeCloseTo(expectedCenter.ux, 10);
      expect(result.displacement[center.id].uy).toBeCloseTo(expectedCenter.uy, 10);
      expect(result.solver.relativeResidual).toBeLessThanOrEqual(1e-9);
      const reactionScale = Object.values(result.reactions).reduce(
        (sum, reaction) => sum + Math.abs(reaction.rx) + Math.abs(reaction.ry), 0
      );
      expect(result.forceBalance.resultant / Math.max(1, reactionScale)).toBeLessThan(1e-8);

      const nodeById = new Map(nodes.map(node => [node.id, node]));
      const expectedStrain = { ex: 2e-4, ey: 4e-4, gammaXY: 2e-4 };
      expect(model.elements).toHaveLength(4);
      for (const element of model.elements) {
        const points = element.nodes.map(id => nodeById.get(id)!) as [
          Node2D, Node2D, Node2D, Node2D
        ];
        const elementDofs = element.nodes.flatMap(id => [
          result.displacement[id].ux, result.displacement[id].uy
        ]) as [number, number, number, number, number, number, number, number];
        const state = evaluateQ4EAS5StateAtNaturalPoint(
          points, computeQ4EAS5ElementMatrices(points, material, formulation),
          elementDofs, material, 0, 0, formulation
        );
        expect(state.strain.ex).toBeCloseTo(expectedStrain.ex, 9);
        expect(state.strain.ey).toBeCloseTo(expectedStrain.ey, 9);
        expect(state.strain.gammaXY).toBeCloseTo(expectedStrain.gammaXY, 9);
      }
    }
  );
});

describe("general Q4 mesh convergence study", () => {
  it("computes conditional EAS5 GCI and four-level observed-order diagnostics", () => {
    const study = runQ4MeshConvergenceStudy([
      { label: "level-1", model: cantilever(2, 1) },
      { label: "level-2", model: cantilever(4, 2) },
      { label: "level-3", model: cantilever(8, 4) },
      { label: "level-4", model: cantilever(16, 8) }
    ], { probe: { x: 1.37, y: 0.43 }, elementFormulation: "eas5" });

    expect(study.elementFormulation).toBe("eas5");
    expect(study.convergenceIndex).not.toBeNull();
    expect(study.orderStability).not.toBeNull();
    expect(study.convergenceIndex!.characteristicSizes).toHaveLength(4);
    for (const diagnostic of [
      study.convergenceIndex!.maximumDisplacement,
      study.convergenceIndex!.probeVonMises
    ]) {
      expect(diagnostic.refinementRatios[0]).toBeCloseTo(2, 10);
      expect(diagnostic.refinementRatios[1]).toBeCloseTo(2, 10);
      expect(["converged", "review"]).toContain(diagnostic.status);
      // This regular four-level cantilever is a qualification case: it must
      // produce a usable GCI estimate, not merely a well-formed withheld result.
      if (diagnostic.status === "converged" || diagnostic.status === "review") {
        expect(diagnostic.observedOrder).toBeGreaterThan(0);
        expect(Number.isFinite(diagnostic.extrapolatedValue)).toBe(true);
        expect(Number.isFinite(diagnostic.absoluteFineGridUncertainty)).toBe(true);
        expect(Number.isFinite(diagnostic.fineGridConvergenceIndexPercent)).toBe(true);
        if (diagnostic.status === "converged") {
          expect(diagnostic.fineGridConvergenceIndexPercent)
            .toBeLessThanOrEqual(diagnostic.targetTolerancePercent);
        } else {
          expect(diagnostic.fineGridConvergenceIndexPercent)
            .toBeGreaterThan(diagnostic.targetTolerancePercent);
        }
      } else {
        expect(diagnostic.fineGridConvergenceIndexPercent).toBeNull();
        expect(diagnostic.extrapolatedValue).toBeNull();
        expect(diagnostic.absoluteFineGridUncertainty).toBeNull();
        expect(diagnostic.warnings.length).toBeGreaterThan(0);
        if (diagnostic.status === "not-converged") {
          expect(diagnostic.observedOrder).toBeLessThanOrEqual(0);
        } else {
          expect(diagnostic.observedOrder).toBeNull();
        }
      }
    }
    for (const diagnostic of [
      study.orderStability!.maximumDisplacement,
      study.orderStability!.probeVonMises
    ]) {
      expect(diagnostic.refinementRatios.every(ratio => Math.abs(ratio - 2) < 1e-10)).toBe(true);
      expect(["stable", "unstable", "insufficient-data"]).toContain(diagnostic.status);
      expect(diagnostic.warnings.length).toBeGreaterThan(0);
      if (diagnostic.status === "stable" || diagnostic.status === "unstable") {
        expect(Number.isFinite(diagnostic.coarseObservedOrder)).toBe(true);
        expect(Number.isFinite(diagnostic.fineObservedOrder)).toBe(true);
        expect(Number.isFinite(diagnostic.relativeOrderChange)).toBe(true);
        if (diagnostic.status === "stable") {
          expect(diagnostic.relativeOrderChange).toBeLessThanOrEqual(diagnostic.tolerance);
        } else {
          expect(diagnostic.relativeOrderChange).toBeGreaterThan(diagnostic.tolerance);
        }
      } else {
        // Withhold order comparison when the QoI is non-monotonic or either
        // overlapping window cannot produce a positive finite observed order.
        expect(
          !diagnostic.monotonic
          || diagnostic.warnings.some(warning => /zero successive difference|non-positive\/non-finite observed order/.test(warning))
        ).toBe(true);
        expect(diagnostic.coarseObservedOrder).toBeNull();
        expect(diagnostic.fineObservedOrder).toBeNull();
        expect(diagnostic.relativeOrderChange).toBeNull();
      }
    }
    expect(study.rows.every(row => row.relativeResidual <= 1e-9)).toBe(true);
    expect(study.rows.every(row => row.relativeForceBalance < 1e-8)).toBe(true);
    expect(study.note).toMatch(/not proof of an asymptotic regime/);
  });

  it("runs EAS5 mesh convergence and recovers the probe with the enhanced EAS5 field", () => {
    const coarse = cantilever(2, 1);
    const fine = cantilever(4, 2);
    const study = runQ4MeshConvergenceStudy([
      { label: "coarse", model: coarse },
      { label: "fine", model: fine }
    ], { probe: { x: 1.37, y: 0.43 }, elementFormulation: "eas5" });

    expect(study.elementFormulation).toBe("eas5");
    expect(study.rows).toHaveLength(2);
    expect(study.rows.every(row => Number.isFinite(row.probeVonMises))).toBe(true);
    expect(study.rows.every(row => row.relativeResidual <= 1e-9)).toBe(true);
    expect(study.rows.every(row => row.relativeForceBalance < 1e-8)).toBe(true);
    expect(study.note).toContain("Element formulation: eas5");

    const result = solveQ4_2DSparse(fine, "plane-stress", { elementFormulation: "eas5" });
    const row = study.rows[1];
    const element = fine.elements.find(item => item.id === row.probeElementId)!;
    const nodeById = new Map(fine.nodes.map(node => [node.id, node]));
    const points = element.nodes.map(id => nodeById.get(id)!) as [
      (typeof fine.nodes)[number], (typeof fine.nodes)[number],
      (typeof fine.nodes)[number], (typeof fine.nodes)[number]
    ];
    const material = fine.materials.find(item => item.id === element.material)!;
    const displacement = element.nodes.flatMap(id => [
      result.displacement[id].ux, result.displacement[id].uy
    ]) as [number, number, number, number, number, number, number, number];
    const expected = evaluateQ4EAS5StateAtNaturalPoint(
      points, computeQ4EAS5ElementMatrices(points, material, "plane-stress"),
      displacement, material, row.probeNaturalXi, row.probeNaturalEta, "plane-stress"
    );
    expect(row.probeVonMises).toBeCloseTo(expected.vonMises, 7);
  });
  it("compares supplied meshes while preserving geometry, material, supports and resultant loading", () => {
    const study = runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "medium", model: cantilever(8, 4) },
      { label: "fine", model: cantilever(12, 6) }
    ], { probe: { x: 1.37, y: 0.43 } });
    expect(study.rows).toHaveLength(3);
    expect(study.changes).toHaveLength(2);
    expect(study.rows[0].elements).toBe(8);
    expect(study.rows[2].elements).toBe(72);
    for (const row of study.rows) {
      expect(Number.isFinite(row.maximumDisplacement)).toBe(true);
      expect(Number.isFinite(row.probeVonMises)).toBe(true);
      expect(row.probeElementId.length).toBeGreaterThan(0);
      expect(row.probeNaturalXi).toBeGreaterThanOrEqual(-1);
      expect(row.probeNaturalXi).toBeLessThanOrEqual(1);
      expect(row.probeNaturalEta).toBeGreaterThanOrEqual(-1);
      expect(row.probeNaturalEta).toBeLessThanOrEqual(1);
      expect(row.relativeResidual).toBeLessThanOrEqual(1e-9);
      expect(row.relativeForceBalance).toBeLessThan(1e-8);
    }
    for (const change of study.changes) {
      expect(Number.isFinite(change.maximumDisplacement)).toBe(true);
      expect(Number.isFinite(change.probeVonMises)).toBe(true);
      expect(Number.isFinite(change.reactionResultant)).toBe(true);
    }
    expect(study.note).toMatch(/not proof of convergence/);
  });

  it("adds three-level GCI diagnostics only for an equal-ratio refinement sequence", () => {
    const study = runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "medium", model: cantilever(8, 4) },
      { label: "fine", model: cantilever(16, 8) }
    ], { probe: { x: 1.37, y: 0.43 } });
    expect(study.convergenceIndex).not.toBeNull();
    expect(study.convergenceIndex!.characteristicSizes[0] / study.convergenceIndex!.characteristicSizes[1]).toBeCloseTo(2, 12);
    expect(study.convergenceIndex!.characteristicSizes[1] / study.convergenceIndex!.characteristicSizes[2]).toBeCloseTo(2, 12);
    expect(study.convergenceIndex!.maximumDisplacement.status).not.toBe("insufficient-data");
    expect(study.convergenceIndex!.maximumDisplacement.observedOrder).not.toBeNull();
    expect(study.convergenceIndex!.probeVonMises).toBeDefined();
  });

  it("checks observed-order stability on four equal-ratio meshes and uses the finest three for GCI", () => {
    const study = runQ4MeshConvergenceStudy([
      { label: "level-1", model: cantilever(2, 1) },
      { label: "level-2", model: cantilever(4, 2) },
      { label: "level-3", model: cantilever(8, 4) },
      { label: "level-4", model: cantilever(16, 8) }
    ], { probe: { x: 1.37, y: 0.43 } });
    expect(study.rows).toHaveLength(4);
    expect(study.orderStability).not.toBeNull();
    expect(study.orderStability!.maximumDisplacement.levels).toEqual([
      "level-1", "level-2", "level-3", "level-4"
    ]);
    expect(study.orderStability!.maximumDisplacement.refinementRatios.every(ratio => Math.abs(ratio - 2) < 1e-10)).toBe(true);
    expect(["stable", "unstable", "insufficient-data"]).toContain(study.orderStability!.maximumDisplacement.status);
    expect(study.convergenceIndex).not.toBeNull();
    expect(study.convergenceIndex!.characteristicSizes).toHaveLength(4);
    expect(study.convergenceIndex!.maximumDisplacement.refinementRatios[0]).toBeCloseTo(2, 10);
    expect(study.note).toMatch(/two finest overlapping three-level windows/);
  });

  it("withholds GCI when the supplied three-level refinement ratios are unequal", () => {
    const study = runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "medium", model: cantilever(8, 4) },
      { label: "fine", model: cantilever(12, 6) }
    ], { probe: { x: 1.37, y: 0.43 } });
    expect(study.convergenceIndex!.maximumDisplacement.status).toBe("insufficient-data");
    expect(study.convergenceIndex!.maximumDisplacement.fineGridConvergenceIndexPercent).toBeNull();
  });

  it("rejects inconsistent load resultants and non-refined sequences", () => {
    expect(() => runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "fine", model: cantilever(8, 4, 1100) }
    ], { probe: { x: 1.37, y: 0.43 } })).toThrow(/resultant applied force/);
    expect(() => runQ4MeshConvergenceStudy([
      { label: "fine", model: cantilever(8, 4) },
      { label: "coarse", model: cantilever(4, 2) }
    ], { probe: { x: 1.37, y: 0.43 } })).toThrow(/increase both node and element counts/);
  });


  it("rejects different constrained edges even when support bounds and values match", () => {
    const material = { id: "Steel", E: 210e9, nu: 0.3, thickness: 0.01 };
    const coarseBase = createStructuredQ4Model({
      width: 1, height: 1, divisionsX: 1, divisionsY: 1, materialId: material.id
    }, [material]);
    const fineBase = createStructuredQ4Model({
      width: 1, height: 1, divisionsX: 2, divisionsY: 2, materialId: material.id
    }, [material]);
    const coarse = {
      ...coarseBase,
      supports: coarseBase.nodes.filter(node => node.x === 0 || node.y === 0)
        .map(node => ({ node: node.id, ux: 0, uy: 0 }))
    };
    const fine = {
      ...fineBase,
      supports: fineBase.nodes.filter(node => node.x === 1 || node.y === 1)
        .map(node => ({ node: node.id, ux: 0, uy: 0 }))
    };
    expect(() => runQ4MeshConvergenceStudy([
      { label: "coarse", model: coarse },
      { label: "fine", model: fine }
    ], { probe: { x: 0.5, y: 0.5 } })).toThrow(/support-line locations/);
  });


  it("rejects a stress probe on a shared element boundary instead of choosing a nearest Gauss point", () => {
    expect(() => runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "fine", model: cantilever(8, 4) }
    ], { probe: { x: 1.5, y: 0.5 } })).toThrow(/shared element boundary/);
  });

  it("rejects a stress probe outside the model geometry bounds", () => {
    expect(() => runQ4MeshConvergenceStudy([
      { label: "coarse", model: cantilever(4, 2) },
      { label: "fine", model: cantilever(8, 4) }
    ], { probe: { x: 2.5, y: 0.5 } })).toThrow(/within the model's global geometry bounds/);
  });

  it("rejects fewer than two levels and invalid probe coordinates", () => {
    expect(() => runQ4MeshConvergenceStudy([
      { label: "single", model: cantilever(4, 2) }
    ], { probe: { x: 1, y: 0.5 } })).toThrow(/between two and five/);
    expect(() => runQ4MeshConvergenceStudy([
      { label: "a", model: cantilever(4, 2) }, { label: "b", model: cantilever(8, 4) }
    ], { probe: { x: Number.NaN, y: 0.5 } })).toThrow(/finite physical/);
  });
});
