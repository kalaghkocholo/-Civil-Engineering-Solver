import type { PlaneStressCSTModel } from "../../domain/model";
import { createStructuredCSTModel } from "../mesh-generator";
import type { CSTFormulation } from "../plane-stress-cst";
import { solveCST2DSparse } from "../plane-stress-cst-sparse";
import { getCSTConstitutiveMatrix } from "../plane-stress-cst";
import { computePlanarContinuumForceBalanceMetrics } from "../equilibrium";

export type CSTManufacturedSolutionRow = {
  divisions: number;
  nodes: number;
  elements: number;
  freeDofs: number;
  relativeL2DisplacementError: number;
  relativeStrainEnergyError: number;
  relativeTensorStrainL2Error: number;
  relativeTensorStressL2Error: number;
  observedL2Order: number | null;
  relativeResidual: number;
  forceBalance: number;
  forceBalanceReference: number;
  relativeForceBalance: number | null;
  momentBalanceResidual: number;
  iterations: number;
};

const PARAMETERS = { a: 0.02, b: -0.01, c: 0.015, d: 0.025 };

function exactDisplacement(x: number, y: number): { ux: number; uy: number } {
  return {
    ux: PARAMETERS.a * x * x + PARAMETERS.b * y * y,
    uy: PARAMETERS.c * x * x + PARAMETERS.d * y * y
  };
}

/** Quadratic manufactured field with formulation-specific analytically derived constant body force. */
export function createCSTManufacturedSolutionModel(
  divisions: number,
  formulation: CSTFormulation = "plane-stress",
  distortionAmplitude = 0
): PlaneStressCSTModel {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions > 64) {
    throw new Error("Manufactured CST divisions must be an integer from 2 through 64.");
  }
  const material = { id: "mms-material", E: 1, nu: 0.3, thickness: 1 };
  if (!Number.isFinite(distortionAmplitude) || distortionAmplitude < 0 || distortionAmplitude > 0.2) {
    throw new Error("Manufactured CST distortion amplitude must be finite and between 0 and 0.2.");
  }
  const structured = createStructuredCSTModel({
    width: 1, height: 1, divisionsX: divisions, divisionsY: divisions,
    materialId: material.id
  }, [material]);
  const model: PlaneStressCSTModel = distortionAmplitude === 0 ? structured : {
    ...structured,
    nodes: structured.nodes.map(node => {
      if (node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1) return { ...node };
      return {
        ...node,
        x: node.x + distortionAmplitude / divisions
          * Math.sin(Math.PI * node.x) * Math.sin(2 * Math.PI * node.y),
        y: node.y + distortionAmplitude / divisions
          * Math.sin(2 * Math.PI * node.x) * Math.sin(Math.PI * node.y)
      };
    })
  };
  const lambda = formulation === "plane-stress"
    ? material.E * material.nu / (1 - material.nu * material.nu)
    : material.E * material.nu / ((1 + material.nu) * (1 - 2 * material.nu));
  const mu = material.E / (2 * (1 + material.nu));
  const bx = -2 * (PARAMETERS.a * (lambda + 2 * mu) + mu * PARAMETERS.b);
  const by = -2 * (mu * PARAMETERS.c + PARAMETERS.d * (lambda + 2 * mu));
  return {
    ...model,
    supports: model.nodes
      .filter(node => node.x === 0 || node.x === 1 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ...exactDisplacement(node.x, node.y) })),
    bodyForces: model.elements.map(element => ({
      id: "mms-" + element.id, element: element.id, bx, by
    }))
  };
}

const TRIANGLE_GAUSS = [
  { barycentric: [0.445948490915965, 0.108103018168070, 0.445948490915965], weight: 0.223381589678011 },
  { barycentric: [0.445948490915965, 0.445948490915965, 0.108103018168070], weight: 0.223381589678011 },
  { barycentric: [0.108103018168070, 0.445948490915965, 0.445948490915965], weight: 0.223381589678011 },
  { barycentric: [0.091576213509771, 0.816847572980459, 0.091576213509771], weight: 0.109951743655322 },
  { barycentric: [0.091576213509771, 0.091576213509771, 0.816847572980459], weight: 0.109951743655322 },
  { barycentric: [0.816847572980459, 0.091576213509771, 0.091576213509771], weight: 0.109951743655322 }
] as const;

function computeRelativeL2DisplacementError(
  model: PlaneStressCSTModel,
  displacement: Record<string, { ux: number; uy: number }>
): number {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  let errorSquared = 0;
  let exactSquared = 0;
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id)!);
    const [a, b, c] = nodes;
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    if (!(area > 0) || !Number.isFinite(area)) throw new Error(`CST element ${element.id} has invalid area in L2 integration.`);
    for (const point of TRIANGLE_GAUSS) {
      const [n1, n2, n3] = point.barycentric;
      const x = n1 * a.x + n2 * b.x + n3 * c.x;
      const y = n1 * a.y + n2 * b.y + n3 * c.y;
      const numerical = {
        ux: n1 * displacement[a.id].ux + n2 * displacement[b.id].ux + n3 * displacement[c.id].ux,
        uy: n1 * displacement[a.id].uy + n2 * displacement[b.id].uy + n3 * displacement[c.id].uy
      };
      const exact = exactDisplacement(x, y);
      const weight = area * model.materials[0].thickness * point.weight;
      errorSquared += ((numerical.ux - exact.ux) ** 2 + (numerical.uy - exact.uy) ** 2) * weight;
      exactSquared += (exact.ux ** 2 + exact.uy ** 2) * weight;
    }
  }
  if (!(exactSquared > 0) || !Number.isFinite(errorSquared)) {
    throw new Error("Manufactured CST L2 error integration produced an invalid norm.");
  }
  return Math.sqrt(errorSquared / exactSquared);
}

