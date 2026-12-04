import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import {
  NAFEMS_P07_IC5_INNER_RADIUS_M,
  NAFEMS_P07_IC5_OUTER_RADIUS_M
} from "./q4-nafems-p07-ic5";

export const NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA = 53.2e6;
export const NAFEMS_P07_IC6_FULL_POINT_LOAD_N = 5e6;
export const NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N = NAFEMS_P07_IC6_FULL_POINT_LOAD_N;

/**
 * Full-ring representation of P07 IC6's one-eighth periodic point-load pattern.
 * Eight equally spaced radial loads reproduce the sector symmetry without
 * imposing oblique roller constraints in the Cartesian Q4 support contract.
 */
export function createNafemsP07Ic6Model(
  radialDivisions: number,
  angularDivisionsPerEighth: number
): PlaneStressQ4Model {
  if (!Number.isSafeInteger(radialDivisions) || radialDivisions < 1 || radialDivisions > 32
    || !Number.isSafeInteger(angularDivisionsPerEighth)
    || angularDivisionsPerEighth < 1 || angularDivisionsPerEighth > 32) {
    throw new Error("NAFEMS P07 IC6 mesh requires 1..32 radial and 1..32 angular-per-eighth divisions.");
  }
  const materialId = "nafems-p07-ic6-steel";
  const totalAngularDivisions = 8 * angularDivisionsPerEighth;
  const nodes = [];
  for (let j = 0; j < totalAngularDivisions; j++) {
    const theta = 2 * Math.PI * j / totalAngularDivisions;
    for (let i = 0; i <= radialDivisions; i++) {
      const radius = NAFEMS_P07_IC5_INNER_RADIUS_M
        + (NAFEMS_P07_IC5_OUTER_RADIUS_M - NAFEMS_P07_IC5_INNER_RADIUS_M) * i / radialDivisions;
      nodes.push({
        id: `IC6_N_${j}_${i}`,
        x: radius * Math.cos(theta),
        y: radius * Math.sin(theta)
      });
    }
  }
  const nodeId = (j: number, i: number) => `IC6_N_${j % totalAngularDivisions}_${i}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < totalAngularDivisions; j++) {
    for (let i = 0; i < radialDivisions; i++) {
      elements.push({
        id: `IC6_E_${j}_${i}`,
        nodes: [
          nodeId(j, i),
          nodeId(j, i + 1),
          nodeId(j + 1, i + 1),
          nodeId(j + 1, i)
        ],
        material: materialId
      });
    }
  }
  const supports: PlaneStressQ4Model["supports"] = [
    { node: nodeId(0, 0), ux: null, uy: 0 },
    { node: nodeId(totalAngularDivisions / 4, 0), ux: 0, uy: null },
    { node: nodeId(totalAngularDivisions / 2, 0), ux: null, uy: 0 }
  ];
  const loads = Array.from({ length: 8 }, (_, sector) => {
    const j = sector * angularDivisionsPerEighth + angularDivisionsPerEighth / 2;
    const theta = 2 * Math.PI * j / totalAngularDivisions;
    const node = nodeId(j, radialDivisions);
    return {
      node,
      fx: -NAFEMS_P07_IC6_FULL_POINT_LOAD_N * Math.cos(theta),
      fy: -NAFEMS_P07_IC6_FULL_POINT_LOAD_N * Math.sin(theta)
    };
  });

  return {
    nodes,
    elements,
    materials: [{ id: materialId, E: 210e9, nu: 0.3, thickness: 1 }],
    loads,
    supports,
    edgeTractions: [],
    bodyForces: []
  };
}

export type NafemsP07Ic6Row = {
  radialDivisions: number;
  angularDivisionsPerEighth: number;
  totalAngularDivisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceHoopStressMPa: number;
  recoveredSignedSigmaYYMPa: number;
  recoveredHoopStressMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  recoveryContributionCount: number;
  recoveryShearSpreadMPa: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  solverMethod: string;
  iterations: number;
};

export function runNafemsP07Ic6Study(
  meshDivisions: Array<{ radial: number; angularPerEighth: number }> = [
    { radial: 1, angularPerEighth: 4 },
    { radial: 2, angularPerEighth: 8 },
    { radial: 4, angularPerEighth: 16 },
    { radial: 8, angularPerEighth: 32 }
  ]
): NafemsP07Ic6Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((mesh, index) => !mesh
      || !Number.isSafeInteger(mesh.radial) || mesh.radial < 1 || mesh.radial > 32
      || !Number.isSafeInteger(mesh.angularPerEighth)
      || mesh.angularPerEighth < 1 || mesh.angularPerEighth > 32
      || (index > 0 && (mesh.radial <= meshDivisions[index - 1].radial
        || mesh.angularPerEighth <= meshDivisions[index - 1].angularPerEighth)))) {
    throw new Error("NAFEMS P07 IC6 study requires strictly increasing valid radial/angular-per-eighth mesh pairs.");
  }

  return meshDivisions.map(mesh => {
    const model = createNafemsP07Ic6Model(mesh.radial, mesh.angularPerEighth);
    const totalDofs = 2 * model.nodes.length;
    const useDirect = totalDofs <= 2000;
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: useDirect ? "sparse-direct" : "pcg",
      ...(useDirect ? { ordering: "rcm" as const } : { preconditioner: "ichol0" as const }),
      tolerance: 1e-10,
      maxIterations: 20_000
    });
    const target = model.nodes.find(node =>
      Math.abs(node.x - NAFEMS_P07_IC5_INNER_RADIUS_M) <= 1e-10 && Math.abs(node.y) <= 1e-10
    );
    if (!target) throw new Error("NAFEMS P07 IC6 target point D=(10,0) is missing from the full-ring mesh.");
    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const contributions = recovered.contributions.filter(item => item.nodeId === target.id);
    if (contributions.length !== 2) {
      throw new Error("NAFEMS P07 IC6 target point D must have two adjacent Q4 element contributions.");
    }
    const shearValues = contributions.map(item => item.elementState.stress.sy);
    const signedStressPa = shearValues.reduce((sum, value) => sum + value, 0) / shearValues.length;
    const magnitudePa = Math.abs(signedStressPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA)
      / NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC6 must have a nonzero applied-force reference.");
    }

    return {
      radialDivisions: mesh.radial,
      angularDivisionsPerEighth: mesh.angularPerEighth,
      totalAngularDivisions: 8 * mesh.angularPerEighth,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceHoopStressMPa: NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA / 1e6,
      recoveredSignedSigmaYYMPa: signedStressPa / 1e6,
      recoveredHoopStressMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      recoveryContributionCount: contributions.length,
      recoveryShearSpreadMPa: (Math.max(...shearValues) - Math.min(...shearValues)) / 1e6,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations
    };
  });
}
