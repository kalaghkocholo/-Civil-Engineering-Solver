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
function q4StressSamples(model: PlaneStressQ4Model, displacement: Record<string, { ux: number; uy: number }>,
  resolution: CookMembraneResolution, formulation: Q4ElementFormulation): CookMembraneStressSample[] {
  const nodeMap = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  return stressSampleCoordinates().map(sample => {
    const cell = sampleCell(sample.xi, sample.eta, resolution);
    const element = model.elements[cell.j * resolution.divisionsX + cell.i];
    const nodes = element.nodes.map(id => nodeMap.get(id)!) as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
    const ue = element.nodes.flatMap(id => [displacement[id].ux, displacement[id].uy]) as [number, number, number, number, number, number, number, number];
    const state = formulation === "pian-sumihara"
      ? evaluateQ4PianSumiharaStateAtNaturalPoint(nodes, computeQ4PianSumiharaElementMatrices(nodes, material, "plane-stress"),
          ue, material, cell.localXi, cell.localEta, "plane-stress")
      : formulation === "eas5"
        ? evaluateQ4EAS5StateAtNaturalPoint(nodes, computeQ4EAS5ElementMatrices(nodes, material, "plane-stress"),
            ue, material, cell.localXi, cell.localEta, "plane-stress")
        : evaluateQ4ElementStateAtNaturalPoint(nodes, material, ue, cell.localXi, cell.localEta, "plane-stress");
    return { ...sample, sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
  });
}
function q8StressSamples(model: Q8Model2D, displacement: Record<string, { ux: number; uy: number }>,
  resolution: CookMembraneResolution): CookMembraneStressSample[] {
  const nodeMap = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  return stressSampleCoordinates().map(sample => {
    const cell = sampleCell(sample.xi, sample.eta, resolution);
    const element = model.elements[cell.j * resolution.divisionsX + cell.i];
    const nodes = element.nodes.map(id => nodeMap.get(id)!) as [
      typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number],
      typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]
    ];
    const ue = element.nodes.flatMap(id => [displacement[id].ux, displacement[id].uy]) as [
      number, number, number, number, number, number, number, number,
      number, number, number, number, number, number, number, number
    ];
    const state = evaluateQ8ElementStateAtNaturalPoint(nodes, material, ue, cell.localXi, cell.localEta, "plane-stress");
    return { ...sample, sx: state.stress.sx, sy: state.stress.sy, txy: state.stress.txy, vonMises: state.vonMises };
  });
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
): CookMembraneFamilyResult {
  const { model, tipNodeId } = createMatchedCookMembraneQ4Model(resolution);
  const result = solveQ4_2DSparse(model, "plane-stress", {
    linearSolver: "sparse-direct", ordering: "rcm", elementFormulation: formulation
  });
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
    stressSamples: q4StressSamples(model, result.displacement, resolution, formulation),
    stressTensorRelativeErrorToFineQ8Reference: null,
    vonMisesRelativeErrorToFineQ8Reference: null,
    stressChangeToNextRefinement: null
  };
}

function solveQ8Cook(resolution: CookMembraneResolution): CookMembraneFamilyResult {
  const { model, tipNodeId } = createMatchedCookMembraneQ8Model(resolution);
  const result = solveQ8_2D(model, "plane-stress", { maxDof: 4000 });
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
    stressSamples: q8StressSamples(model, result.displacement, resolution),
    stressTensorRelativeErrorToFineQ8Reference: null,
    vonMisesRelativeErrorToFineQ8Reference: null,
    stressChangeToNextRefinement: null
  };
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
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    for (const result of [...row.q4, row.q8]) {
      result.stressTensorRelativeErrorToFineQ8Reference = stressTensorRelativeDifference(result.stressSamples, finestQ8Reference);
      result.vonMisesRelativeErrorToFineQ8Reference = vonMisesRelativeDifference(result.stressSamples, finestQ8Reference);
    }
    if (index < rows.length - 1) {
      const next = rows[index + 1];
      for (let k = 0; k < 3; k++) {
        row.q4[k].stressChangeToNextRefinement = stressTensorRelativeDifference(row.q4[k].stressSamples, next.q4[k].stressSamples);
      }
      row.q8.stressChangeToNextRefinement = stressTensorRelativeDifference(row.q8.stressSamples, next.q8.stressSamples);
    }
  }
  return {
    reference: "Cook membrane canonical loaded-edge midpoint vertical displacement",
    referenceTipUy: COOK_MEMBRANE_Q8_REFERENCE_TIP_UY,
    stressReference: "Finest matched-DOF Q8 level; numerical comparison reference, not an exact elasticity solution.",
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
