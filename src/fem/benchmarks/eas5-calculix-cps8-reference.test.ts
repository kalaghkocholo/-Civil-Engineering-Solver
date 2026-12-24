import { describe, expect, it } from "vitest";
import type { Node2D } from "../../domain/model";
import {
  computeQ8ElementMatrices,
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctions
} from "../q8-element";
import { solveQ8_2D } from "../q8-global";
import {
  createNafemsP07Ic3Q8Model
} from "./q8-nafems-p07-ic3";
import { runNafemsP07Ic3Study } from "./q4-nafems-p07-ic3";

describe("NAFEMS IC3 independent CalculiX CPS8 reference export", () => {
  it("emits a reproducible Q8/CPS8 fixture and EAS5 point-stress comparison", () => {
    const model = createNafemsP07Ic3Q8Model(16);
    const result = solveQ8_2D(model, "plane-stress", {
      integrationOrder: 3,
      boundaryIntegrationOrder: 3,
      ordering: "rcm",
      maxDof: 4000
    });
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const material = model.materials[0];
    const gaussPoints = model.elements.flatMap(element => {
      const points = element.nodes.map(id => nodeById.get(id));
      if (points.some(node => !node)) throw new Error(`Q8 element ${element.id} references a missing node.`);
      const nodes = points as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
      const displacement = element.nodes.flatMap(id => {
        const value = result.displacement[id];
        if (!value) throw new Error(`Missing Q8 displacement for ${id}.`);
        return [value.ux, value.uy];
      }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
      const matrices = computeQ8ElementMatrices(nodes, material, "plane-stress", 3);
      return matrices.integrationPoints.map(point => {
        const shape = q8ShapeFunctions(point.xi, point.eta);
        const x = shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
        const y = shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
        const state = evaluateQ8ElementStateAtNaturalPoint(
          nodes, material, displacement, point.xi, point.eta, "plane-stress"
        );
        return {
          elementId: element.id, xi: point.xi, eta: point.eta, x, y,
          stress: { xx: state.stress.sx, yy: state.stress.sy, xy: state.stress.txy },
          strain: { xx: state.strain.ex, yy: state.strain.ey, gammaXY: state.strain.gammaXY }
        };
      });
    });
    const eas5Rows = runNafemsP07Ic3Study([16, 32, 64], "eas5");
    expect(model.elements).toHaveLength(256);
    expect(gaussPoints).toHaveLength(256 * 9);
    expect(result.relativeForceBalance).not.toBeNull();
    expect(result.relativeForceBalance!).toBeLessThan(1e-8);
    expect(result.solver.relativeResidual).toBeLessThan(1e-8);
    expect(eas5Rows).toHaveLength(3);
    expect(eas5Rows.every(row => Number.isFinite(row.directPointRecoveredSignedShearMPa))).toBe(true);
    console.info("CIVIL_EAS5_CALCULIX_CPS8_REFERENCE_JSON=" + JSON.stringify({
      schemaVersion: 1,
      benchmark: "NAFEMS P07 Volume 1 IC3",
      target: { x: 0, y: 2, referenceAbsTauXY_MPa: 26.9 },
      model,
      q8: {
        displacements: model.nodes.map(node => ({
          entityId: node.id, ux: result.displacement[node.id].ux, uy: result.displacement[node.id].uy
        })),
        reactions: model.supports.map(support => ({
          entityId: support.node,
          rx: result.reactions[support.node].rx,
          ry: result.reactions[support.node].ry
        })),
        gaussPoints,
        forceBalance: result.forceBalance,
        relativeForceBalance: result.relativeForceBalance,
        momentBalance: result.momentBalance,
        relativeResidual: result.solver.relativeResidual,
        meshQuality: result.meshQuality
      },
      eas5Rows
    }));
  }, 180_000);
});
