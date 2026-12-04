import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

export const NAFEMS_P07_IC1_REFERENCE_STRESS_PA = 61.3e6;
const MATERIAL_ID = "nafems-p07-ic1-steel";
const THICKNESS_M = 0.1;
const EDGE_TRACTION_PA = 100e6;

/**
 * NAFEMS Linear Static Benchmark P07, Volume 1, Test IC1:
 * tapered plane-stress membrane with a uniform horizontal end traction.
 *
 * Geometry: (0,0), (0,4), (4,3), (4,1) m.
 * Material: E=210 GPa, nu=0.3, thickness=0.1 m.
 * Right edge traction: 100 MPa (=10 MN/m line load through 0.1 m thickness).
 * Left edge: ux=0; point (0,2) m: uy=0.
 *
 * Even subdivisions are required so the target point B=(0,2) is a mesh node.
 */
export function createNafemsP07TaperedMembraneModel(
  divisions: number,
  materialId = "nafems-p07-tapered-membrane-steel"
): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 128 || divisions % 2 !== 0
    || !materialId.trim()) {
    throw new Error("NAFEMS P07 tapered membrane Q4 divisions must be an even integer from 2 through 128 and material ID must be non-empty.");
  }

  const material = { id: materialId, E: 210e9, nu: 0.3, thickness: THICKNESS_M };
  const nodeId = (i: number, j: number) => `N${j * (divisions + 1) + i + 1}`;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      const x = 4 * i / divisions;
      const bottom = x / 4;
      const top = 4 - x / 4;
      const y = bottom + (top - bottom) * j / divisions;
      nodes.push({ id: nodeId(i, j), x, y });
    }
  }

  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({
        id: `Q${j * divisions + i + 1}`,
        nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)],
        material: materialId
      });
    }
  }

  const supports: PlaneStressQ4Model["supports"] = nodes.flatMap(node => {
    const onLeftEdge = Math.abs(node.x) <= 1e-12;
    const atReferencePoint = onLeftEdge && Math.abs(node.y - 2) <= 1e-12;
    return onLeftEdge
      ? [{ node: node.id, ux: 0, uy: atReferencePoint ? 0 : null }]
      : [];
  });

  return { nodes, materials: [material], elements, loads: [], supports, edgeTractions: [], bodyForces: [] };
}

/** NAFEMS P07 IC1 model: the shared tapered mesh plus a 100 MPa right-edge traction. */
export function createNafemsP07Ic1Model(divisions: number): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 16 || divisions % 2 !== 0) {
    throw new Error("NAFEMS P07 IC1 Q4 divisions must be an even integer from 2 through 16.");
  }
  const base = createNafemsP07TaperedMembraneModel(divisions, MATERIAL_ID);
  const edgeTractions: NonNullable<PlaneStressQ4Model["edgeTractions"]> = [];
  for (let j = 0; j < divisions; j++) {
    const element = base.elements[j * divisions + divisions - 1];
    if (!element) throw new Error("NAFEMS P07 IC1 mesh generation failed to locate a loaded boundary element.");
    edgeTractions.push({
      id: `right-edge-traction-${j + 1}`,
      element: element.id,
      edge: 1,
      tx: EDGE_TRACTION_PA,
      ty: 0
    });
  }
  return { ...base, edgeTractions };
}

export type NafemsP07Ic1Row = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceStressMPa: number;
  recoveredStressMPa: number;
  absoluteStressErrorMPa: number;
  relativeStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  factorNonzeros: number;
  stressRecoveryMethod: string;
  comparisonBand: "within-1-percent" | "within-5-percent" | "outside-5-percent";
};

/**
 * Runs the independent Q4 mesh-refinement study. Stress at B is obtained by
 * four-point Gauss stress extrapolation to element corners followed by the
 * repository's area-weighted, same-material-region nodal averaging.
 * This recovery convention is reported explicitly; it is not asserted to be
 * identical to every commercial solver's nodal-stress extrapolation.
 */
export function runNafemsP07Ic1Study(
  meshDivisions: number[] = [2, 4, 8, 16]
): NafemsP07Ic1Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 16 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("NAFEMS P07 IC1 study requires strictly increasing even mesh levels from 2 through 16.");
  }

  return meshDivisions.map(divisions => {
    const model = createNafemsP07Ic1Model(divisions);
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "sparse-direct",
      ordering: "rcm",
      tolerance: 1e-10
    });
    const targetNode = model.nodes.find(node => Math.abs(node.x) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    if (!targetNode) throw new Error("NAFEMS P07 IC1 target point B=(0,2) is not present in the generated mesh.");

    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const pointContributions = recovered.contributions.filter(item => item.nodeId === targetNode.id);
    const regionIds = new Set(pointContributions.map(item => item.regionId));
    if (pointContributions.length === 0 || regionIds.size !== 1) {
      throw new Error("NAFEMS P07 IC1 target stress recovery is missing or split across material regions.");
    }
    const recoveredStressPa = pointContributions[0].averagedState.stress.sx;
    const absoluteStressErrorPa = Math.abs(recoveredStressPa - NAFEMS_P07_IC1_REFERENCE_STRESS_PA);
    const relativeStressError = absoluteStressErrorPa / NAFEMS_P07_IC1_REFERENCE_STRESS_PA;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC1 must have a nonzero applied-force reference.");
    }

    return {
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceStressMPa: NAFEMS_P07_IC1_REFERENCE_STRESS_PA / 1e6,
      recoveredStressMPa: recoveredStressPa / 1e6,
      absoluteStressErrorMPa: absoluteStressErrorPa / 1e6,
      relativeStressErrorPercent: 100 * relativeStressError,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      factorNonzeros: result.solver.factorNonzeros ?? 0,
      stressRecoveryMethod: recovered.method,
      comparisonBand: relativeStressError <= 0.01 ? "within-1-percent"
        : relativeStressError <= 0.05 ? "within-5-percent" : "outside-5-percent"
    };
  });
}
