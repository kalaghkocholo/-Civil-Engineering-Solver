import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { evaluateQ8ElementStateAtPhysicalPoint } from "../q8-element";
import { solveQ8_2D } from "../q8-global";

export const NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA = 53.2e6;
export const NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N = 5e6;

function q8GridNodeId(i: number, j: number): string {
  return `Q8N_${i}_${j}`;
}

function parseQ8GridNodeId(id: string): { i: number; j: number } {
  const match = /^Q8N_(\d+)_(\d+)$/.exec(id);
  if (!match) throw new Error(`Unexpected structured Q8 node ID: ${id}`);
  return { i: Number(match[1]), j: Number(match[2]) };
}

/**
 * Full-ring periodic Q8 representation of the one-eighth IC6 point-load pattern.
 * Eight equal radial point loads are placed at the midpoints of the eight sectors.
 * Periodic seam nodes are merged, and three scalar restraints remove rigid-body modes.
 */
export function createNafemsP07Ic6Q8Model(
  radialDivisions: number,
  angularDivisionsPerEighth: number
): Q8Model2D {
  if (!Number.isSafeInteger(radialDivisions) || radialDivisions < 1 || radialDivisions > 4
    || !Number.isSafeInteger(angularDivisionsPerEighth)
    || angularDivisionsPerEighth < 2 || angularDivisionsPerEighth > 8
    || angularDivisionsPerEighth % 2 !== 0) {
    throw new Error("NAFEMS P07 IC6 Q8 mesh requires 1..4 radial and 2..8 angular-per-eighth divisions.");
  }

  const materialId = "nafems-p07-ic6-q8-steel";
  const totalAngularDivisions = 8 * angularDivisionsPerEighth;
  const maxGridJ = 2 * totalAngularDivisions;
  const mesh = generateStructuredQ8Rectangle({
    width: 1,
    height: 2 * Math.PI,
    divisionsX: radialDivisions,
    divisionsY: totalAngularDivisions,
    materialId
  });

  const periodicNodeId = (id: string): string => {
    const { i, j } = parseQ8GridNodeId(id);
    return q8GridNodeId(i, j % maxGridJ);
  };

  const nodes: Node2D[] = mesh.nodes
    .filter(node => parseQ8GridNodeId(node.id).j < maxGridJ)
    .map(node => {
      const { i, j } = parseQ8GridNodeId(node.id);
      const radius = 10 + i / (2 * radialDivisions);
      const theta = 2 * Math.PI * j / maxGridJ;
      return { id: periodicNodeId(node.id), x: radius * Math.cos(theta), y: radius * Math.sin(theta) };
    });

  const elements: Q8Model2D["elements"] = mesh.elements.map(element => ({
    ...element,
    nodes: element.nodes.map(periodicNodeId) as Q8Model2D["elements"][number]["nodes"]
  }));

  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const innerAtAngle = (theta: number): Node2D => {
    const x = 10 * Math.cos(theta), y = 10 * Math.sin(theta);
    const node = nodes.find(item => Math.hypot(item.x - x, item.y - y) < 1e-8);
    if (!node) throw new Error("NAFEMS P07 IC6 Q8 symmetry support node is missing.");
    return node;
  };
  const supports: Q8Model2D["supports"] = [
    { node: innerAtAngle(0).id, ux: null, uy: 0 },
    { node: innerAtAngle(Math.PI / 2).id, ux: 0, uy: null },
    { node: innerAtAngle(Math.PI).id, ux: null, uy: 0 }
  ];

  const loads = Array.from({ length: 8 }, (_, sector) => {
    const angularIndex = sector * angularDivisionsPerEighth + angularDivisionsPerEighth / 2;
    const theta = 2 * Math.PI * angularIndex / totalAngularDivisions;
    const nodeId = q8GridNodeId(2 * radialDivisions, 2 * angularIndex);
    if (!nodeById.has(nodeId)) throw new Error("NAFEMS P07 IC6 Q8 radial point-load node is missing.");
    return {
      node: nodeId,
      fx: -NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N * Math.cos(theta),
      fy: -NAFEMS_P07_IC6_Q8_FULL_POINT_LOAD_N * Math.sin(theta)
    };
  });

  return {
    nodes,
    elements,
    materials: [{ id: materialId, E: 210e9, nu: 0.3, thickness: 1 }],
    loads,
    supports,
    edgeTractions: [],
    edgePressures: [],
    bodyForces: []
  };
}

