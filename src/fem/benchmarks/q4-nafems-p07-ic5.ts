import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

export const NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA = 1150e6;
export const NAFEMS_P07_IC5_OUTER_PRESSURE_PA = 100e6;
export const NAFEMS_P07_IC5_INNER_RADIUS_M = 10;
export const NAFEMS_P07_IC5_OUTER_RADIUS_M = 11;
export const NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA =
  2 * NAFEMS_P07_IC5_OUTER_PRESSURE_PA * NAFEMS_P07_IC5_OUTER_RADIUS_M ** 2
  / (NAFEMS_P07_IC5_OUTER_RADIUS_M ** 2 - NAFEMS_P07_IC5_INNER_RADIUS_M ** 2);

/**
 * P07 IC5: quarter-annulus circular membrane under inward outer-arc pressure.
 * The outer-arc pressure is represented by constant chord-normal tractions.
 * For a circular arc segment, this gives the exact consistent nodal resultant
 * for uniform pressure; the polygonal geometry converges under angular refinement.
 */
export function createNafemsP07Ic5Model(
  radialDivisions: number,
  angularDivisions: number
): PlaneStressQ4Model {
  if (!Number.isSafeInteger(radialDivisions) || radialDivisions < 1 || radialDivisions > 32
    || !Number.isSafeInteger(angularDivisions) || angularDivisions < 2 || angularDivisions > 256) {
    throw new Error("NAFEMS P07 IC5 mesh requires 1..32 radial and 2..256 angular divisions.");
  }
  const materialId = "nafems-p07-ic5-steel";
  const nodes = [];
  for (let j = 0; j <= angularDivisions; j++) {
    const theta = (Math.PI / 2) * j / angularDivisions;
    for (let i = 0; i <= radialDivisions; i++) {
      const radius = NAFEMS_P07_IC5_INNER_RADIUS_M
        + (NAFEMS_P07_IC5_OUTER_RADIUS_M - NAFEMS_P07_IC5_INNER_RADIUS_M) * i / radialDivisions;
      nodes.push({
        id: `IC5_N_${j}_${i}`,
        x: radius * Math.cos(theta),
        y: radius * Math.sin(theta)
      });
    }
  }
  const nodeId = (j: number, i: number) => `IC5_N_${j}_${i}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < angularDivisions; j++) {
    for (let i = 0; i < radialDivisions; i++) {
      elements.push({
        id: `IC5_E_${j}_${i}`,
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
  const supports: PlaneStressQ4Model["supports"] = [];
  for (let i = 0; i <= radialDivisions; i++) {
    supports.push({ node: nodeId(0, i), ux: null, uy: 0 });
    supports.push({ node: nodeId(angularDivisions, i), ux: 0, uy: null });
  }
  const edgeTractions: NonNullable<PlaneStressQ4Model["edgeTractions"]> = [];
  for (let j = 0; j < angularDivisions; j++) {
    const thetaMid = (Math.PI / 2) * (j + 0.5) / angularDivisions;
    edgeTractions.push({
      id: `outer-pressure-${j}`,
      element: `IC5_E_${j}_${radialDivisions - 1}`,
      edge: 1,
      tx: -NAFEMS_P07_IC5_OUTER_PRESSURE_PA * Math.cos(thetaMid),
      ty: -NAFEMS_P07_IC5_OUTER_PRESSURE_PA * Math.sin(thetaMid)
    });
  }
  return {
    nodes,
    elements,
    materials: [{ id: materialId, E: 210e9, nu: 0.3, thickness: 1 }],
    loads: [],
    supports,
    edgeTractions,
    bodyForces: []
  };
}

export type NafemsP07Ic5Row = {
  radialDivisions: number;
  angularDivisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceHoopStressMPa: number;
  analyticHoopStressMPa: number;
  recoveredSignedSigmaYYMPa: number;
  recoveredHoopStressMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  relativeAnalyticStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  solverMethod: string;
  iterations: number;
};

export function runNafemsP07Ic5Study(
  meshDivisions: Array<{ radial: number; angular: number }> = [
    { radial: 2, angular: 16 },
    { radial: 4, angular: 32 },
    { radial: 8, angular: 64 },
    { radial: 16, angular: 128 }
  ]
): NafemsP07Ic5Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((mesh, index) => !mesh
      || !Number.isSafeInteger(mesh.radial) || mesh.radial < 1 || mesh.radial > 32
      || !Number.isSafeInteger(mesh.angular) || mesh.angular < 2 || mesh.angular > 256
      || (index > 0 && (mesh.radial <= meshDivisions[index - 1].radial
        || mesh.angular <= meshDivisions[index - 1].angular)))) {
    throw new Error("NAFEMS P07 IC5 study requires strictly increasing valid radial/angular mesh pairs.");
  }

  return meshDivisions.map(mesh => {
    const model = createNafemsP07Ic5Model(mesh.radial, mesh.angular);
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
    if (!target) throw new Error("NAFEMS P07 IC5 target point D=(10,0) is missing from the mesh.");
    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const contributions = recovered.contributions.filter(item => item.nodeId === target.id);
    if (contributions.length !== 1) {
      throw new Error("NAFEMS P07 IC5 target point D must have one Q4 element-side stress contribution.");
    }
    const signedStressPa = contributions[0].averagedState.stress.sy;
    const magnitudePa = Math.abs(signedStressPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA)
      / NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC5 must have a nonzero applied-force reference.");
    }

    return {
      radialDivisions: mesh.radial,
      angularDivisions: mesh.angular,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceHoopStressMPa: NAFEMS_P07_IC5_REFERENCE_HOOP_STRESS_PA / 1e6,
      analyticHoopStressMPa: NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA / 1e6,
      recoveredSignedSigmaYYMPa: signedStressPa / 1e6,
      recoveredHoopStressMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      relativeAnalyticStressErrorPercent: 100 * Math.abs(magnitudePa - NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA)
        / NAFEMS_P07_IC5_ANALYTIC_HOOP_STRESS_PA,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations
    };
  });
}
