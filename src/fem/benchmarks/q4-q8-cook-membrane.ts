import type { PlaneStressQ4Model, Q8Model2D } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { Q4ElementFormulation } from "../plane-stress-q4";
import { solveQ8_2D } from "../q8-global";
import { evaluateQ4ElementStateAtNaturalPoint } from "../q4-element";
import { computeQ4PianSumiharaElementMatrices, evaluateQ4PianSumiharaStateAtNaturalPoint } from "../q4-pian-sumihara";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "../q4-eas5";
import { evaluateQ8ElementStateAtNaturalPoint } from "../q8-element";

export const COOK_MEMBRANE_Q8_REFERENCE_TIP_UY = 23.9642;

export type CookMembraneResolution = { divisionsX: number; divisionsY: number };
export type CookMembraneStressSample = { xi: number; eta: number; x: number; y: number; sx: number; sy: number; txy: number; vonMises: number };
export type CookMembraneFamilyResult = {
  family: "Q4" | "Q8";
  formulation: "standard" | "pian-sumihara" | "eas5" | "q8-isoparametric";
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  tipUy: number;
  relativeErrorToReference: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  freeDofResidual: number;
  linearSolverRelativeResidual: number;
  solverMethod: "sparse-direct-cholesky" | "sparse-cholesky" | "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg";
  factorNonzeros: number;
  stressSamples: CookMembraneStressSample[];
  stressTensorRelativeErrorToFineQ8Reference: number | null;
  vonMisesRelativeErrorToFineQ8Reference: number | null;
  stressChangeToNextRefinement: number | null;
  integratedStressL2ErrorToFineQ8Reference: number | null;
  integratedStressEnergyErrorToFineQ8Reference: number | null;
  integratedStressL2ChangeToNextRefinement: number | null;
  integratedStressEnergyChangeToNextRefinement: number | null;
  integratedStressL2ErrorToRefinedQ8Reference: number | null;
  integratedStressEnergyErrorToRefinedQ8Reference: number | null;
};

type CookStressState = { sx: number; sy: number; txy: number; vonMises: number };
type CookSolvedResult = CookMembraneFamilyResult & {
  evaluateStressAtParentPoint: (xi: number, eta: number) => CookStressState;
};
export type CookMembraneMatchedRow = {
  q4: CookMembraneFamilyResult[];
  q8: CookMembraneFamilyResult;
  dofGapByQ4Formulation: Record<"standard" | "pian-sumihara" | "eas5", number>;
};
export type CookMembraneQ4Q8Study = {
  reference: "Cook membrane canonical loaded-edge midpoint vertical displacement";
  referenceTipUy: number;
  stressReference: string;
  stressIntegration: string;
  stressQuadratureSensitivity: {
    maxRelativeL2Difference3To4: number;
    maxRelativeEnergyDifference3To4: number;
    maxRelativeL2Difference4To5: number;
    maxRelativeEnergyDifference4To5: number;
  };
  refinedStressReference: {
    divisionsX: number;
    divisionsY: number;
    nodalDofs: number;
    solverDofs: number;
    linearSolverRelativeResidual: number;
    forceBalanceRelative: number;
    momentBalanceRelative: number;
    integratedL2DifferenceFromPreviousQ8: number;
    integratedEnergyDifferenceFromPreviousQ8: number;
  };
  sampleCoordinates: Array<{ xi: number; eta: number; x: number; y: number }>;
  assumptions: string[];
  rows: CookMembraneMatchedRow[];
};

const LENGTH = 48;
const LEFT_HEIGHT = 44;
const RIGHT_HEIGHT = 16;
const TOTAL_TIP_LOAD = 1;
const MATERIAL = { id: "cook-q4-q8", E: 1, nu: 1 / 3, thickness: 1 };

function point(xi: number, eta: number) {
  return {
    x: LENGTH * xi,
    y: LEFT_HEIGHT * xi + LEFT_HEIGHT * eta - (LEFT_HEIGHT - RIGHT_HEIGHT) * xi * eta
  };
}

