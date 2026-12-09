import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2D } from "../plane-stress-q4";

const youngsModulus = 210e9;
const poissonRatio = 0.3;
const thickness = 0.02;
const length = 2;
const height = 0.5;
const divisionsX = 4;
const divisionsY = 2;
const tipLoad = 1000;

const nodes = Array.from({ length: (divisionsX + 1) * (divisionsY + 1) }, (_, index) => {
  const i = index % (divisionsX + 1);
  const j = Math.floor(index / (divisionsX + 1));
  return {
    id: `n${index + 1}`,
    x: length * i / divisionsX,
    y: height * j / divisionsY
  };
});
const nodeId = (i: number, j: number) => `n${j * (divisionsX + 1) + i + 1}`;
const elements = Array.from({ length: divisionsX * divisionsY }, (_, index) => {
  const i = index % divisionsX;
  const j = Math.floor(index / divisionsX);
  return {
    id: `Q${index + 1}`,
    nodes: [
      nodeId(i, j),
      nodeId(i + 1, j),
      nodeId(i + 1, j + 1),
      nodeId(i, j + 1)
    ] as [string, string, string, string],
    material: "steel"
  };
});
const rightEdgeNodes = Array.from({ length: divisionsY + 1 }, (_, j) => nodeId(divisionsX, j));
const tributaryWeights = Array.from(
  { length: divisionsY + 1 },
  (_, j) => j === 0 || j === divisionsY ? 1 / (2 * divisionsY) : 1 / divisionsY
);
const model: PlaneStressQ4Model = {
  nodes,
  materials: [{ id: "steel", E: youngsModulus, nu: poissonRatio, thickness }],
  elements,
  loads: rightEdgeNodes.map((node, index) => ({
    node,
    fx: 0,
    fy: -tipLoad * tributaryWeights[index]
  })),
  supports: Array.from({ length: divisionsY + 1 }, (_, j) => ({
    node: nodeId(0, j),
    ux: 0,
    uy: 0
  }))
};

describe("Civil Q4 / CalculiX CPS4 nonuniform cantilever bending", () => {
  it("emits a matched 4x2 cantilever model with nonuniform Gauss-point stress", () => {
    const result = solveQ4_2D(model, "plane-stress");
    const integrationPoints = elements.flatMap(element =>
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

    expect(integrationPoints).toHaveLength(4 * elements.length);
    expect(result.forceBalance.resultant).toBeLessThan(1e-5);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-5);
    expect(result.freeDofResidual).toBeLessThan(1e-4);
    expect(Math.max(...nodes.map(node => Math.abs(result.displacement[node.id].uy)))).toBeGreaterThan(0);
    const sigmaX = integrationPoints.map(point => point.stress.xx);
    console.log("CANTILEVER_GAUSS_SIGMA_X=" + JSON.stringify(sigmaX));
    expect(sigmaX.every(Number.isFinite)).toBe(true);
    expect(Math.max(...sigmaX) - Math.min(...sigmaX)).toBeGreaterThan(1e4);
    expect(Math.min(sigmaX)).toBeLessThan(0);
    expect(Math.max(sigmaX)).toBeGreaterThan(0);

    const strainEnergyJ = integrationPoints.reduce((sum, point) =>
      sum + 0.5 * (
        point.stress.xx * point.strain.xx
        + point.stress.yy * point.strain.yy
        + point.stress.xy * point.strain.gammaXY
      ) * point.determinantJ * thickness, 0);

    const reference = {
      case: "4x2 regular cantilever bending with nonuniform stress",
      elementType: "Q4 standard fully integrated 2x2 Gauss / CalculiX CPS4",
      units: "SI",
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
      analytical: {
        totalTipLoadN: tipLoad,
        expectedRootMomentNm: tipLoad * length,
        note: "The vertical end load is distributed consistently to the three right-edge nodes using tributary weights."
      }
    };

    console.log("CIVIL_Q4_CALCULIX_REFERENCE_JSON=" + JSON.stringify(reference));
  });
});
