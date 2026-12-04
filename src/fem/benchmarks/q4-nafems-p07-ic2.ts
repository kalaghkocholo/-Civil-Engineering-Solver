import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { createNafemsP07TaperedMembraneModel } from "./q4-nafems-p07-ic1";

export const NAFEMS_P07_IC2_REFERENCE_STRESS_PA = 0.247e6;
export const NAFEMS_P07_IC2_DENSITY_KG_M3 = 7000;
export const NAFEMS_P07_IC2_GRAVITY_M_S2 = 9.81;
export const NAFEMS_P07_IC2_BODY_FORCE_N_M3 =
  NAFEMS_P07_IC2_DENSITY_KG_M3 * NAFEMS_P07_IC2_GRAVITY_M_S2;

/**
 * NAFEMS P07 Volume 1, Test IC2: tapered plane-stress membrane under
 * uniform inertia/gravity acceleration in global +X.
 *
 * Shared geometry and supports with IC1; density=7000 kg/m3,
 * gX=9.81 m/s2, E=210 GPa, nu=0.3 and thickness=0.1 m.
 * Target sigma_xx at B=(0,2) m is 0.247 MPa.
 */
export function createNafemsP07Ic2Model(divisions: number): PlaneStressQ4Model {
  const base = createNafemsP07TaperedMembraneModel(divisions, "nafems-p07-ic2-steel");
  return {
    ...base,
    bodyForces: base.elements.map((element, index) => ({
      id: `gravity-x-${index + 1}`,
      element: element.id,
      bx: NAFEMS_P07_IC2_BODY_FORCE_N_M3,
      by: 0
    }))
  };
}

export type NafemsP07Ic2Row = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceStressMPa: number;
  recoveredStressMPa: number;
  relativeStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  solverMethod: string;
  iterations: number;
  stressRecoveryMethod: string;
  comparisonBand: "within-1-percent" | "within-5-percent" | "outside-5-percent";
};

/**
 * The 64x64 level uses PCG because a direct factorization would exceed the
 * configured sparse-direct DOF envelope. Coarser levels use sparse Cholesky.
 * Point stress uses the same documented Gauss extrapolation and nodal
 * averaging convention as P07 IC1.
 */
export function runNafemsP07Ic2Study(
  meshDivisions: number[] = [2, 4, 8, 16, 32, 64]
): NafemsP07Ic2Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 64 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("NAFEMS P07 IC2 study requires strictly increasing even mesh levels from 2 through 64.");
  }

  return meshDivisions.map(divisions => {
    const model = createNafemsP07Ic2Model(divisions);
    const useDirect = divisions <= 32;
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: useDirect ? "sparse-direct" : "pcg",
      ...(useDirect ? { ordering: "rcm" as const } : { preconditioner: "ichol0" as const }),
      tolerance: 1e-10,
      maxIterations: 20_000
    });
    const targetNode = model.nodes.find(node => Math.abs(node.x) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    if (!targetNode) throw new Error("NAFEMS P07 IC2 target point B=(0,2) is not present in the generated mesh.");

    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const pointContributions = recovered.contributions.filter(item => item.nodeId === targetNode.id);
    const regionIds = new Set(pointContributions.map(item => item.regionId));
    if (pointContributions.length === 0 || regionIds.size !== 1) {
      throw new Error("NAFEMS P07 IC2 target stress recovery is missing or split across material regions.");
    }
    const recoveredStressPa = pointContributions[0].averagedState.stress.sx;
    const relativeStressError = Math.abs(recoveredStressPa - NAFEMS_P07_IC2_REFERENCE_STRESS_PA)
      / NAFEMS_P07_IC2_REFERENCE_STRESS_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC2 must have a nonzero applied-force reference.");
    }

    return {
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceStressMPa: NAFEMS_P07_IC2_REFERENCE_STRESS_PA / 1e6,
      recoveredStressMPa: recoveredStressPa / 1e6,
      relativeStressErrorPercent: 100 * relativeStressError,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations,
      stressRecoveryMethod: recovered.method,
      comparisonBand: relativeStressError <= 0.01 ? "within-1-percent"
        : relativeStressError <= 0.05 ? "within-5-percent" : "outside-5-percent"
    };
  });
}
