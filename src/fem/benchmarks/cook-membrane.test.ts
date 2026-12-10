import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2D } from "../plane-stress-q4";

const youngsModulus = 1;
const poissonRatio = 1 / 3;
const thickness = 1;
const span = 48;
const leftBottomHeight = 0;
const leftTopHeight = 44;
const rightBottomHeight = 44;
const rightTopHeight = 60;
const rightEdgeHeight = rightTopHeight - rightBottomHeight;
const edgeTractionY = 1 / 16;
const totalEdgeForce = 1;
const referenceUyAtQ = 23.9642;
const referenceStrainEnergy = 12.015;
const meshDivisions = [2, 4, 8, 10] as const;

function buildCookMesh(divisions: number): {
  model: PlaneStressQ4Model;
  targetNodeId: string;
  signedElementAreas: number[];
} {
  const nodeId = (i: number, j: number) => "n" + (j * (divisions + 1) + i + 1);
  const nodes = Array.from({ length: (divisions + 1) ** 2 }, (_, index) => {
    const i = index % (divisions + 1);
    const j = Math.floor(index / (divisions + 1));
    const s = i / divisions;
    const r = j / divisions;
    const x = span * s;
    const bottomY = leftBottomHeight + s * (rightBottomHeight - leftBottomHeight);
    const topY = leftTopHeight + s * (rightTopHeight - leftTopHeight);
    return {
      id: "n" + (index + 1),
      x,
      y: bottomY + r * (topY - bottomY)
    };
  });

  const elements = Array.from({ length: divisions * divisions }, (_, index) => {
    const i = index % divisions;
    const j = Math.floor(index / divisions);
    return {
      id: "C" + divisions + "_" + (index + 1),
      nodes: [
        nodeId(i, j),
        nodeId(i + 1, j),
        nodeId(i + 1, j + 1),
        nodeId(i, j + 1)
      ] as [string, string, string, string],
      material: "cook"
    };
  });

  const rightEdgeLoads = Array.from({ length: divisions + 1 }, (_, j) => ({
    node: nodeId(divisions, j),
    fx: 0,
    fy: edgeTractionY * (rightEdgeHeight / divisions) *
      (j === 0 || j === divisions ? 0.5 : 1)
  }));
  const model: PlaneStressQ4Model = {
    nodes,
    materials: [{ id: "cook", E: youngsModulus, nu: poissonRatio, thickness }],
    elements,
    loads: rightEdgeLoads,
    supports: Array.from({ length: divisions + 1 }, (_, j) => ({
      node: nodeId(0, j),
      ux: 0,
      uy: 0
    }))
  };

  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const signedElementAreas = elements.map(element => {
    const points = element.nodes.map(id => nodeById.get(id)!);
    return 0.5 * points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + point.x * next.y - next.x * point.y;
    }, 0);
  });

  return {
    model,
    targetNodeId: nodeId(divisions, divisions / 2),
    signedElementAreas
  };
}

describe("Cook's membrane — standard Q4 plane-stress baseline", () => {
  it("preserves the benchmark geometry, load resultant, CCW mesh and independent Gauss-point references", () => {
    const convergence: Array<{ divisions: number; uyAtQ: number }> = [];

    for (const divisions of meshDivisions) {
      const { model, targetNodeId, signedElementAreas } = buildCookMesh(divisions);
      const result = solveQ4_2D(model, "plane-stress");
      const integrationPoints = model.elements.flatMap(element =>
        result.elements[element.id].integrationPoints.map(point => ({
          elementId: element.id,
          xi: point.xi,
          eta: point.eta,
          determinantJ: point.determinantJ,
          stress: {
            xx: point.stress.sx,
            yy: point.stress.sy,
            zz: point.stress.sz,
            xy: point.stress.txy
          },
          strain: {
            xx: point.strain.ex,
            yy: point.strain.ey,
            gammaXY: point.strain.gammaXY
          }
        }))
      );
      const strainEnergyJ = integrationPoints.reduce((sum, point) =>
        sum + 0.5 * (
          point.stress.xx * point.strain.xx
          + point.stress.yy * point.strain.yy
          + point.stress.xy * point.strain.gammaXY
        ) * point.determinantJ * thickness, 0);
      const targetNode = model.nodes.find(node => node.id === targetNodeId)!;
      const uyAtQ = result.displacement[targetNodeId].uy;
      const totalFy = model.loads.reduce((sum, load) => sum + load.fy, 0);

      expect(model.nodes).toHaveLength((divisions + 1) ** 2);
      expect(model.elements).toHaveLength(divisions ** 2);
      expect(model.loads).toHaveLength(divisions + 1);
      expect(model.supports).toHaveLength(divisions + 1);
      expect(totalFy).toBeCloseTo(totalEdgeForce, 12);
      expect(targetNode.x).toBeCloseTo(48, 12);
      expect(targetNode.y).toBeCloseTo(52, 12);
      expect(signedElementAreas.every(area => Number.isFinite(area) && area > 0)).toBe(true);
      expect(integrationPoints).toHaveLength(4 * divisions ** 2);
      expect(integrationPoints.every(point =>
        Number.isFinite(point.stress.xx)
        && Number.isFinite(point.stress.yy)
        && Number.isFinite(point.stress.xy)
        && Number.isFinite(point.strain.xx)
        && Number.isFinite(point.strain.yy)
        && Number.isFinite(point.strain.gammaXY)
      )).toBe(true);
      expect(uyAtQ).toBeGreaterThan(0);
      expect(strainEnergyJ).toBeGreaterThan(0);
      expect(result.forceBalance.resultant).toBeLessThan(1e-8);
      expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-8);
      expect(result.freeDofResidual).toBeLessThan(1e-7);

      if (convergence.length > 0) {
        expect(uyAtQ).toBeGreaterThan(convergence[convergence.length - 1].uyAtQ);
      }
      convergence.push({ divisions, uyAtQ });

      const reference = {
        case: "Cook's membrane " + divisions + "x" + divisions + " standard Q4",
        elementType: "Q4 standard fully integrated 2x2 Gauss / OpenSees FourNodeQuad",
        units: "consistent SI representation of the normalized benchmark (m, Pa, N)",
        mesh: {
          divisions,
          nodeCount: model.nodes.length,
          elementCount: model.elements.length,
          totalNodalDof: 2 * model.nodes.length,
          targetNodeId
        },
        benchmark: {
          geometry: [[0, 0], [48, 44], [48, 60], [0, 44]],
          youngsModulus,
          poissonRatio,
          thickness,
          rightEdgeTractionY: edgeTractionY,
          totalRightEdgeForceY: totalEdgeForce,
          targetPoint: { x: 48, y: 52 },
          referenceUyAtQ,
          referenceStrainEnergy
        },
        model,
        results: {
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
          gaussPoints: integrationPoints,
          strainEnergyJ,
          forceBalance: result.forceBalance,
          momentBalance: result.momentBalance
        },
        targetResult: {
          nodeId: targetNodeId,
          x: targetNode.x,
          y: targetNode.y,
          uy: uyAtQ,
          relativeDifferenceFromLiterature: Math.abs(uyAtQ - referenceUyAtQ) / referenceUyAtQ
        },
        note: "The literature target is a converged numerical reference, not a closed-form analytical solution."
      };

      console.log("CIVIL_Q4_COOK_REFERENCE_JSON=" + JSON.stringify(reference));
    }

    expect(convergence).toHaveLength(meshDivisions.length);
    expect(convergence[convergence.length - 1].uyAtQ).toBeLessThan(referenceUyAtQ);
  });
});