function exactManufacturedStrain(x: number, y: number): [number, number, number] {
  return [
    2 * PARAMETERS.a * x,
    2 * PARAMETERS.d * y,
    2 * PARAMETERS.b * y + 2 * PARAMETERS.c * x
  ];
}

function computeCSTErrorNorms(
  model: PlaneStressCSTModel,
  result: Awaited<ReturnType<typeof solveCST2DSparse>>,
  formulation: CSTFormulation
): { relativeStrainEnergyError: number; relativeTensorStrainL2Error: number; relativeTensorStressL2Error: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const D = getCSTConstitutiveMatrix(material, formulation);
  let errorEnergy = 0, exactEnergy = 0;
  let strainError = 0, exactStrainNorm = 0;
  let stressError = 0, exactStressNorm = 0;
  for (const element of model.elements) {
    const [a, b, c] = element.nodes.map(id => nodeById.get(id)!);
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    const numerical = result.elements[element.id].strain;
    const epsN: [number, number, number] = [numerical.ex, numerical.ey, numerical.gammaXY];
    const numericalStress = result.elements[element.id].stress;
    for (const point of TRIANGLE_GAUSS) {
      const [n1, n2, n3] = point.barycentric;
      const x = n1 * a.x + n2 * b.x + n3 * c.x;
      const y = n1 * a.y + n2 * b.y + n3 * c.y;
      const epsE = exactManufacturedStrain(x, y);
      const delta = epsN.map((value, i) => value - epsE[i]);
      const exactStress = D.map(row => row.reduce((sum, value, i) => sum + value * epsE[i], 0));
      const deltaStress = D.map(row => row.reduce((sum, value, i) => sum + value * delta[i], 0));
      const energyDensity = delta.reduce((sum, value, i) =>
        sum + value * deltaStress[i], 0);
      const exactEnergyDensity = epsE.reduce((sum, value, i) => sum + value * exactStress[i], 0);
      const szExact = formulation === "plane-strain" ? material.nu * (exactStress[0] + exactStress[1]) : 0;
      const szError = formulation === "plane-strain"
        ? material.nu * (deltaStress[0] + deltaStress[1]) : 0;
      const weight = area * material.thickness * point.weight;
      errorEnergy += Math.max(0, energyDensity) * weight;
      exactEnergy += exactEnergyDensity * weight;
      strainError += (delta[0] ** 2 + delta[1] ** 2 + 0.5 * delta[2] ** 2) * weight;
      exactStrainNorm += (epsE[0] ** 2 + epsE[1] ** 2 + 0.5 * epsE[2] ** 2) * weight;
      stressError += (deltaStress[0] ** 2 + deltaStress[1] ** 2 + szError ** 2
        + 2 * deltaStress[2] ** 2) * weight;
      exactStressNorm += (exactStress[0] ** 2 + exactStress[1] ** 2 + szExact ** 2
        + 2 * exactStress[2] ** 2) * weight;
    }
  }
  if (!(exactEnergy > 0) || !(exactStrainNorm > 0) || !(exactStressNorm > 0)
    || ![errorEnergy, exactEnergy, strainError, exactStrainNorm, stressError, exactStressNorm].every(Number.isFinite)) {
    throw new Error("Manufactured CST strain/stress error integration produced an invalid norm.");
  }
  return {
    relativeStrainEnergyError: Math.sqrt(errorEnergy / exactEnergy),
    relativeTensorStrainL2Error: Math.sqrt(strainError / exactStrainNorm),
    relativeTensorStressL2Error: Math.sqrt(stressError / exactStressNorm)
  };
}

export function runCSTManufacturedSolutionStudy(
  meshDivisions: number[] = [2, 4, 8, 16],
  formulation: CSTFormulation = "plane-stress",
  distortionAmplitude = 0
): CSTManufacturedSolutionRow[] {
  if (!Array.isArray(meshDivisions) || meshDivisions.length < 2
    || meshDivisions.some((value, index) => !Number.isSafeInteger(value) || value < 2 || value > 64
      || (index > 0 && value <= meshDivisions[index - 1]))) {
    throw new Error("Manufactured CST convergence study requires strictly increasing integer mesh levels from 2 through 64.");
  }
  const rows: CSTManufacturedSolutionRow[] = [];
  for (const divisions of meshDivisions) {
    const model = createCSTManufacturedSolutionModel(divisions, formulation, distortionAmplitude);
    const result = solveCST2DSparse(model, formulation, { tolerance: 1e-10 });
    const relativeL2DisplacementError = computeRelativeL2DisplacementError(model, result.displacement);
    const errorNorms = computeCSTErrorNorms(model, result, formulation);
    const forceMetrics = computePlanarContinuumForceBalanceMetrics(model, result.forceBalance);
    const previous = rows[rows.length - 1];
    const observedL2Order = previous
      ? Math.log(previous.relativeL2DisplacementError / relativeL2DisplacementError)
        / Math.log(divisions / previous.divisions)
      : null;
    rows.push({
      divisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      freeDofs: 2 * (divisions - 1) * (divisions - 1),
      relativeL2DisplacementError,
      ...errorNorms,
      observedL2Order,
      relativeResidual: result.solver.relativeResidual,
      forceBalance: forceMetrics.absoluteResidual,
      forceBalanceReference: forceMetrics.referenceForce,
      relativeForceBalance: forceMetrics.relativeResidual,
      momentBalanceResidual: result.momentBalance.residual,
      iterations: result.solver.iterations
    });
  }
  return rows;
}
