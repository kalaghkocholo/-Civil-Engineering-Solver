import type { PlaneStressQ4Model } from "../../domain/model";
import { createStructuredQ4Model } from "../mesh-generator";
import { estimateQ4StressError } from "../q4-stress-error";
import { computeQ4ForceBalanceMetrics } from "../equilibrium";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

const INTERFACE_X = 0.5;
const NU = 0.3;
const MATERIALS = [
  { id: "mms-left", E: 1e9, nu: NU, thickness: 1 },
  { id: "mms-right", E: 4e9, nu: NU, thickness: 1 }
] as const;
const SIGMA_0 = 1e6;
const STRESS_GRADIENT = 0.4e6;

export type Q4MultiMaterialMmsScales = { loadScale?: number; stiffnessScale?: number };

export type Q4MultiMaterialMmsRow = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  exactStressErrorEnergy: number;
  estimatorEnergy: number;
  estimatorEffectivityIndex: number;
  elementEquilibriumResidualEnergy: number;
  sameMaterialTractionJumpResidualEnergy: number;
  materialInterfaceTractionJumpResidualEnergy: number;
  boundaryTractionResidualEnergy: number;
  relativeResidual: number;
  forceBalance: number;
  forceBalanceReference: number;
  relativeForceBalance: number | null;
  momentBalanceResidual: number;
};

function planeStrainLame(E: number, nu: number): { lambda: number; mu: number } {
  return {
    lambda: E * nu / ((1 + nu) * (1 - 2 * nu)),
    mu: E / (2 * (1 + nu))
  };
}

function stressIntegral(x: number, loadScale: number): number {
  return loadScale * (SIGMA_0 * x + 0.5 * STRESS_GRADIENT * x * x);
}

function exactDisplacementX(x: number, loadScale: number, stiffnessScale: number): number {
  const left = MATERIALS[0];
  const right = MATERIALS[1];
  const leftLame = planeStrainLame(left.E * stiffnessScale, left.nu);
  const rightLame = planeStrainLame(right.E * stiffnessScale, right.nu);
  const leftModulus = leftLame.lambda + 2 * leftLame.mu;
  const rightModulus = rightLame.lambda + 2 * rightLame.mu;
  const interfaceIntegral = stressIntegral(INTERFACE_X, loadScale);
  return x <= INTERFACE_X
    ? stressIntegral(x, loadScale) / leftModulus
    : interfaceIntegral / leftModulus
      + (stressIntegral(x, loadScale) - interfaceIntegral) / rightModulus;
}

function exactStress(x: number, materialId: string, loadScale: number, stiffnessScale: number): {
  sx: number; sy: number; sz: number; txy: number;
} {
  const material = MATERIALS.find(item => item.id === materialId);
  if (!material) throw new Error(`Multi-material MMS cannot find material ${materialId}.`);
  const { lambda, mu } = planeStrainLame(material.E * stiffnessScale, material.nu);
  const strainX = loadScale * (SIGMA_0 + STRESS_GRADIENT * x) / (lambda + 2 * mu);
  return {
    sx: loadScale * (SIGMA_0 + STRESS_GRADIENT * x),
    sy: lambda * strainX,
    sz: lambda * strainX,
    txy: 0
  };
}

/**
 * Exact two-material plane-strain field on [0,1]².
 * The interface x=0.5 is mesh-aligned. nu and thickness are shared, while E
 * changes by a factor of four. sigma_xx = sigma_0 + q*x and body force
 * b_x = -q give exact equilibrium. The piecewise-integrated displacement is
 * continuous, and the traction on the vertical material interface is
 * continuous because sigma_xx and tau_xy are continuous there.
 */
export function createQ4MultiMaterialMmsModel(
  divisions: number, scales: Q4MultiMaterialMmsScales = {}
): PlaneStressQ4Model {
  const loadScale = scales.loadScale ?? 1;
  const stiffnessScale = scales.stiffnessScale ?? 1;
  if (![loadScale, stiffnessScale].every(Number.isFinite) || loadScale <= 0 || stiffnessScale <= 0) {
    throw new Error("Multi-material Q4 MMS load and stiffness scales must be finite and positive.");
  }
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 32 || divisions % 2 !== 0) {
    throw new Error("Multi-material Q4 MMS divisions must be an even integer from 2 through 32.");
  }
  const scaledMaterials = MATERIALS.map(material => ({ ...material, E: material.E * stiffnessScale }));
  const base = createStructuredQ4Model({
    width: 1, height: 1, divisionsX: divisions, divisionsY: divisions,
    materialId: MATERIALS[0].id
  }, scaledMaterials);
  const nodeById = new Map(base.nodes.map(node => [node.id, node]));
  const elements = base.elements.map(element => {
    const centerX = element.nodes.reduce((sum, id) => sum + nodeById.get(id)!.x, 0) / 4;
    return { ...element, material: centerX < INTERFACE_X ? MATERIALS[0].id : MATERIALS[1].id };
  });
  const model: PlaneStressQ4Model = {
    ...base,
    elements,
    supports: base.nodes
      .filter(node => node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ux: exactDisplacementX(node.x, loadScale, stiffnessScale), uy: 0 })),
    loads: [],
    bodyForces: elements.map(element => ({
      id: `mms-body-${element.id}`,
      element: element.id,
      bx: -STRESS_GRADIENT * loadScale,
      by: 0
    }))
  };
  return model;
}

