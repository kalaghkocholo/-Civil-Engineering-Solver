import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import {
  createNafemsP07Ic5Model,
  NAFEMS_P07_IC5_INNER_RADIUS_M,
  NAFEMS_P07_IC5_OUTER_RADIUS_M
} from "./q4-nafems-p07-ic5";

export const NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA = 53.2e6;
export const NAFEMS_P07_IC6_FULL_POINT_LOAD_N = 5e6;
/** The point lies on a quarter-model symmetry cut; half the full-model load is assigned to this sector. */
export const NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N = NAFEMS_P07_IC6_FULL_POINT_LOAD_N / 2;

/**
 * P07 IC6: quarter-annulus circular membrane with a radially inward point load
 * at outer-arc point B=(0,11). The target is SYY at D=(10,0).
 */
export function createNafemsP07Ic6Model(
  radialDivisions: number,
  angularDivisions: number
): PlaneStressQ4Model {
  const base = createNafemsP07Ic5Model(radialDivisions, angularDivisions);
  const pointB = base.nodes.find(node =>
    Math.abs(node.x) <= 1e-10 && Math.abs(node.y - NAFEMS_P07_IC5_OUTER_RADIUS_M) <= 1e-10
  );
  if (!pointB) throw new Error("NAFEMS P07 IC6 point B on the outer arc is missing from the mesh.");
  return {
    ...base,
    edgeTractions: [],
    loads: [{ node: pointB.id, fx: 0, fy: -NAFEMS_P07_IC6_RADIAL_POINT_LOAD_N }]
  };
}

export type NafemsP07Ic6Row = {
  radialDivisions: number;
  angularDivisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceHoopStressMPa: number;
  recoveredSignedSigmaYYMPa: number;
  recoveredHoopStressMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  solverMethod: string;
  iterations: number;
};

export function runNafemsP07Ic6Study(
  meshDivisions: Array<{ radial: number; angular: number }> = [
    { radial: 2, angular: 16 },
    { radial: 4, angular: 32 },
    { radial: 8, angular: 64 },
    { radial: 16, angular: 128 }
  ]
): NafemsP07Ic6Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((mesh, index) => !mesh
      || !Number.isSafeInteger(mesh.radial) || mesh.radial < 1 || mesh.radial > 32
      || !Number.isSafeInteger(mesh.angular) || mesh.angular < 2 || mesh.angular > 256
      || (index > 0 && (mesh.radial <= meshDivisions[index - 1].radial
        || mesh.angular <= meshDivisions[index - 1].angular)))) {
    throw new Error("NAFEMS P07 IC6 study requires strictly increasing valid radial/angular mesh pairs.");
  }

  return meshDivisions.map(mesh => {
    const model = createNafemsP07Ic6Model(mesh.radial, mesh.angular);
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
    if (!target) throw new Error("NAFEMS P07 IC6 target point D=(10,0) is missing from the mesh.");
    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const contributions = recovered.contributions.filter(item => item.nodeId === target.id);
    if (contributions.length !== 1) {
      throw new Error("NAFEMS P07 IC6 target point D must have one Q4 element-side stress contribution.");
    }
    const signedStressPa = contributions[0].averagedState.stress.sy;
    const magnitudePa = Math.abs(signedStressPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA)
      / NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC6 must have a nonzero applied-force reference.");
    }

    return {
      radialDivisions: mesh.radial,
      angularDivisions: mesh.angular,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceHoopStressMPa: NAFEMS_P07_IC6_REFERENCE_HOOP_STRESS_PA / 1e6,
      recoveredSignedSigmaYYMPa: signedStressPa / 1e6,
      recoveredHoopStressMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations
    };
  });
}
