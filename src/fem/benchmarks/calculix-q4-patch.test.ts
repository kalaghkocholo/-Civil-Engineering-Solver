import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2D } from "../plane-stress-q4";

const youngsModulus = 210e9;
const poissonRatio = 0.3;
const thickness = 0.01;
const length = 1;
const height = 1;
const appliedStress = 1e6;
const appliedNodalForce = appliedStress * thickness * height / 2;

const model: PlaneStressQ4Model = {
  nodes: [
    { id: "n1", x: 0, y: 0 },
    { id: "n2", x: length, y: 0 },
    { id: "n3", x: length, y: height },
    { id: "n4", x: 0, y: height }
  ],
  materials: [{
    id: "steel",
    E: youngsModulus,
    nu: poissonRatio,
    thickness
  }],
  elements: [{
    id: "Q1",
    nodes: ["n1", "n2", "n3", "n4"],
    material: "steel"
  }],
  loads: [
    { node: "n2", fx: appliedNodalForce, fy: 0 },
    { node: "n3", fx: appliedNodalForce, fy: 0 }
  ],
  supports: [
    { node: "n1", ux: 0, uy: 0 },
    { node: "n4", ux: 0, uy: null }
  ]
};

describe("Civil Q4 / CalculiX CPS4 matched plane-stress patch", () => {
  it("reproduces the exact uniaxial plane-stress field and emits the same model for CalculiX", () => {
    const result = solveQ4_2D(model, "plane-stress");
    const epsilonX = appliedStress / youngsModulus;
    const epsilonY = -poissonRatio * appliedStress / youngsModulus;
    const expectedEnergy = 0.5 * appliedStress * epsilonX * length * height * thickness;

    expect(result.displacement.n1.ux).toBeCloseTo(0, 12);
    expect(result.displacement.n1.uy).toBeCloseTo(0, 12);
    expect(result.displacement.n2.ux).toBeCloseTo(epsilonX * length, 12);
    expect(result.displacement.n2.uy).toBeCloseTo(0, 12);
    expect(result.displacement.n3.ux).toBeCloseTo(epsilonX * length, 12);
    expect(result.displacement.n3.uy).toBeCloseTo(epsilonY * height, 12);
    expect(result.displacement.n4.ux).toBeCloseTo(0, 12);
    expect(result.displacement.n4.uy).toBeCloseTo(epsilonY * height, 12);

    expect(result.reactions.n1.rx).toBeCloseTo(-appliedNodalForce, 6);
    expect(result.reactions.n4.rx).toBeCloseTo(-appliedNodalForce, 6);
    expect(result.reactions.n1.ry).toBeCloseTo(0, 6);
    expect(result.reactions.n4.ry).toBeCloseTo(0, 6);
    expect(result.forceBalance.resultant).toBeLessThan(1e-6);
    expect(Math.abs(result.momentBalance.residual)).toBeLessThan(1e-6);
    expect(result.freeDofResidual).toBeLessThan(1e-5);

    const integrationPoints = result.elements.Q1.integrationPoints.map(point => ({
      xi: point.xi,
      eta: point.eta,
      determinantJ: point.determinantJ,
      position: { x: point.x, y: point.y },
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
    }));
    expect(integrationPoints).toHaveLength(4);
    for (const point of integrationPoints) {
      expect(point.stress.xx).toBeCloseTo(appliedStress, 5);
      expect(point.stress.yy).toBeCloseTo(0, 5);
      expect(point.stress.zz).toBeCloseTo(0, 5);
      expect(point.stress.xy).toBeCloseTo(0, 5);
      expect(point.strain.xx).toBeCloseTo(epsilonX, 12);
      expect(point.strain.yy).toBeCloseTo(epsilonY, 12);
      expect(point.strain.gammaXY).toBeCloseTo(0, 12);
      expect(point.determinantJ).toBeCloseTo(0.25, 12);
    }

    const strainEnergyJ = integrationPoints.reduce((sum, point) =>
      sum + 0.5 * (
        point.stress.xx * point.strain.xx
        + point.stress.yy * point.strain.yy
        + point.stress.xy * point.strain.gammaXY
      ) * point.determinantJ * thickness, 0);
    expect(strainEnergyJ).toBeCloseTo(expectedEnergy, 12);

    const reference = {
      case: "one-element unit-square uniaxial plane-stress patch",
      elementType: "Q4 standard fully integrated 2x2 Gauss",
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

    const outputPath = process.env.CIVIL_Q4_CALCULIX_REFERENCE_PATH;
    if (outputPath) writeFileSync(outputPath, JSON.stringify(reference, null, 2) + "\n");
  });
});
