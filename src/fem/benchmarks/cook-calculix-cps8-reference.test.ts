import { describe, expect, it } from "vitest";
import type { Node2D } from "../../domain/model";
import {
  computeQ8ElementMatrices,
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctions
} from "../q8-element";
import { solveQ8_2D } from "../q8-global";
import { createMatchedCookMembraneQ8Model } from "./q4-q8-cook-membrane";

describe("Cook membrane independent CalculiX CPS8 reference export", () => {
  it("emits a frozen Q8 fixture, full nodal response and matched integration-point fields", () => {
    const { model, tipNodeId } = createMatchedCookMembraneQ8Model({
      divisionsX: 12,
      divisionsY: 12
    });
    const result = solveQ8_2D(model, "plane-stress", {
      maxDof: 1400,
      ordering: "rcm"
    });
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const material = model.materials[0];
    const gaussPoints = model.elements.flatMap(element => {
      const points = element.nodes.map(id => nodeById.get(id));
      if (points.some(node => !node)) throw new Error(`Cook Q8 element ${element.id} references a missing node.`);
      const nodes = points as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
      const displacement = element.nodes.flatMap(id => {
        const value = result.displacement[id];
        if (!value) throw new Error(`Missing Cook Q8 displacement for ${id}.`);
        return [value.ux, value.uy];
      }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
      const matrices = computeQ8ElementMatrices(nodes, material, "plane-stress", 3);
      return matrices.integrationPoints.map(point => {
        const state = evaluateQ8ElementStateAtNaturalPoint(
          nodes, material, displacement, point.xi, point.eta, "plane-stress"
        );
        const shape = q8ShapeFunctions(point.xi, point.eta);
        return {
          elementId: element.id,
          xi: point.xi,
          eta: point.eta,
          x: shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0),
          y: shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0),
          stress: { xx: state.stress.sx, yy: state.stress.sy, xy: state.stress.txy },
          strain: { xx: state.strain.ex, yy: state.strain.ey, gammaXY: state.strain.gammaXY }
        };
      });
    });
    const reference = {
      schemaVersion: 1,
      benchmark: "Cook membrane",
      convention: {
        geometry: [[0, 0], [48, 44], [48, 60], [0, 44]],
        formulation: "plane-stress",
        E: 1,
        nu: 1 / 3,
        thickness: 1,
        leftEdge: "ux=uy=0",
        rightEdgeTraction: [0, 1 / 16],
        totalVerticalResultant: 1,
        literatureTipUy: 23.9642,
        literatureValueIsExact: false
      },
      model,
      q8: {
        tipNodeId,
        tipUy: result.displacement[tipNodeId].uy,
        displacements: model.nodes.map(node => ({
          entityId: node.id,
          ux: result.displacement[node.id].ux,
          uy: result.displacement[node.id].uy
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
      }
    };
    expect(model.materials[0]).toMatchObject({ E: 1, nu: 1 / 3, thickness: 1 });
    expect(nodeById.get(tipNodeId)).toMatchObject({ x: 48, y: 52 });
    expect(model.supports).toHaveLength(25);
    expect(model.edgeTractions).toHaveLength(12);
    expect(model.nodes).toHaveLength(481);
    expect(model.elements).toHaveLength(144);
    expect(gaussPoints).toHaveLength(144 * 9);
    expect(result.relativeForceBalance).not.toBeNull();
    expect(result.relativeForceBalance!).toBeLessThan(1e-8);
    expect(result.solver.relativeResidual).toBeLessThan(1e-8);
    expect(Number.isFinite(reference.q8.tipUy)).toBe(true);
    const exportMode = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env?.CIVIL_COOK_CALCULIX_EXPORT;
    if (exportMode === "1") {
      console.info("CIVIL_COOK_CALCULIX_CPS8_REFERENCE_JSON=" + JSON.stringify(reference));
    }
  }, 180_000);
});