export type NafemsP07Ic6Q8Row = {
  radialDivisions: number;
  angularDivisionsPerEighth: number;
  totalAngularDivisions: number;
  nodes: number;
  elements: number;
  solverDofs: number;
  referenceHoopStressMPa: number;
  recoveredSignedSigmaYYMPa: number;
  recoveredHoopStressMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  recoveryContributionCount: number;
  recoverySpreadMPa: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  freeDofResidual: number;
  meshJacobianStatus: string;
};

export function runNafemsP07Ic6Q8Study(
  meshDivisions: Array<{ radial: number; angularPerEighth: number }> = [
    { radial: 1, angularPerEighth: 2 },
    { radial: 2, angularPerEighth: 4 },
    { radial: 4, angularPerEighth: 8 }
  ]
): NafemsP07Ic6Q8Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((mesh, index) => !mesh
      || !Number.isSafeInteger(mesh.radial) || mesh.radial < 1 || mesh.radial > 4
      || !Number.isSafeInteger(mesh.angularPerEighth)
      || mesh.angularPerEighth < 2 || mesh.angularPerEighth > 8
      || (index > 0 && (mesh.radial <= meshDivisions[index - 1].radial
        || mesh.angularPerEighth <= meshDivisions[index - 1].angularPerEighth)))) {
    throw new Error("NAFEMS P07 IC6 Q8 study requires strictly increasing valid radial/angular-per-eighth mesh pairs.");
  }

  return meshDivisions.map(mesh => {
    const model = createNafemsP07Ic6Q8Model(mesh.radial, mesh.angularPerEighth);
    const result = solveQ8_2D(model, "plane-stress", {
      integrationOrder: 3,
      boundaryIntegrationOrder: 3,
      ordering: "rcm",
      maxDof: 4000
    });
    const target = model.nodes.find(node => Math.abs(node.x - 10) <= 1e-8 && Math.abs(node.y) <= 1e-8);
    if (!target) throw new Error("NAFEMS P07 IC6 Q8 target point D=(10,0) is missing.");
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const targetElements = model.elements.filter(element => element.nodes.includes(target.id));
    if (targetElements.length !== 2) {
      throw new Error("NAFEMS P07 IC6 Q8 target point D must have two adjacent element contributions.");
    }
    const stresses = targetElements.map(element => {
      const elementNodes = element.nodes.map(id => nodeById.get(id));
      if (elementNodes.some(node => !node)) throw new Error("NAFEMS P07 IC6 Q8 element references a missing node.");
      const nodes = elementNodes as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
      const displacement = nodes.flatMap(node => {
        const value = result.displacement[node.id];
        if (!value) throw new Error("NAFEMS P07 IC6 Q8 displacement is missing at the target element.");
        return [value.ux, value.uy];
      }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
      return evaluateQ8ElementStateAtPhysicalPoint(
        nodes, model.materials[0], displacement, target.x, target.y, "plane-stress"
      ).stress.sy;
    });
    const signedStressPa = stresses.reduce((sum, value) => sum + value, 0) / stresses.length;
    const magnitudePa = Math.abs(signedStressPa);
    const relativeError = Math.abs(magnitudePa - NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA)
      / NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA;
    if (result.relativeForceBalance === null) {
      throw new Error("NAFEMS P07 IC6 Q8 must have a nonzero applied-force reference.");
    }

    return {
      radialDivisions: mesh.radial,
      angularDivisionsPerEighth: mesh.angularPerEighth,
      totalAngularDivisions: 8 * mesh.angularPerEighth,
      nodes: model.nodes.length,
      elements: model.elements.length,
      solverDofs: result.dofAccounting.solverDofs,
      referenceHoopStressMPa: NAFEMS_P07_IC6_Q8_REFERENCE_HOOP_STRESS_PA / 1e6,
      recoveredSignedSigmaYYMPa: signedStressPa / 1e6,
      recoveredHoopStressMagnitudeMPa: magnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      recoveryContributionCount: stresses.length,
      recoverySpreadMPa: (Math.max(...stresses) - Math.min(...stresses)) / 1e6,
      forceReferenceN: result.forceBalanceReference,
      relativeForceImbalance: result.relativeForceBalance,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      meshJacobianStatus: result.meshQuality.jacobianStatus
    };
  });
}
