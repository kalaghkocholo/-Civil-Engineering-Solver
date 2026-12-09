import type { Node2D, PlaneStressQ4Model } from "../../domain/model";
import { generateStructuredQ4Rectangle } from "../mesh-generator";
import { solveQ4_2D, MAX_Q4_DENSE_DOF, type Q4ElementFormulation } from "../plane-stress-q4";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

export type Q4CantileverOptions = {
  length?: number;
  height?: number;
  thickness?: number;
  youngsModulus?: number;
  poissonRatio?: number;
  tipLoad?: number;
  shearCorrection?: number;
  elementFormulation?: Q4ElementFormulation;
};

export type Q4CantileverResolution = {
  divisionsX: number;
  divisionsY: number;
};

export type Q4CantileverStudyRow = {
  divisionsX: number;
  divisionsY: number;
  elementFormulation: Q4ElementFormulation;
  nodes: number;
  elements: number;
  dofs: number;
  maximumElementEdgeLength: number;
  tipDeflection: number;
  tipDeflectionRelativeChangeFromPrevious: number | null;
  analyticalTimoshenkoDeflection: number;
  relativeDeflectionError: number;
  forceBalance: number;
  momentBalanceResidual: number;
  freeDofResidual: number;
  meshQuality: { minScaledJacobian: number; maxAspectRatio: number; maxSkewness: number; warningCount: number };
  solver: "dense-direct" | "sparse-ic0-pcg";
  iterations: number;
  relativeResidual: number | null;
  elapsedMs: number;
  structuralStiffnessNnzUpperBound: number;
  numericPayloadBytesLowerBound: number;
};

export type Q4CantileverStudy = {
  assumptions: {
    reference: "Timoshenko beam approximation";
    shearCorrection: number;
    elementFormulation: Q4ElementFormulation;
    note: string;
  };
  rows: Q4CantileverStudyRow[];
};

function validateOptions(options: Required<Q4CantileverOptions>): void {
  const values = [options.length, options.height, options.thickness, options.youngsModulus,
    options.poissonRatio, options.tipLoad, options.shearCorrection];
  if (!values.every(Number.isFinite) || options.length <= 0 || options.height <= 0
    || options.thickness <= 0 || options.youngsModulus <= 0 || options.tipLoad <= 0
    || options.poissonRatio <= -1 || options.poissonRatio >= 0.5
    || options.shearCorrection <= 0 || options.shearCorrection > 1) {
    throw new Error("Q4 cantilever benchmark requires positive dimensions, E and load, -1 < nu < 0.5, and 0 < shear correction <= 1.");
  }
}

function structuralStiffnessNnzUpperBound(model: PlaneStressQ4Model): number {
  const nodeIndex = new Map(model.nodes.map((node, index) => [node.id, index]));
  const columns = Array.from({ length: 2 * model.nodes.length }, () => new Set<number>());
  for (const element of model.elements) {
    const dofs = element.nodes.flatMap(id => {
      const index = nodeIndex.get(id);
      if (index === undefined) throw new Error("Q4 benchmark mesh contains an invalid element reference.");
      return [2 * index, 2 * index + 1];
    });
    for (const row of dofs) for (const column of dofs) columns[row].add(column);
  }
  return columns.reduce((sum, row) => sum + row.size, 0);
}

function createCantileverModel(
  divisionsX: number, divisionsY: number, options: Required<Q4CantileverOptions>
): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 2 || divisionsY % 2 !== 0) {
    throw new Error("Q4 cantilever mesh requires positive integer X divisions and an even Y division count >= 2.");
  }
  const material = {
    id: "Cantilever benchmark material",
    E: options.youngsModulus,
    nu: options.poissonRatio,
    thickness: options.thickness
  };
  const mesh = generateStructuredQ4Rectangle({
    width: options.length,
    height: options.height,
    divisionsX,
    divisionsY,
    materialId: material.id
  });
  const supports = mesh.nodes
    .filter((_, index) => index % (divisionsX + 1) === 0)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions = Array.from({ length: divisionsY }, (_, j) => ({
    id: "tip-traction-" + (j + 1),
    element: "Q" + (j * divisionsX + divisionsX),
    edge: 1 as const,
    tx: 0,
    ty: -options.tipLoad / (options.height * options.thickness)
  }));
  return { ...mesh, materials: [material], loads: [], supports, edgeTractions, bodyForces: [] };
}

/**
 * Diagnostic cantilever study. The Timoshenko value is a 1D beam approximation,
 * not an exact 2D elasticity solution or a design-code validation reference.
 */
