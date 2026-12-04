import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { evaluateQ8ElementStateAtPhysicalPoint } from "../q8-element";
import { solveQ8_2D } from "../q8-global";

export const NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA = 26.9e6;
export const NAFEMS_P07_IC3_Q8_EDGE_SHEAR_PA = 100e6;

export function createNafemsP07Ic3Q8Model(divisions: number): Q8Model2D {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 16 || divisions % 2 !== 0) {
    throw new Error("NAFEMS P07 IC3 Q8 divisions must be an even integer from 2 through 16.");
  }
  const materialId = "nafems-p07-ic3-q8-steel";
  const mesh = generateStructuredQ8Rectangle({
    width: 4, height: 4, divisionsX: divisions, divisionsY: divisions, materialId
  });
  const nodes: Node2D[] = mesh.nodes.map(node => {
    const bottom = node.x / 4;
    const top = 4 - node.x / 4;
    return {
      ...node,
      y: bottom + (node.y / 4) * (top - bottom)
    };
  });
  const elements = mesh.elements;
  const supports = nodes.filter(node => Math.abs(node.x) <= 1e-12)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions: NonNullable<Q8Model2D["edgeTractions"]> = [];
  for (let j = 0; j < divisions; j++) {
    const element = elements[j * divisions + divisions - 1];
    if (!element) throw new Error("NAFEMS P07 IC3 Q8 mesh generation failed to locate a loaded boundary element.");
    edgeTractions.push({
      id: `right-edge-shear-${j + 1}`,
      element: element.id,
      edge: 1,
      tx: 0,
      ty: -NAFEMS_P07_IC3_Q8_EDGE_SHEAR_PA
    });
  }
  return {
    nodes,
    elements,
    materials: [{ id: materialId, E: 210e9, nu: 0.3, thickness: 0.1 }],
    loads: [],
    supports,
    edgeTractions,
    edgePressures: [],
    bodyForces: []
  };
}

export type NafemsP07Ic3Q8Row = {
  divisions: number;
  nodes: number;
  elements: number;
  solverDofs: number;
  referenceShearMPa: number;
  recoveredSignedShearMPa: number;
  recoveredShearMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  contributionShearSpreadMPa: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  freeDofResidual: number;
  tipDisplacementXM: number;
  tipDisplacementYM: number;
  tipDisplacementMagnitudeM: number;
  maxDisplacementM: number;
  meshJacobianStatus: string;
  stressEvaluationMethod: "Q8-isoparametric-physical-point-evaluation-two-sided-average";
};

export function runNafemsP07Ic3Q8Study(
  meshDivisions: number[] = [2, 4, 8, 16]
): NafemsP07Ic3Q8Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 16 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("NAFEMS P07 IC3 Q8 study requires strictly increasing even mesh levels from 2 through 16.");
  }

  return meshDivisions.map(divisions => {
    const model = createNafemsP07Ic3Q8Model(divisions);
    const result = solveQ8_2D(model, "plane-stress", {
      integrationOrder: 3,
      boundaryIntegrationOrder: 3,
      ordering: "rcm",
      maxDof: 4000
    });
    const target = model.nodes.find(node => Math.abs(node.x) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    const tipNode = model.nodes.find(node => Math.abs(node.x - 4) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    if (!tipNode) throw new Error("NAFEMS P07 IC3 loaded-edge midpoint (4,2) is not present in the Q8 mesh.");
    const tipDisplacement = result.displacement[tipNode.id];
    if (!tipDisplacement || ![tipDisplacement.ux, tipDisplacement.uy].every(Number.isFinite)) {
      throw new Error("NAFEMS P07 IC3 Q8 loaded-edge midpoint displacement is missing or non-finite.");
    }
    const maxDisplacement = Math.max(0, ...Object.values(result.displacement).map(value => Math.hypot(value.ux, value.uy)));
    if (!target) throw new Error("NAFEMS P07 IC3 Q8 target point B=(0,2) is missing from the mesh.");
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    const material = model.materials[0];
    const contributions = model.elements
      .filter(element => element.nodes.includes(target.id))
      .map(element => {
        const elementNodes = element.nodes.map(id => nodeById.get(id));
        if (elementNodes.some(node => !node)) throw new Error("NAFEMS P07 IC3 Q8 element references a missing node.");
        const nodes = elementNodes as [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
        const displacement = nodes.flatMap(node => {
          const value = result.displacement[node.id];
          if (!value) throw new Error("NAFEMS P07 IC3 Q8 displacement is missing for a target element node.");
          return [value.ux, value.uy];
        }) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
        const state = evaluateQ8ElementStateAtPhysicalPoint(nodes, material, displacement, target.x, target.y, "plane-stress");
        return state.stress.txy;
      });
    if (contributions.length !== 2 || !contributions.every(Number.isFinite)) {
      throw new Error("NAFEMS P07 IC3 Q8 target must have two finite element-side stress evaluations.");
    }
    const signedShearPa = (contributions[0] + contributions[1]) / 2;
    const shearSpreadPa = Math.abs(contributions[0] - contributions[1]);
    const shearMagnitudePa = Math.abs(signedShearPa);
    const relativeError = Math.abs(shearMagnitudePa - NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA)
      / NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA;
    if (result.relativeForceBalance === null) {
      throw new Error("NAFEMS P07 IC3 Q8 model must have a nonzero applied-force reference.");
    }

    return {
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      solverDofs: result.dofAccounting.solverDofs,
      referenceShearMPa: NAFEMS_P07_IC3_Q8_REFERENCE_SHEAR_PA / 1e6,
      recoveredSignedShearMPa: signedShearPa / 1e6,
      recoveredShearMagnitudeMPa: shearMagnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeError,
      contributionShearSpreadMPa: shearSpreadPa / 1e6,
      forceReferenceN: result.forceBalanceReference,
      relativeForceImbalance: result.relativeForceBalance,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      tipDisplacementXM: tipDisplacement.ux,
      tipDisplacementYM: tipDisplacement.uy,
      tipDisplacementMagnitudeM: Math.hypot(tipDisplacement.ux, tipDisplacement.uy),
      maxDisplacementM: maxDisplacement,
      meshJacobianStatus: result.meshQuality.jacobianStatus,
      stressEvaluationMethod: "Q8-isoparametric-physical-point-evaluation-two-sided-average"
    };
  });
}
