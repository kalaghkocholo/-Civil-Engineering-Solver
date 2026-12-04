import type { PlaneStressQ4Model } from "../../domain/model";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";
import { recoverQ4NodalStress } from "../stress-recovery";
import { evaluateQ4ElementStateAtNaturalPoint } from "../q4-element";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "../q4-eas5";
import { computeQ4PianSumiharaElementMatrices, evaluateQ4PianSumiharaStateAtNaturalPoint } from "../q4-pian-sumihara";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { Q4ElementFormulation } from "../plane-stress-q4";
import { createNafemsP07TaperedMembraneModel } from "./q4-nafems-p07-ic1";

export const NAFEMS_P07_IC3_REFERENCE_SHEAR_PA = 26.9e6;
export const NAFEMS_P07_IC3_EDGE_SHEAR_PA = 100e6;

/**
 * NAFEMS P07 Volume 1 IC3: tapered plane-stress membrane under edge shear.
 * Same geometry/material/thickness as IC1. The complete x=0 edge is fixed
 * in both in-plane translations. A uniform -Y tangential traction is applied
 * on the x=4 edge. The reference quantity is |tau_xy| at B=(0,2) m.
 */
export function createNafemsP07Ic3Model(divisions: number): PlaneStressQ4Model {
  const base = createNafemsP07TaperedMembraneModel(divisions, "nafems-p07-ic3-steel");
  const supports: PlaneStressQ4Model["supports"] = base.nodes
    .filter(node => Math.abs(node.x) <= 1e-12)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions: NonNullable<PlaneStressQ4Model["edgeTractions"]> = [];
  for (let j = 0; j < divisions; j++) {
    const element = base.elements[j * divisions + divisions - 1];
    if (!element) throw new Error("NAFEMS P07 IC3 mesh generation failed to locate a loaded boundary element.");
    edgeTractions.push({
      id: `right-edge-shear-${j + 1}`,
      element: element.id,
      edge: 1,
      tx: 0,
      ty: -NAFEMS_P07_IC3_EDGE_SHEAR_PA
    });
  }
  return { ...base, supports, edgeTractions };
}

export type NafemsP07Ic3Row = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  referenceShearMPa: number;
  recoveredSignedShearMPa: number;
  recoveredShearMagnitudeMPa: number;
  relativeStressErrorPercent: number;
  forceReferenceN: number;
  relativeForceImbalance: number;
  momentResidualNm: number;
  reducedSystemResidual: number;
  solverMethod: string;
  iterations: number;
  tipDisplacementXM: number;
  tipDisplacementYM: number;
  tipDisplacementMagnitudeM: number;
  maxDisplacementM: number;
  meshMinScaledJacobian: number;
  meshMaxAspectRatio: number;
  meshMaxSkewness: number;
  stressRecoveryMethod: string;
  stressRecoveryRegionCount: number;
  stressRecoveryContributionCount: number;
  stressRecoveryShearSpreadMPa: number;
  directPointShearContributionsMPa: Array<{ elementId: string; localNodeIndex: number; xi: number; eta: number; txyMPa: number }>;
  directPointRecoveredSignedShearMPa: number;
  directPointShearSpreadMPa: number;
  directPointRelativeStressErrorPercent: number;
  directPointEvaluationMethod:
    | "Q4-isoparametric-physical-point-two-sided"
    | "Q4-EAS5-enhanced-strain-physical-point-two-sided"
    | "Q4-Pian-Sumihara-assumed-stress-physical-point-two-sided";
  elementFormulation: Q4ElementFormulation;
  comparisonBand: "within-1-percent" | "within-5-percent" | "outside-5-percent";
};

/**
 * The 32x32 and 64x64 levels use PCG/IC(0); smaller levels use sparse Cholesky.
 * Error is compared using |tau_xy| because commercial shell postprocessors
 * may report opposite local-axis signs for the same physical shear state.
 */
