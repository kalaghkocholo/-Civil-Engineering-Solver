import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { evaluateQ8ElementStateAtPhysicalPoint } from "../q8-element";
import { solveQ8_2D } from "../q8-global";

export const NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA = 53.2e6;
export const NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N = 5e6;
/** 10 MN is a sensitivity case only; its source geometry/load interpretation is unverified. */
export const NAFEMS_P07_IC6_Q8_LOAD_SENSITIVITY_N = 10e6;
export const NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N =
  NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N;

/** This quarter-annulus mesh is exploratory; it is not qualified to the original IC6 geometry. */

export function createNafemsP07Ic6Q8Model(
  radialDivisions: number,
  angularDivisions: number,
  pointLoadMagnitudeN = NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N
): Q8Model2D {
  if (!Number.isSafeInteger(radialDivisions) || radialDivisions < 1 || radialDivisions > 8
    || !Number.isSafeInteger(angularDivisions) || angularDivisions < 2 || angularDivisions > 64) {
    throw new Error("NAFEMS P07 IC6 Q8 mesh requires 1..8 radial and 2..64 angular divisions.");
  }
  const materialId = "nafems-p07-ic6-q8-steel";
  const mesh = generateStructuredQ8Rectangle({
    width: 1,
    height: Math.PI / 2,
    divisionsX: radialDivisions,
    divisionsY: angularDivisions,
    materialId
  });
  const nodes: Node2D[] = mesh.nodes.map(node => {
    const radius = 10 + node.x;
    const theta = node.y;
    return { ...node, x: radius * Math.cos(theta), y: radius * Math.sin(theta) };
  });
  const supports: Q8Model2D["supports"] = [];
  for (const node of nodes) {
    if (Math.abs(node.y) <= 1e-10) supports.push({ node: node.id, ux: null, uy: 0 });
    if (Math.abs(node.x) <= 1e-10) supports.push({ node: node.id, ux: 0, uy: null });
  }
  if (!Number.isFinite(pointLoadMagnitudeN) || pointLoadMagnitudeN <= 0) {
    throw new Error("NAFEMS P07 IC6 Q8 point-load magnitude must be finite and positive.");
  }
  const pointB = nodes.find(node =>
    Math.abs(node.x) <= 1e-8
    && Math.abs(node.y - 11) <= 1e-8
  );
  if (!pointB) throw new Error("NAFEMS P07 IC6 Q8 point B=(0,11) on the outer radial edge is missing.");
  return {
    nodes,
    elements: mesh.elements,
    materials: [{ id: materialId, E: 210e9, nu: 0.3, thickness: 1 }],
    loads: [{
      node: pointB.id,
      fx: 0,
      fy: -pointLoadMagnitudeN
    }],
    supports,
    edgeTractions: [],
    edgePressures: [],
    bodyForces: []
  };
}

export type NafemsP07Ic6Q8Row = {
  radialDivisions: number;
  angularDivisions: number;
  nodes: number;
  elements: number;
  solverDofs: number;
  referenceHoopStressMPa: number;
  recoveredSignedSigmaYYMPa: number;
  recoveredHoopStressMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  freeDofResidual: number;
  meshJacobianStatus: string;
  appliedPointLoadN: number;
  formulation: "plane-stress" | "plane-strain";
};

export function runNafemsP07Ic6Q8Study(
  meshDivisions: Array<{ radial: number; angular: number }> = [
    { radial: 1, angular: 16 },
    { radial: 2, angular: 32 },
    { radial: 4, angular: 64 }
  ],
  pointLoadMagnitudeN = NAFEMS_P07_IC6_Q8_QUARTER_MODEL_LOAD_N,
  formulation: "plane-stress" | "plane-strain" = "plane-stress"
): NafemsP07Ic6Q8Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((mesh, index) => !mesh
      || !Number.isSafeInteger(mesh.radial) || mesh.radial < 1 || mesh.radial > 8
      || !Number.isSafeInteger(mesh.angular) || mesh.angular < 2 || mesh.angular > 64
      || (index > 0 && (mesh.radial <= meshDivisions[index - 1].radial
        || mesh.angular < meshDivisions[index - 1].angular)))) {
    throw new Error("NAFEMS P07 IC6 Q8 study requires strictly increasing valid radial/angular mesh pairs.");
  }

  return meshDivisions.map(mesh => {
    const model = createNafemsP07Ic6Q8Model(mesh.radial, mesh.angular, pointLoadMagnitudeN);
    const result = solveQ8_2D(model, formulation, {
      integrationOrder: 3,
      boundaryIntegrationOrder: 3,
      ordering: "rcm",
      maxDof: 4000
    });
    const target = model.nodes.find(node => Math.abs(node.x - 10) <= 1e-10 && Math.abs(node.y) <= 1e-10);
    if (!target) throw new Error("NAFEMS P07 IC6 Q8 target point D=(10,0) is missing.");
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const targetElement = model.elements.find(element => element.nodes.includes(target.id));
    if (!targetElement) throw new Error("NAFEMS P07 IC6 Q8 target element is missing.");
    const elementNodes = targetElement.nodes.map(id => nodeById.get(id));
    if (elementNodes.some(node => !node)) throw new Error("NAFEMS P07 IC6 Q8 target element references a missing node.");
    const nodes = elementNodes as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
    const displacement = nodes.flatMap(node => {
      const value = result.displacement[node.id];
      if (!value) throw new Error("NAFEMS P07 IC6 Q8 displacement is missing at the target element.");
      return [value.ux, value.uy];
    }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    const state = evaluateQ8ElementStateAtPhysicalPoint(
      nodes, model.materials[0], displacement, target.x, target.y, formulation
    );
    const signedStressPa = state.stress.sy;
    const magnitudePa = Math.abs(signedStressPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA)
      / NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA;
    if (result.relativeForceBalance === null) {
      throw new Error("NAFEMS P07 IC6 Q8 must have a nonzero applied-force reference.");
    }

    return {
      radialDivisions: mesh.radial,
      angularDivisions: mesh.angular,
      nodes: model.nodes.length,
      elements: model.elements.length,
      solverDofs: result.dofAccounting.solverDofs,
      referenceHoopStressMPa: NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA / 1e6,
      recoveredSignedSigmaYYMPa: signedStressPa / 1e6,
      recoveredHoopStressMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      forceReferenceN: result.forceBalanceReference,
      relativeForceImbalance: result.relativeForceBalance,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      meshJacobianStatus: result.meshQuality.jacobianStatus,
      appliedPointLoadN: pointLoadMagnitudeN,
      formulation
    };
  });
}