export function runQ4CantileverStudy(
  resolutions: Q4CantileverResolution[] = [
    { divisionsX: 12, divisionsY: 4 },
    { divisionsX: 24, divisionsY: 8 }
  ],
  suppliedOptions: Q4CantileverOptions = {}
): Q4CantileverStudy {
  if (resolutions.length < 2) throw new Error("Q4 cantilever study requires at least two mesh resolutions.");
  const options: Required<Q4CantileverOptions> = {
    length: suppliedOptions.length ?? 4,
    height: suppliedOptions.height ?? 0.2,
    thickness: suppliedOptions.thickness ?? 0.1,
    youngsModulus: suppliedOptions.youngsModulus ?? 200e9,
    poissonRatio: suppliedOptions.poissonRatio ?? 0.3,
    tipLoad: suppliedOptions.tipLoad ?? 1_000,
    shearCorrection: suppliedOptions.shearCorrection ?? 5 / 6,
    elementFormulation: suppliedOptions.elementFormulation ?? "standard"
  };
  validateOptions(options);

  const area = options.height * options.thickness;
  const secondMoment = options.thickness * options.height ** 3 / 12;
  const shearModulus = options.youngsModulus / (2 * (1 + options.poissonRatio));
  const analyticalDeflection = options.tipLoad * options.length ** 3
    / (3 * options.youngsModulus * secondMoment)
    + options.tipLoad * options.length / (options.shearCorrection * shearModulus * area);
  if (!Number.isFinite(analyticalDeflection) || analyticalDeflection <= 0) {
    throw new Error("Q4 cantilever analytical reference is outside the finite numeric range.");
  }

  const rows = resolutions.map(resolution => {
    const model = createCantileverModel(resolution.divisionsX, resolution.divisionsY, options);
    const dofs = model.nodes.length * 2;
    const nodeById = new Map(model.nodes.map(node => [node.id, node]));
    let maximumElementEdgeLength = 0;
    for (const element of model.elements) {
      const vertices = element.nodes.map(id => nodeById.get(id));
      if (vertices.some(node => !node)) throw new Error("Cantilever Q4 mesh references a missing node.");
      const corners: [Node2D, Node2D, Node2D, Node2D] = [vertices[0]!, vertices[1]!, vertices[2]!, vertices[3]!];
      for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0]] as const) {
        maximumElementEdgeLength = Math.max(maximumElementEdgeLength,
          Math.hypot(corners[a].x - corners[b].x, corners[a].y - corners[b].y));
      }
    }
    const start = performance.now();
    const dense = dofs <= MAX_Q4_DENSE_DOF
      ? solveQ4_2D(model, "plane-stress", [], { elementFormulation: options.elementFormulation })
      : null;
    const sparse = dense ? null : solveQ4_2DSparse(model, "plane-stress", {
      tolerance: 1e-8, elementFormulation: options.elementFormulation
    });
    const elapsedMs = performance.now() - start;
    const solved = dense ?? sparse!;
    const centerRow = resolution.divisionsY / 2;
    const tipNodeId = "N" + (centerRow * (resolution.divisionsX + 1) + resolution.divisionsX + 1);
    const tipDeflection = Math.abs(solved.displacement[tipNodeId]?.uy ?? Number.NaN);
    if (!Number.isFinite(tipDeflection)) throw new Error("Q4 cantilever benchmark could not recover the centreline tip displacement.");
    const relativeDeflectionError = Math.abs(tipDeflection - analyticalDeflection) / analyticalDeflection;
    const nnzUpperBound = structuralStiffnessNnzUpperBound(model);
    return {
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      elementFormulation: solved.elementFormulation,
      nodes: model.nodes.length,
      elements: model.elements.length,
      dofs,
      maximumElementEdgeLength,
      tipDeflection,
      analyticalTimoshenkoDeflection: analyticalDeflection,
      relativeDeflectionError,
      forceBalance: solved.forceBalance.resultant,
      momentBalanceResidual: solved.momentBalance.residual,
      freeDofResidual: solved.freeDofResidual,
      meshQuality: {
        minScaledJacobian: solved.meshQuality.minScaledJacobian,
        maxAspectRatio: solved.meshQuality.maxAspectRatio,
        maxSkewness: solved.meshQuality.maxSkewness,
        warningCount: solved.meshQuality.warningCount
      },
      solver: dense ? "dense-direct" as const : "sparse-ic0-pcg" as const,
      iterations: sparse?.solver.iterations ?? 0,
      relativeResidual: sparse?.solver.relativeResidual ?? null,
      elapsedMs,
      structuralStiffnessNnzUpperBound: nnzUpperBound,
      // 8-byte coefficient + 4-byte column index only; excludes JS Map/object overhead and row storage.
      numericPayloadBytesLowerBound: nnzUpperBound * 12
    };
  });

  const rowsWithMeshChanges = rows.map((row, index) => ({
    ...row,
    tipDeflectionRelativeChangeFromPrevious: index === 0 ? null
      : Math.abs(row.tipDeflection - rows[index - 1].tipDeflection)
        / Math.max(Math.abs(row.tipDeflection), Math.abs(rows[index - 1].tipDeflection), 1e-30)
  }));
  return {
    assumptions: {
      reference: "Timoshenko beam approximation",
      shearCorrection: options.shearCorrection,
      elementFormulation: options.elementFormulation,
      note: "Uniform end traction is compared with a 1D Timoshenko beam estimate. End effects, 2D elasticity, mesh locking and discretization error are not removed; this is a diagnostic trend study, not an exact-solution proof. Maximum physical Q4 edge length and successive tip-deflection changes are reported; monotonic convergence is not assumed."
    },
    rows: rowsWithMeshChanges
  };
}