export function runNafemsP07Ic3Study(
  meshDivisions: number[] = [2, 4, 8, 16, 32, 64],
  elementFormulation: Q4ElementFormulation = "standard"
): NafemsP07Ic3Row[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 64 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("NAFEMS P07 IC3 study requires strictly increasing even mesh levels from 2 through 64.");
  }

  return meshDivisions.map(divisions => {
    const model = createNafemsP07Ic3Model(divisions);
    const useDirect = divisions <= 16;
    const result = solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: useDirect ? "sparse-direct" : "pcg",
      ...(useDirect ? { ordering: "rcm" as const } : { preconditioner: "ichol0" as const }),
      tolerance: 1e-10,
      maxIterations: 20_000,
      elementFormulation
    });
    const targetNode = model.nodes.find(node => Math.abs(node.x) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    const tipNode = model.nodes.find(node => Math.abs(node.x - 4) <= 1e-12 && Math.abs(node.y - 2) <= 1e-12);
    if (!tipNode) throw new Error("NAFEMS P07 IC3 loaded-edge midpoint (4,2) is not present in the Q4 mesh.");
    const tipDisplacement = result.displacement[tipNode.id];
    if (!tipDisplacement || ![tipDisplacement.ux, tipDisplacement.uy].every(Number.isFinite)) {
      throw new Error("NAFEMS P07 IC3 loaded-edge midpoint displacement is missing or non-finite.");
    }
    if (!targetNode) throw new Error("NAFEMS P07 IC3 target point B=(0,2) is not present in the generated mesh.");

    const recovered = recoverQ4NodalStress(model, result, "plane-stress");
    const pointContributions = recovered.contributions.filter(item => item.nodeId === targetNode.id);
    if (pointContributions.length === 0) {
      throw new Error("NAFEMS P07 IC3 target shear recovery has no element contributions.");
    }
    // The target point lies on a fully fixed boundary. For enhanced formulations,
    // the generic stress-jump partitioner can split same-material element patches.
    // Keep the benchmark's point value reproducible by averaging the raw
    // extrapolated element contributions, while exposing the partition count
    // and shear spread so this benchmark-only convention cannot hide a jump.
    const totalWeight = pointContributions.length;
    if (!(totalWeight > 0)) throw new Error("NAFEMS P07 IC3 target recovery has invalid weights.");
    const signedShearPa = pointContributions.reduce(
      (sum, item) => sum + item.elementState.stress.txy, 0
    ) / totalWeight;
    const shearValues = pointContributions.map(item => item.elementState.stress.txy);
    const shearSpreadPa = Math.max(...shearValues) - Math.min(...shearValues);
    const regionCount = new Set(pointContributions.map(item => item.regionId)).size;
    const shearMagnitudePa = Math.abs(signedShearPa);
    const relativeStressError = Math.abs(shearMagnitudePa - NAFEMS_P07_IC3_REFERENCE_SHEAR_PA)
      / NAFEMS_P07_IC3_REFERENCE_SHEAR_PA;
    // Evaluate the formulation's own physical-point stress field on both
    // element sides. Enhanced formulations must use their own internal/assumed
    // strain-stress parameters; generic Q4 extrapolation is not a substitute.
    const directPointContributions = model.elements
      .filter(element => element.nodes.includes(targetNode.id))
      .map(element => {
        const localNodeIndex = element.nodes.indexOf(targetNode.id);
        const naturalCoordinates: Array<[number, number]> = [
          [-1, -1], [1, -1], [1, 1], [-1, 1]
        ];
        const naturalPoint = naturalCoordinates[localNodeIndex];
        if (!naturalPoint) throw new Error("NAFEMS P07 IC3 target node has an invalid local Q4 index.");
        const nodes = element.nodes.map(nodeId => model.nodes.find(node => node.id === nodeId));
        if (nodes.some(node => !node)) throw new Error("NAFEMS P07 IC3 direct point evaluation references a missing node.");
        const elementNodes = nodes as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
        const material = model.materials.find(item => item.id === element.material);
        if (!material) throw new Error("NAFEMS P07 IC3 direct point evaluation references a missing material.");
        const displacement = element.nodes.flatMap(nodeId => {
          const value = result.displacement[nodeId];
          if (!value) throw new Error("NAFEMS P07 IC3 direct point evaluation is missing a nodal displacement.");
          return [value.ux, value.uy];
        }) as [number, number, number, number, number, number, number, number];
        let txyPa: number;
        if (elementFormulation === "standard") {
          txyPa = evaluateQ4ElementStateAtNaturalPoint(
            elementNodes, material, displacement, naturalPoint[0], naturalPoint[1], "plane-stress"
          ).stress.txy;
        } else if (elementFormulation === "eas5") {
          const matrices = computeQ4EAS5ElementMatrices(elementNodes, material, "plane-stress");
          txyPa = evaluateQ4EAS5StateAtNaturalPoint(
            elementNodes, matrices, displacement, material, naturalPoint[0], naturalPoint[1], "plane-stress"
          ).stress.txy;
        } else {
          const matrices = computeQ4PianSumiharaElementMatrices(elementNodes, material, "plane-stress");
          txyPa = evaluateQ4PianSumiharaStateAtNaturalPoint(
            elementNodes, matrices, displacement, material, naturalPoint[0], naturalPoint[1], "plane-stress"
          ).stress.txy;
        }
        return {
          elementId: element.id,
          localNodeIndex,
          xi: naturalPoint[0],
          eta: naturalPoint[1],
          txyMPa: txyPa / 1e6
        };
      });
    if (directPointContributions.length !== 2) {
      throw new Error("NAFEMS P07 IC3 target B must have two one-sided element stress evaluations.");
    }
    if (directPointContributions.some(item => !Number.isFinite(item.txyMPa))) {
      throw new Error("NAFEMS P07 IC3 direct point stress contains a non-finite value.");
    }
    const directPointSignedShearMPa =
      directPointContributions.reduce((sum, item) => sum + item.txyMPa, 0) / 2;
    const directPointShearSpreadMPa =
      Math.abs(directPointContributions[0].txyMPa - directPointContributions[1].txyMPa);
    const directPointRelativeStressErrorPercent =
      100 * Math.abs(Math.abs(directPointSignedShearMPa) - NAFEMS_P07_IC3_REFERENCE_SHEAR_PA / 1e6)
        / (NAFEMS_P07_IC3_REFERENCE_SHEAR_PA / 1e6);
    const directPointEvaluationMethod = elementFormulation === "standard"
      ? "Q4-isoparametric-physical-point-two-sided" as const
      : elementFormulation === "eas5"
        ? "Q4-EAS5-enhanced-strain-physical-point-two-sided" as const
        : "Q4-Pian-Sumihara-assumed-stress-physical-point-two-sided" as const;
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    if (forceMetrics.relativeResidual === null) {
      throw new Error("NAFEMS P07 IC3 must have a nonzero applied-force reference.");
    }

    return {
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: result.dofAccounting.solverDofs,
      referenceShearMPa: NAFEMS_P07_IC3_REFERENCE_SHEAR_PA / 1e6,
      recoveredSignedShearMPa: signedShearPa / 1e6,
      recoveredShearMagnitudeMPa: shearMagnitudePa / 1e6,
      relativeStressErrorPercent: 100 * relativeStressError,
      forceReferenceN: forceMetrics.referenceForce,
      relativeForceImbalance: forceMetrics.relativeResidual,
      momentResidualNm: result.momentBalance.residual,
      reducedSystemResidual: result.solver.relativeResidual,
      solverMethod: result.solver.method,
      iterations: result.solver.iterations,
      tipDisplacementXM: tipDisplacement.ux,
      tipDisplacementYM: tipDisplacement.uy,
      tipDisplacementMagnitudeM: Math.hypot(tipDisplacement.ux, tipDisplacement.uy),
      maxDisplacementM: result.maxDisplacement,
      meshMinScaledJacobian: result.meshQuality.minScaledJacobian,
      meshMaxAspectRatio: result.meshQuality.maxAspectRatio,
      meshMaxSkewness: result.meshQuality.maxSkewness,
      stressRecoveryMethod: "benchmark-unpartitioned-arithmetic-average-of-Q4-extrapolated-element-contributions",
      stressRecoveryRegionCount: regionCount,
      stressRecoveryContributionCount: pointContributions.length,
      stressRecoveryShearSpreadMPa: shearSpreadPa / 1e6,
      directPointShearContributionsMPa: directPointContributions,
      directPointRecoveredSignedShearMPa: directPointSignedShearMPa,
      directPointShearSpreadMPa,
      directPointRelativeStressErrorPercent,
      directPointEvaluationMethod,
      elementFormulation,
      comparisonBand: relativeStressError <= 0.01 ? "within-1-percent"
        : relativeStressError <= 0.05 ? "within-5-percent" : "outside-5-percent"
    };
  });
}