function computeExactStressErrorEnergy(
  model: PlaneStressQ4Model,
  result: Awaited<ReturnType<typeof solveQ4_2DSparse>>,
  loadScale: number
): number {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  let errorSquared = 0;
  for (const element of model.elements) {
    const material = materialById.get(element.material);
    const state = result.elements[element.id];
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (!material || !state || state.integrationPoints.length !== 4 || nodes.some(node => !node)) {
      throw new Error(`Multi-material MMS stress norm is missing element data for ${element.id}.`);
    }
    const vertices = nodes as NonNullable<(typeof nodes)[number]>[];
    for (const point of state.integrationPoints) {
      const xi = point.xi, eta = point.eta;
      const shape = [
        (1 - xi) * (1 - eta) / 4,
        (1 + xi) * (1 - eta) / 4,
        (1 + xi) * (1 + eta) / 4,
        (1 - xi) * (1 + eta) / 4
      ];
      const x = vertices.reduce((sum, node, index) => sum + shape[index] * node.x, 0);
      const exact = exactStress(x, element.material, loadScale, model.materials.find(item => item.id === element.material)!.E / MATERIALS.find(item => item.id === element.material)!.E);
      const dx = point.stress.sx - exact.sx;
      const dy = point.stress.sy - exact.sy;
      const dz = point.stress.sz - exact.sz;
      const dxy = point.stress.txy - exact.txy;
      const complianceDensity = (
        dx * dx + dy * dy + dz * dz
        - 2 * material.nu * (dx * dy + dx * dz + dy * dz)
        + 2 * (1 + material.nu) * dxy * dxy
      ) / material.E;
      const scale = (dx * dx + dy * dy + dz * dz + 2 * dxy * dxy) / material.E;
      if (!Number.isFinite(complianceDensity)
        || complianceDensity < -1e-10 * Math.max(scale, 1e-30)
        || !Number.isFinite(point.determinantJ) || point.determinantJ <= 0) {
        throw new Error(`Multi-material MMS stress norm is invalid for ${element.id}.`);
      }
      errorSquared += Math.max(0, complianceDensity) * point.determinantJ * material.thickness;
    }
  }
  if (!(errorSquared > 0) || !Number.isFinite(errorSquared)) {
    throw new Error("Multi-material MMS exact stress error must be finite and positive.");
  }
  return Math.sqrt(errorSquared);
}

export function runQ4MultiMaterialMmsStudy(
  meshDivisions: number[] = [4, 8, 16],
  scales: Q4MultiMaterialMmsScales = {}
): Q4MultiMaterialMmsRow[] {
  const loadScale = scales.loadScale ?? 1;
  const stiffnessScale = scales.stiffnessScale ?? 1;
  if (![loadScale, stiffnessScale].every(Number.isFinite) || loadScale <= 0 || stiffnessScale <= 0) {
    throw new Error("Multi-material Q4 MMS load and stiffness scales must be finite and positive.");
  }
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value)
      || value < 2 || value > 32 || value % 2 !== 0
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("Multi-material Q4 MMS requires strictly increasing even mesh levels from 2 through 32.");
  }
  const rows: Q4MultiMaterialMmsRow[] = [];
  for (const divisions of meshDivisions) {
    const model = createQ4MultiMaterialMmsModel(divisions, { loadScale, stiffnessScale });
    const result = solveQ4_2DSparse(model, "plane-strain", {
      linearSolver: "sparse-direct",
      ordering: "rcm"
    });
    const exactStressErrorEnergy = computeExactStressErrorEnergy(model, result, loadScale);
    const estimator = estimateQ4StressError(model, result, "plane-strain");
    const residualEnergy = (
      key: "elementEquilibriumEnergy" | "equilibriumJumpEnergy"
        | "materialInterfaceJumpEnergy" | "boundaryTractionEnergy"
    ) => Math.sqrt(estimator.elements.reduce((sum, element) => sum + (element[key] ?? 0) ** 2, 0));
    const forceMetrics = computeQ4ForceBalanceMetrics(model, result.forceBalance);
    rows.push({
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: 2 * (divisions - 1) ** 2,
      exactStressErrorEnergy,
      estimatorEnergy: estimator.totalErrorEnergy,
      estimatorEffectivityIndex: estimator.totalErrorEnergy / exactStressErrorEnergy,
      elementEquilibriumResidualEnergy: residualEnergy("elementEquilibriumEnergy"),
      sameMaterialTractionJumpResidualEnergy: residualEnergy("equilibriumJumpEnergy"),
      materialInterfaceTractionJumpResidualEnergy: residualEnergy("materialInterfaceJumpEnergy"),
      boundaryTractionResidualEnergy: residualEnergy("boundaryTractionEnergy"),
      relativeResidual: result.solver.relativeResidual,
      forceBalance: forceMetrics.absoluteResidual,
      forceBalanceReference: forceMetrics.referenceForce,
      relativeForceBalance: forceMetrics.relativeResidual,
      momentBalanceResidual: result.momentBalance.residual
    });
  }
  return rows;
}
