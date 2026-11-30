import type { PlaneStressQ4Model, Q8Model2D } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { Q4ElementFormulation } from "../plane-stress-q4";
import { solveQ8_2D } from "../q8-global";

export const COOK_MEMBRANE_Q8_REFERENCE_TIP_UY = 23.9642;

export type CookMembraneResolution = { divisionsX: number; divisionsY: number };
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
};
export type CookMembraneMatchedRow = {
  q4: CookMembraneFamilyResult[];
  q8: CookMembraneFamilyResult;
  dofGapByQ4Formulation: Record<"standard" | "pian-sumihara" | "eas5", number>;
};
export type CookMembraneQ4Q8Study = {
  reference: "Cook membrane canonical loaded-edge midpoint vertical displacement";
  referenceTipUy: number;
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
    factorNonzeros: result.solver.factorNonzeros ?? 0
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
    factorNonzeros: result.solver.factorNonzeros
  };
}

export function runMatchedDofCookMembraneQ4Q8Study(
  pairs: Array<{ q4: CookMembraneResolution; q8: CookMembraneResolution }> = [
    { q4: { divisionsX: 3, divisionsY: 4 }, q8: { divisionsX: 2, divisionsY: 2 } },
    { q4: { divisionsX: 8, divisionsY: 6 }, q8: { divisionsX: 4, divisionsY: 4 } },
    { q4: { divisionsX: 12, divisionsY: 12 }, q8: { divisionsX: 8, divisionsY: 6 } }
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
  return {
    reference: "Cook membrane canonical loaded-edge midpoint vertical displacement",
    referenceTipUy: COOK_MEMBRANE_Q8_REFERENCE_TIP_UY,
    assumptions: [
      "Q4 and Q8 use the same bilinear physical trapezoid map, isotropic plane-stress material, fixed left edge and uniform right-edge traction.",
      "Q8 geometry is isoparametric with corner and midside nodes sampled from the same bilinear map.",
      "Each Q4/Q8 pair is selected by global nodal displacement DOF proximity, not equal element count.",
      "The canonical 23.9642 tip displacement is a literature benchmark target; it is not a substitute for a full reference solution or independent verification.",
      "Displacement convergence and global equilibrium are assessed; no pointwise Q4/Q8 stress superiority is inferred by this study."
    ],
    rows
  };
}