function validateResolution(resolution: CookMembraneResolution, family: string) {
  if (!Number.isSafeInteger(resolution.divisionsX) || resolution.divisionsX < 1
    || !Number.isSafeInteger(resolution.divisionsY) || resolution.divisionsY < 2
    || resolution.divisionsY % 2 !== 0) {
    throw new Error(`${family} Cook membrane divisions require positive X and even Y >= 2.`);
  }
}

export function createMatchedCookMembraneQ4Model(resolution: CookMembraneResolution): {
  model: PlaneStressQ4Model; tipNodeId: string;
} {
  validateResolution(resolution, "Q4");
  const { divisionsX: nx, divisionsY: ny } = resolution;
  const id = (i: number, j: number) => `Q4N${i}_${j}`;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    nodes.push({ id: id(i, j), ...point(i / nx, j / ny) });
  }
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    elements.push({
      id: `Q4E${elements.length + 1}`,
      nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
      material: MATERIAL.id
    });
  }
  const rightElements = elements.filter(element =>
    element.nodes[1] === id(nx, Number(element.nodes[1].split("_")[1]))
    && element.nodes[2].startsWith(`Q4N${nx}_`)
  );
  return {
    model: {
      nodes, elements, materials: [MATERIAL], loads: [],
      supports: nodes.filter(node => node.id.startsWith("Q4N0_")).map(node => ({ node: node.id, ux: 0, uy: 0 })),
      edgeTractions: rightElements.map(element => ({
        id: `cook-q4-load-${element.id}`, element: element.id, edge: 1, tx: 0,
        ty: TOTAL_TIP_LOAD / (RIGHT_HEIGHT * MATERIAL.thickness)
      })),
      bodyForces: []
    },
    tipNodeId: id(nx, ny / 2)
  };
}

export function createMatchedCookMembraneQ8Model(resolution: CookMembraneResolution): {
  model: Q8Model2D; tipNodeId: string;
} {
  validateResolution(resolution, "Q8");
  const { divisionsX: nx, divisionsY: ny } = resolution;
  const id = (i: number, j: number) => `Q8N${i}_${j}`;
  const nodes: Q8Model2D["nodes"] = [];
  for (let j = 0; j <= 2 * ny; j++) for (let i = 0; i <= 2 * nx; i++) {
    // Serendipity Q8 has corner and midside nodes, but no element-centre nodes.
    if (i % 2 === 1 && j % 2 === 1) continue;
    nodes.push({ id: id(i, j), ...point(i / (2 * nx), j / (2 * ny)) });
  }
  const elements: Q8Model2D["elements"] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = 2 * i, y = 2 * j;
    elements.push({
      id: `Q8E${elements.length + 1}`,
      nodes: [
        id(x, y), id(x + 2, y), id(x + 2, y + 2), id(x, y + 2),
        id(x + 1, y), id(x + 2, y + 1), id(x + 1, y + 2), id(x, y + 1)
      ],
      material: MATERIAL.id
    });
  }
  const rightElements = elements.filter(element => element.nodes[1] === id(2 * nx, Number(element.nodes[1].split("_")[1])));
  return {
    model: {
      nodes, elements, materials: [MATERIAL], loads: [],
      supports: nodes.filter(node => node.id.startsWith("Q8N0_")).map(node => ({ node: node.id, ux: 0, uy: 0 })),
      edgeTractions: rightElements.map(element => ({
        id: `cook-q8-load-${element.id}`, element: element.id, edge: 1, tx: 0,
        ty: TOTAL_TIP_LOAD / (RIGHT_HEIGHT * MATERIAL.thickness)
      })),
      edgePressures: [], bodyForces: []
    },
    tipNodeId: id(2 * nx, ny)
  };
}

