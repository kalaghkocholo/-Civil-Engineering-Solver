import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2D } from "../plane-stress-q4";

const youngsModulus = 210e9;
const poissonRatio = 0.3;
const thickness = 0.01;
const length = 1;
const height = 1;
const appliedStress = 1e6;
const divisions = 2;
const appliedEdgeForce = appliedStress * thickness * height;
const epsilonX = appliedStress / youngsModulus;
const epsilonY = -poissonRatio * appliedStress / youngsModulus;

const nodes = Array.from({ length: (divisions + 1) ** 2 }, (_, index) => {
  const i = index % (divisions + 1);
  const j = Math.floor(index / (divisions + 1));
  return { id: `n${index + 1}`, x: length * i / divisions, y: height * j / divisions };
});
const nodeId = (i: number, j: number) => `n${j * (divisions + 1) + i + 1}`;
const elements = Array.from({ length: divisions * divisions }, (_, index) => {
  const i = index % divisions;
  const j = Math.floor(index / divisions);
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
const rightEdgeNodes = Array.from({ length: divisions + 1 }, (_, j) => nodeId(divisions, j));
const model: PlaneStressQ4Model = {
  nodes,
  materials: [{ id: "steel", E: youngsModulus, nu: poissonRatio, thickness }],
  elements,
  loads: rightEdgeNodes.map((node, index) => ({
    node,
    fx: appliedEdgeForce * (index === 0 || index === divisions ? 1 : 2) / (2 * divisions),
    fy: 0
  })),
  supports: [
    ...Array.from({ length: divisions + 1 }, (_, j) => ({
      node: nodeId(0, j), ux: 0, uy: j === 0 ? 0 : null
    }))
  ]
};

describe("Civil multi-element Q4 / CalculiX CPS4 matched plane-stress patch", () => {
  it("reproduces the exact affine uniaxial field and emits a shared 2x2 CPS4 reference model", () => {
    const result = solveQ4_2D(model, "plane-stress");
    const expectedEnergy = 0.5 * appliedStress * epsilonX * length * height * thickness;

    for (const node of nodes) {
      expect(result.displacement[node.id].ux).toBeCloseTo(epsilonX * node.x, 11);
      expect(result.displacement[node.id].uy).toBeCloseTo(epsilonY * node.y, 11);
    }
    for (const support of model.supports) {
      expect(result.displacement[support.node].ux).toBeCloseTo(support.ux ?? 0, 12);
      if (support.uy !== null) expect(result.displacement[support.node].uy).toBeCloseTo(support.uy, 12);
    }
    expect(result.forceBalance.resultant).toBeLessThan(1e-6);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-6);
    expect(result.freeDofResidual).toBeLessThan(1e-5);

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
    for (const point of integrationPoints) {
      expect(point.stress.xx).toBeCloseTo(appliedStress, 4);
      expect(point.stress.yy).toBeCloseTo(0, 4);
      expect(point.stress.zz).toBeCloseTo(0, 4);
      expect(point.stress.xy).toBeCloseTo(0, 4);
      expect(point.strain.xx).toBeCloseTo(epsilonX, 11);
      expect(point.strain.yy).toBeCloseTo(epsilonY, 11);
      expect(point.strain.gammaXY).toBeCloseTo(0, 11);
      expect(point.determinantJ).toBeCloseTo(length * height / (4 * divisions ** 2), 12);
    }

    const strainEnergyJ = integrationPoints.reduce((sum, point) =>
      sum + 0.5 * (
        point.stress.xx * point.strain.xx
        + point.stress.yy * point.strain.yy
        + point.stress.xy * point.strain.gammaXY
      ) * point.determinantJ * thickness, 0);
    expect(strainEnergyJ).toBeCloseTo(expectedEnergy, 11);

    const reference = {
      case: "2x2 regular multi-element uniaxial plane-stress patch",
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
        sigmaXXPa: appliedStress,
        sigmaYYPa: 0,
        tauXYPa: 0,
        epsilonXX: epsilonX,
        epsilonYY: epsilonY,
        gammaXY: 0,
        strainEnergyJ: expectedEnergy
      }
    };

    console.log("CIVIL_Q4_CALCULIX_REFERENCE_JSON=" + JSON.stringify(reference));
  });
});
