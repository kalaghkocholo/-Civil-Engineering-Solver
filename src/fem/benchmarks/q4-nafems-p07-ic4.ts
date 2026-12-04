import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { createNafemsP07TaperedMembraneModel } from "./q4-nafems-p07-ic1";

export const NAFEMS_P07_IC4_REFERENCE_SHEAR_PA = 0.2e6;
export const NAFEMS_P07_IC4_DENSITY_KG_M3 = 7000;
export const NAFEMS_P07_IC4_GRAVITY_M_S2 = 9.81;
export const NAFEMS_P07_IC4_BODY_FORCE_N_M3 =
  NAFEMS_P07_IC4_DENSITY_KG_M3 * NAFEMS_P07_IC4_GRAVITY_M_S2;

/**
 * P07 IC4: tapered membrane/cantilever under in-plane gravity in global Y.
 * This is not the transverse-Z tapered plate gravity case (P07 IC11).
 */
export function createNafemsP07Ic4Model(divisions: number): PlaneStressQ4Model {
  const base = createNafemsP07TaperedMembraneModel(divisions, "nafems-p07-ic4-steel");
  const supports: PlaneStressQ4Model["supports"] = base.nodes
    .filter(node => Math.abs(node.x) <= 1e-12)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const bodyForces: NonNullable<PlaneStressQ4Model["bodyForces"]> = base.elements.map(element => ({
    id: `gravity-y-${element.id}`,
    element: element.id,
    bx: 0,
    by: -NAFEMS_P07_IC4_BODY_FORCE_N_M3
  }));
  return { ...base, supports, bodyForces };
}

export type NafemsP07Ic4Row = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceShearMPa: number;
  recoveredSignedShearMPa: number;
  recoveredShearMagnitudeMPa: number;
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

export function runNafemsP07Ic4Study(
  meshDivisions: number[] = [2, 4, 8, 16, 32, 64]
): NafemsP07Ic4Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 64 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("NAFEMS P07 IC4 study requires strictly increasing even mesh levels from 2 through 64.");
  }

  return meshDivisions.map(divisions => {
    const model = createNafemsP07Ic4Model(divisions);
    const useDirect = divisions <= 16;
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: useDirect ? "sparse-direct" : "pcg",
      ...(useDirect ? { ordering: "rcm" as const } : { preconditioner: "ichol0" as const }),
      tolerance: 1e-10,
      maxIterations: 20_000
    });
    const target = model.nodes.find(node => Math.abs(node.x) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    if (!target) throw new Error("NAFEMS P07 IC4 target point B=(0,2) is missing from the mesh.");
    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const contributions = recovered.contributions.filter(item => item.nodeId === target.id);
    if (contributions.length !== 2) {
      throw new Error("NAFEMS P07 IC4 target point must have two Q4 element stress contributions.");
    }
    const signedShearPa = contributions.reduce((sum, item) => sum + item.elementState.stress.txy, 0)
      / contributions.length;
    const shearValues = contributions.map(item => item.elementState.stress.txy);
    const spreadPa = Math.max(...shearValues) - Math.min(...shearValues);
    const magnitudePa = Math.abs(signedShearPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC4_REFERENCE_SHEAR_PA)
      / NAFEMS_P07_IC4_REFERENCE_SHEAR_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC4 must have a nonzero applied-force reference.");
    }

    return {
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceShearMPa: NAFEMS_P07_IC4_REFERENCE_SHEAR_PA / 1e6,
      recoveredSignedShearMPa: signedShearPa / 1e6,
      recoveredShearMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      recoveryContributionCount: contributions.length,
      recoveryShearSpreadMPa: spreadPa / 1e6,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations
    };
  });
}