const STRESS_SAMPLE_COORDINATES = [0.17, 0.33, 0.51, 0.69, 0.85] as const;
const FIXED_STRESS_SAMPLE_PARENTS = STRESS_SAMPLE_COORDINATES.flatMap(xi =>
  STRESS_SAMPLE_COORDINATES.map(eta => ({ xi, eta }))
);
function stressSampleCoordinates() {
  return FIXED_STRESS_SAMPLE_PARENTS.map(({ xi, eta }) => ({ xi, eta, ...point(xi, eta) }));
}
function sampleCell(xi: number, eta: number, resolution: CookMembraneResolution) {
  const i = Math.min(resolution.divisionsX - 1, Math.floor(xi * resolution.divisionsX));
  const j = Math.min(resolution.divisionsY - 1, Math.floor(eta * resolution.divisionsY));
  return { i, j, localXi: 2 * (xi * resolution.divisionsX - i) - 1,
    localEta: 2 * (eta * resolution.divisionsY - j) - 1 };
}
function createQ4StressEvaluator(
  model: PlaneStressQ4Model,
  displacement: Record<string, { ux: number; uy: number }>,
  resolution: CookMembraneResolution,
  formulation: Q4ElementFormulation
): (xi: number, eta: number) => CookStressState {
  const nodeMap = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const elementEvaluators = model.elements.map(element => {
    const nodes = element.nodes.map(id => nodeMap.get(id)!) as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
    const ue = element.nodes.flatMap(id => [displacement[id].ux, displacement[id].uy]) as [number, number, number, number, number, number, number, number];
    if (formulation === "pian-sumihara") {
      const matrices = computeQ4PianSumiharaElementMatrices(nodes, material, "plane-stress");
      return (xi: number, eta: number): CookStressState => {
        const state = evaluateQ4PianSumiharaStateAtNaturalPoint(nodes, matrices, ue, material, xi, eta, "plane-stress");
        return { sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
      };
    }
    if (formulation === "eas5") {
      const matrices = computeQ4EAS5ElementMatrices(nodes, material, "plane-stress");
      return (xi: number, eta: number): CookStressState => {
        const state = evaluateQ4EAS5StateAtNaturalPoint(nodes, matrices, ue, material, xi, eta, "plane-stress");
        return { sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
      };
    }
    return (xi: number, eta: number): CookStressState => {
      const state = evaluateQ4ElementStateAtNaturalPoint(nodes, material, ue, xi, eta, "plane-stress");
      return { sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
    };
  });
  return (xi, eta) => {
    const cell = sampleCell(xi, eta, resolution);
    return elementEvaluators[cell.j * resolution.divisionsX + cell.i](cell.localXi, cell.localEta);
  };
}
function createQ8StressEvaluator(
  model: Q8Model2D,
  displacement: Record<string, { ux: number; uy: number }>,
  resolution: CookMembraneResolution
): (xi: number, eta: number) => CookStressState {
  const nodeMap = new Map(model.nodes.map(node => [node.id, node]));
  const elementEvaluators = model.elements.map(element => {
    const nodes = element.nodes.map(id => nodeMap.get(id)!) as [
      typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number],
      typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]
    ];
    const ue = element.nodes.flatMap(id => [displacement[id].ux, displacement[id].uy]) as [
      number, number, number, number, number, number, number, number,
      number, number, number, number, number, number, number, number
    ];
    return (xi: number, eta: number): CookStressState => {
      const state = evaluateQ8ElementStateAtNaturalPoint(nodes, model.materials[0], ue, xi, eta, "plane-stress");
      return { sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
    };
  });
  return (xi, eta) => {
    const cell = sampleCell(xi, eta, resolution);
    return elementEvaluators[cell.j * resolution.divisionsX + cell.i](cell.localXi, cell.localEta);
  };
}
function stressSamplesFromEvaluator(
  evaluate: (xi: number, eta: number) => CookStressState
): CookMembraneStressSample[] {
  return stressSampleCoordinates().map(sample => ({ ...sample, ...evaluate(sample.xi, sample.eta) }));
}
function stressTensorRelativeDifference(candidate: CookMembraneStressSample[], reference: CookMembraneStressSample[]): number {
  let numerator = 0, denominator = 0;
  for (let i = 0; i < candidate.length; i++) {
    const a = candidate[i], b = reference[i];
    numerator += (a.sx - b.sx) ** 2 + (a.sy - b.sy) ** 2 + 2 * (a.txy - b.txy) ** 2;
    denominator += b.sx ** 2 + b.sy ** 2 + 2 * b.txy ** 2;
  }
  if (!(denominator > Number.MIN_VALUE)) throw new Error("Cook stress reference norm is too small.");
  return Math.sqrt(numerator / denominator);
}
function vonMisesRelativeDifference(candidate: CookMembraneStressSample[], reference: CookMembraneStressSample[]): number {
  let numerator = 0, denominator = 0;
  for (let i = 0; i < candidate.length; i++) {
    numerator += (candidate[i].vonMises - reference[i].vonMises) ** 2;
    denominator += reference[i].vonMises ** 2;
  }
  if (!(denominator > Number.MIN_VALUE)) throw new Error("Cook von Mises reference norm is too small.");
  return Math.sqrt(numerator / denominator);
}

function solveQ4Cook(
  resolution: CookMembraneResolution,
  formulation: Q4ElementFormulation
): CookSolvedResult {
  const { model, tipNodeId } = createMatchedCookMembraneQ4Model(resolution);
  const result = solveQ4_2DSparse(model, "plane-stress", {
    linearSolver: "sparse-direct", ordering: "rcm", elementFormulation: formulation
  });
  const evaluateStressAtParentPoint = createQ4StressEvaluator(model, result.displacement, resolution, formulation);
  return {
    family: "Q4", formulation, ...resolution,
    nodes: model.nodes.length, elements: model.elements.length,
    nodalDofs: result.dofAccounting.nodalDofs, solverDofs: result.dofAccounting.solverDofs,
    tipUy: result.displacement[tipNodeId].uy,
    relativeErrorToReference: Math.abs(result.displacement[tipNodeId].uy - COOK_MEMBRANE_Q8_REFERENCE_TIP_UY) / COOK_MEMBRANE_Q8_REFERENCE_TIP_UY,
    forceBalanceRelative: result.forceBalance.resultant / TOTAL_TIP_LOAD,
    momentBalanceRelative: Math.abs(result.momentBalance.residual) / (TOTAL_TIP_LOAD * LENGTH),
    freeDofResidual: result.freeDofResidual,
    linearSolverRelativeResidual: result.solver.relativeResidual,
    solverMethod: result.solver.method,
    factorNonzeros: result.solver.factorNonzeros ?? 0,
    stressSamples: stressSamplesFromEvaluator(evaluateStressAtParentPoint),
    stressTensorRelativeErrorToFineQ8Reference: null,
    vonMisesRelativeErrorToFineQ8Reference: null,
    stressChangeToNextRefinement: null,
    integratedStressL2ErrorToFineQ8Reference: null,
    integratedStressEnergyErrorToFineQ8Reference: null,
    integratedStressL2ChangeToNextRefinement: null,
    integratedStressEnergyChangeToNextRefinement: null,
    integratedStressL2ErrorToRefinedQ8Reference: null,
    integratedStressEnergyErrorToRefinedQ8Reference: null,
    evaluateStressAtParentPoint
  };
}

function solveQ8Cook(resolution: CookMembraneResolution): CookSolvedResult {
  const { model, tipNodeId } = createMatchedCookMembraneQ8Model(resolution);
  const result = solveQ8_2D(model, "plane-stress", { maxDof: 4000 });
  const evaluateStressAtParentPoint = createQ8StressEvaluator(model, result.displacement, resolution);
  return {
    family: "Q8", formulation: "q8-isoparametric", ...resolution,
    nodes: model.nodes.length, elements: model.elements.length,
    nodalDofs: result.dofAccounting.nodalDofs, solverDofs: result.dofAccounting.solverDofs,
    tipUy: result.displacement[tipNodeId].uy,
    relativeErrorToReference: Math.abs(result.displacement[tipNodeId].uy - COOK_MEMBRANE_Q8_REFERENCE_TIP_UY) / COOK_MEMBRANE_Q8_REFERENCE_TIP_UY,
    forceBalanceRelative: result.forceBalance.resultant / TOTAL_TIP_LOAD,
    momentBalanceRelative: Math.abs(result.momentBalance.residual) / (TOTAL_TIP_LOAD * LENGTH),
    freeDofResidual: result.freeDofResidual,
    linearSolverRelativeResidual: result.solver.relativeResidual,
    solverMethod: "sparse-cholesky",
    factorNonzeros: result.solver.factorNonzeros,
    stressSamples: stressSamplesFromEvaluator(evaluateStressAtParentPoint),
    stressTensorRelativeErrorToFineQ8Reference: null,
    vonMisesRelativeErrorToFineQ8Reference: null,
    stressChangeToNextRefinement: null,
    integratedStressL2ErrorToFineQ8Reference: null,
    integratedStressEnergyErrorToFineQ8Reference: null,
    integratedStressL2ChangeToNextRefinement: null,
    integratedStressEnergyChangeToNextRefinement: null,
    integratedStressL2ErrorToRefinedQ8Reference: null,
    integratedStressEnergyErrorToRefinedQ8Reference: null,
    evaluateStressAtParentPoint
  };
}

const OVERLAY_GAUSS_4 = [
  { point: -0.8611363115940526, weight: 0.3478548451374538 },
  { point: -0.3399810435848563, weight: 0.6521451548625461 },
  { point: 0.3399810435848563, weight: 0.6521451548625461 },
  { point: 0.8611363115940526, weight: 0.3478548451374538 }
] as const;
const OVERLAY_GAUSS_5 = [
  { point: -0.906179845938664, weight: 0.2369268850561891 },
  { point: -0.5384693101056831, weight: 0.4786286704993665 },
  { point: 0, weight: 0.5688888888888889 },
  { point: 0.5384693101056831, weight: 0.4786286704993665 },
  { point: 0.906179845938664, weight: 0.2369268850561891 }
] as const;
const OVERLAY_GAUSS_3 = [
  { point: -0.7745966692414834, weight: 0.5555555555555556 },
  { point: 0, weight: 0.8888888888888888 },
  { point: 0.7745966692414834, weight: 0.5555555555555556 }
] as const;


function mergedMeshBreakpoints(first: number, second: number): number[] {
  const values = [
    ...Array.from({ length: first + 1 }, (_, index) => index / first),
    ...Array.from({ length: second + 1 }, (_, index) => index / second)
  ].sort((a, b) => a - b);
  return values.filter((value, index) => index === 0 || Math.abs(value - values[index - 1]) > 1e-12);
}

function integratedStressDifference(
  candidate: CookSolvedResult,
  reference: CookSolvedResult,
  quadrature: readonly { point: number; weight: number }[] = OVERLAY_GAUSS_4
): { l2: number; energy: number } {
  // Integrate on the exact overlay partition of both structured meshes so no quadrature
  // cell crosses an element boundary in either stress field.
  const xiBreaks = mergedMeshBreakpoints(candidate.divisionsX, reference.divisionsX);
  const etaBreaks = mergedMeshBreakpoints(candidate.divisionsY, reference.divisionsY);
  let l2Numerator = 0, l2Denominator = 0;
  let energyNumerator = 0, energyDenominator = 0;
  const nu = MATERIAL.nu;
  const complianceNorm = (stress: CookStressState) =>
    stress.sx ** 2 + stress.sy ** 2 - 2 * nu * stress.sx * stress.sy
      + 2 * (1 + nu) * stress.txy ** 2;
  for (let ix = 0; ix < xiBreaks.length - 1; ix++) {
    const xi0 = xiBreaks[ix], xi1 = xiBreaks[ix + 1];
    const xiMid = (xi0 + xi1) / 2, xiHalf = (xi1 - xi0) / 2;
    for (let iy = 0; iy < etaBreaks.length - 1; iy++) {
      const eta0 = etaBreaks[iy], eta1 = etaBreaks[iy + 1];
      const etaMid = (eta0 + eta1) / 2, etaHalf = (eta1 - eta0) / 2;
      for (const gx of quadrature) for (const gy of quadrature) {
        const xi = xiMid + xiHalf * gx.point;
        const eta = etaMid + etaHalf * gy.point;
        const a = candidate.evaluateStressAtParentPoint(xi, eta);
        const b = reference.evaluateStressAtParentPoint(xi, eta);
        const dsx = a.sx - b.sx, dsy = a.sy - b.sy, dtxy = a.txy - b.txy;
        const areaWeight = gx.weight * gy.weight * xiHalf * etaHalf
          * LENGTH * (LEFT_HEIGHT - (LEFT_HEIGHT - RIGHT_HEIGHT) * xi) * MATERIAL.thickness;
        l2Numerator += areaWeight * (dsx ** 2 + dsy ** 2 + 2 * dtxy ** 2);
        l2Denominator += areaWeight * (b.sx ** 2 + b.sy ** 2 + 2 * b.txy ** 2);
        energyNumerator += areaWeight * complianceNorm({ sx: dsx, sy: dsy, txy: dtxy, vonMises: 0 });
        energyDenominator += areaWeight * complianceNorm(b);
      }
    }
  }
  if (!(l2Denominator > Number.MIN_VALUE) || !(energyDenominator > Number.MIN_VALUE)) {
    throw new Error("Cook membrane integrated stress reference norm is too small.");
  }
  return { l2: Math.sqrt(l2Numerator / l2Denominator), energy: Math.sqrt(energyNumerator / energyDenominator) };
}

export function runMatchedDofCookMembraneQ4Q8Study(
  pairs: Array<{ q4: CookMembraneResolution; q8: CookMembraneResolution }> = [
    { q4: { divisionsX: 3, divisionsY: 4 }, q8: { divisionsX: 2, divisionsY: 2 } },
    { q4: { divisionsX: 8, divisionsY: 6 }, q8: { divisionsX: 4, divisionsY: 4 } },
    { q4: { divisionsX: 12, divisionsY: 12 }, q8: { divisionsX: 8, divisionsY: 6 } },
    { q4: { divisionsX: 28, divisionsY: 28 }, q8: { divisionsX: 18, divisionsY: 14 } }
  ]
): CookMembraneQ4Q8Study {
  if (!Array.isArray(pairs) || pairs.length === 0) throw new Error("Cook membrane Q4/Q8 study requires at least one matched pair.");
  const rows = pairs.map(pair => {
    const q4 = (["standard", "pian-sumihara", "eas5"] as const).map(formulation => solveQ4Cook(pair.q4, formulation));
    const q8 = solveQ8Cook(pair.q8);
    return {
      q4, q8,
      dofGapByQ4Formulation: Object.fromEntries(q4.map(row => [
        row.formulation,
        Math.abs(row.nodalDofs - q8.nodalDofs) / Math.max(row.nodalDofs, q8.nodalDofs)
      ])) as Record<"standard" | "pian-sumihara" | "eas5", number>
    };
  });
  const finestQ8Reference = rows[rows.length - 1].q8.stressSamples;
  const refinedQ8Reference = solveQ8Cook({ divisionsX: 24, divisionsY: 20 });
  const referenceRefinementDifference = integratedStressDifference(rows[rows.length - 1].q8, refinedQ8Reference);
  const quadratureDeltas = { maxRelativeL2Difference3To4: 0, maxRelativeEnergyDifference3To4: 0,
    maxRelativeL2Difference4To5: 0, maxRelativeEnergyDifference4To5: 0 };
  for (const result of rows.flatMap(row => [...row.q4, row.q8])) {
    const q3 = integratedStressDifference(result, refinedQ8Reference, OVERLAY_GAUSS_3);
    const q4 = integratedStressDifference(result, refinedQ8Reference, OVERLAY_GAUSS_4);
    const q5 = integratedStressDifference(result, refinedQ8Reference, OVERLAY_GAUSS_5);
    quadratureDeltas.maxRelativeL2Difference3To4 = Math.max(quadratureDeltas.maxRelativeL2Difference3To4,
      Math.abs(q3.l2 - q4.l2) / Math.max(Math.abs(q4.l2), 1e-14));
    quadratureDeltas.maxRelativeEnergyDifference3To4 = Math.max(quadratureDeltas.maxRelativeEnergyDifference3To4,
      Math.abs(q3.energy - q4.energy) / Math.max(Math.abs(q4.energy), 1e-14));
    quadratureDeltas.maxRelativeL2Difference4To5 = Math.max(quadratureDeltas.maxRelativeL2Difference4To5,
      Math.abs(q4.l2 - q5.l2) / Math.max(Math.abs(q4.l2), 1e-14));
    quadratureDeltas.maxRelativeEnergyDifference4To5 = Math.max(quadratureDeltas.maxRelativeEnergyDifference4To5,
      Math.abs(q4.energy - q5.energy) / Math.max(Math.abs(q4.energy), 1e-14));
  }
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    for (const result of [...row.q4, row.q8]) {
      result.stressTensorRelativeErrorToFineQ8Reference = stressTensorRelativeDifference(result.stressSamples, finestQ8Reference);
      result.vonMisesRelativeErrorToFineQ8Reference = vonMisesRelativeDifference(result.stressSamples, finestQ8Reference);
      const integrated = integratedStressDifference(result, rows[rows.length - 1].q8);
      result.integratedStressL2ErrorToFineQ8Reference = integrated.l2;
      result.integratedStressEnergyErrorToFineQ8Reference = integrated.energy;
      const refinedIntegrated = integratedStressDifference(result, refinedQ8Reference);
      result.integratedStressL2ErrorToRefinedQ8Reference = refinedIntegrated.l2;
      result.integratedStressEnergyErrorToRefinedQ8Reference = refinedIntegrated.energy;
    }
    if (index < rows.length - 1) {
      const next = rows[index + 1];
      for (let k = 0; k < 3; k++) {
        row.q4[k].stressChangeToNextRefinement = stressTensorRelativeDifference(row.q4[k].stressSamples, next.q4[k].stressSamples);
        const integratedChange = integratedStressDifference(row.q4[k], next.q4[k]);
        row.q4[k].integratedStressL2ChangeToNextRefinement = integratedChange.l2;
        row.q4[k].integratedStressEnergyChangeToNextRefinement = integratedChange.energy;
      }
      row.q8.stressChangeToNextRefinement = stressTensorRelativeDifference(row.q8.stressSamples, next.q8.stressSamples);
      const integratedChange = integratedStressDifference(row.q8, next.q8);
      row.q8.integratedStressL2ChangeToNextRefinement = integratedChange.l2;
      row.q8.integratedStressEnergyChangeToNextRefinement = integratedChange.energy;
    }
  }
  return {
    reference: "Cook membrane canonical loaded-edge midpoint vertical displacement",
    referenceTipUy: COOK_MEMBRANE_Q8_REFERENCE_TIP_UY,
    stressReference: "Finest matched-DOF Q8 level; numerical comparison reference, not an exact elasticity solution.",
    stressIntegration: "Area-weighted 4×4 Gauss integration on the exact overlay partition of each candidate/reference mesh pair; includes the bilinear geometry Jacobian and thickness.",
    stressQuadratureSensitivity: quadratureDeltas,
    refinedStressReference: {
      divisionsX: refinedQ8Reference.divisionsX,
      divisionsY: refinedQ8Reference.divisionsY,
      nodalDofs: refinedQ8Reference.nodalDofs,
      solverDofs: refinedQ8Reference.solverDofs,
      linearSolverRelativeResidual: refinedQ8Reference.linearSolverRelativeResidual,
      forceBalanceRelative: refinedQ8Reference.forceBalanceRelative,
      momentBalanceRelative: refinedQ8Reference.momentBalanceRelative,
      integratedL2DifferenceFromPreviousQ8: referenceRefinementDifference.l2,
      integratedEnergyDifferenceFromPreviousQ8: referenceRefinementDifference.energy
    },
    sampleCoordinates: stressSampleCoordinates(),
    assumptions: [
      "Q4 and Q8 use the same bilinear physical trapezoid map, isotropic plane-stress material, fixed left edge and uniform right-edge traction.",
      "Q8 geometry is isoparametric with corner and midside nodes sampled from the same bilinear map.",
      "Each Q4/Q8 pair is selected by global nodal displacement DOF proximity, not equal element count.",
      "The canonical 23.9642 tip displacement is a literature benchmark target; it is not a substitute for a full reference solution or independent verification.",
      "Stress is evaluated at 25 identical physical interior points on a fixed 5×5 parametric grid using each formulation own stress field, not by comparing unlike Gauss-point clouds.",
      "The finest Q8 mesh is only a numerical stress comparison reference, not an exact 2D elasticity solution or certified stress bound.",
      "Adjacent-level stress changes are reported separately from differences to the finest numerical reference."
    ],
    rows
  };
}
