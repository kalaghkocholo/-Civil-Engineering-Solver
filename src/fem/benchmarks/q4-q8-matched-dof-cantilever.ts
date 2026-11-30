import type { PlaneStressQ4Model, Q8Model2D } from "../../domain/model";
import { generateStructuredQ4Rectangle, generateStructuredQ8Rectangle } from "../mesh-generator";
import { solveQ4_2D, MAX_Q4_DENSE_DOF } from "../plane-stress-q4";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { q4ShapeFunctions } from "../q4-element";
import { computeQ8ElementMatrices, evaluateQ8ElementStateAtNaturalPoint, q8ShapeFunctions } from "../q8-element";
import { solveQ8_2D } from "../q8-global";

export type MatchedCantileverPair = {
  q4: { divisionsX: number; divisionsY: number };
  q8: { divisionsX: number; divisionsY: number };
};

export type MatchedCantileverFamilyResult = {
  family: "Q4" | "Q8";
  formulation: "standard" | "pian-sumihara" | "eas5" | "q8-isoparametric";
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  tipDeflection: number;
  analyticalTimoshenkoDeflection: number;
  relativeDeflectionError: number;
  stressRmsNormalizedError: number;
  stressMaximumNormalizedError: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  freeDofResidualRelative: number;
  linearSolverRelativeResidual: number | null;
  solverMethod: "dense-direct" | "sparse-pcg" | "sparse-direct" | "q8-sparse-cholesky";
  elapsedMs: number;
};

export type MatchedCantileverFormulationComparison = {
  q4Formulation: "standard" | "pian-sumihara" | "eas5";
  dofGap: number;
  lowerDofFamily: "Q4" | "Q8" | "equal";
  lowerDisplacementErrorFamily: "Q4" | "Q8" | "equal";
  lowerStressErrorFamily: "Q4" | "Q8" | "equal";
};

export type MatchedCantileverComparisonRow = {
  q4Standard: MatchedCantileverFamilyResult;
  q4PianSumihara: MatchedCantileverFamilyResult;
  q4Eas5: MatchedCantileverFamilyResult;
  q8: MatchedCantileverFamilyResult;
  formulationComparisons: MatchedCantileverFormulationComparison[];
};

export type MatchedCantileverComparison = {
  reference: "Timoshenko beam approximation";
  stressReference: "Euler-Bernoulli bending stress distribution";
  assumptions: string[];
  rows: MatchedCantileverComparisonRow[];
};

type BeamOptions = {
  length: number;
  height: number;
  thickness: number;
  youngsModulus: number;
  poissonRatio: number;
  tipLoad: number;
  shearCorrection: number;
};

const DEFAULT_OPTIONS: BeamOptions = {
  length: 4, height: 0.2, thickness: 0.1,
  youngsModulus: 200e9, poissonRatio: 0.3,
  tipLoad: 1_000, shearCorrection: 5 / 6
};

function validatePair(pair: MatchedCantileverPair): void {
  for (const [family, resolution] of [["Q4", pair.q4], ["Q8", pair.q8]] as const) {
    if (!Number.isSafeInteger(resolution.divisionsX) || resolution.divisionsX < 1
      || !Number.isSafeInteger(resolution.divisionsY) || resolution.divisionsY < 2
      || resolution.divisionsY % 2 !== 0) {
      throw new Error(`Matched cantilever ${family} divisions require positive integer X and even Y >= 2.`);
    }
  }
}

function buildQ4Model(pair: MatchedCantileverPair, options: BeamOptions): PlaneStressQ4Model {
  const material = { id: "matched-cantilever-material", E: options.youngsModulus, nu: options.poissonRatio, thickness: options.thickness };
  const mesh = generateStructuredQ4Rectangle({
    width: options.length, height: options.height,
    divisionsX: pair.q4.divisionsX, divisionsY: pair.q4.divisionsY, materialId: material.id
  });
  return {
    ...mesh, materials: [material], loads: [],
    supports: mesh.nodes.filter(node => Math.abs(node.x) <= 1e-12 * options.length)
      .map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: Array.from({ length: pair.q4.divisionsY }, (_, j) => ({
      id: `q4-tip-${j}`, element: `Q${j * pair.q4.divisionsX + pair.q4.divisionsX}`,
      edge: 1 as const, tx: 0, ty: -options.tipLoad / (options.height * options.thickness)
    })),
    bodyForces: []
  };
}

function buildQ8Model(pair: MatchedCantileverPair, options: BeamOptions): Q8Model2D {
  const material = { id: "matched-cantilever-material", E: options.youngsModulus, nu: options.poissonRatio, thickness: options.thickness };
  const mesh = generateStructuredQ8Rectangle({
    width: options.length, height: options.height,
    divisionsX: pair.q8.divisionsX, divisionsY: pair.q8.divisionsY, materialId: material.id
  });
  return {
    ...mesh, materials: [material], loads: [],
    supports: mesh.nodes.filter(node => Math.abs(node.x) <= 1e-12 * options.length)
      .map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: Array.from({ length: pair.q8.divisionsY }, (_, j) => ({
      id: `q8-tip-${j}`, element: `Q8_${j * pair.q8.divisionsX + pair.q8.divisionsX}`,
      edge: 1 as const, tx: 0, ty: -options.tipLoad / (options.height * options.thickness)
    })),
    edgePressures: [], bodyForces: []
  };
}

function rms(values: number[]): number {
  return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length);
}

function stressErrorQ4(model: PlaneStressQ4Model, result: ReturnType<typeof solveQ4_2D> | ReturnType<typeof solveQ4_2DSparse>, options: BeamOptions): { rms: number; maximum: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const inertia = options.thickness * options.height ** 3 / 12;
  const reference = options.tipLoad * options.length * (options.height / 2) / inertia;
  const errors: number[] = [];
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id)!) as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
    const displacement = element.nodes.flatMap(id => {
      const value = result.displacement[id];
      return [value.ux, value.uy];
    }) as [number, number, number, number, number, number, number, number];
    const state = result.elements[element.id];
    const shapePoints = state.integrationPoints;
    for (let i = 0; i < shapePoints.length; i++) {
      const point = shapePoints[i];
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const x = shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
      const y = shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
      const exact = options.tipLoad * (options.length - x) * (y - options.height / 2) / inertia;
      errors.push((point.stress.sx - exact) / reference);
    }
    // Keep displacement extraction tied to the same element connectivity and validate its completeness.
    if (displacement.some(value => !Number.isFinite(value))) throw new Error("Q4 comparison recovered a non-finite element displacement.");
    void material;
  }
  return { rms: rms(errors), maximum: Math.max(...errors.map(Math.abs)) };
}

function stressErrorQ8(model: Q8Model2D, displacement: Record<string, { ux: number; uy: number }>, options: BeamOptions): { rms: number; maximum: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const inertia = options.thickness * options.height ** 3 / 12;
  const reference = options.tipLoad * options.length * (options.height / 2) / inertia;
  const errors: number[] = [];
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id)!) as [typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number], typeof model.nodes[number]];
    const localU = element.nodes.flatMap(id => [displacement[id].ux, displacement[id].uy]) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    const matrices = computeQ8ElementMatrices(nodes, material, "plane-stress", 3);
    for (const point of matrices.integrationPoints) {
      const shape = q8ShapeFunctions(point.xi, point.eta);
      const x = shape.reduce((sum, value, index) => sum + value * nodes[index].x, 0);
      const y = shape.reduce((sum, value, index) => sum + value * nodes[index].y, 0);
      const state = evaluateQ8ElementStateAtNaturalPoint(nodes, material, localU, point.xi, point.eta, "plane-stress");
      const exact = options.tipLoad * (options.length - x) * (y - options.height / 2) / inertia;
      errors.push((state.stress.sx - exact) / reference);
    }
  }
  return { rms: rms(errors), maximum: Math.max(...errors.map(Math.abs)) };
}

function familyRank(q4: number, q8: number): "Q4" | "Q8" | "equal" {
  const tolerance = 1e-12 * Math.max(1, Math.abs(q4), Math.abs(q8));
  return Math.abs(q4 - q8) <= tolerance ? "equal" : q4 < q8 ? "Q4" : "Q8";
}

function solveQ4(model: PlaneStressQ4Model, resolution: MatchedCantileverPair["q4"], options: BeamOptions, formulation: "standard" | "pian-sumihara" | "eas5"): MatchedCantileverFamilyResult {
  const tip = model.nodes.find(node => Math.abs(node.x - options.length) <= 1e-12 * options.length
    && Math.abs(node.y - options.height / 2) <= 1e-12 * options.height);
  if (!tip) throw new Error("Q4 matched cantilever mesh is missing its centreline tip node.");
  const started = performance.now();
  const result = model.nodes.length * 2 <= MAX_Q4_DENSE_DOF
    ? solveQ4_2D(model, "plane-stress", [], { elementFormulation: formulation })
    : solveQ4_2DSparse(model, "plane-stress", { linearSolver: "sparse-direct", elementFormulation: formulation });
  const elapsedMs = performance.now() - started;
  const tipDeflection = Math.abs(result.displacement[tip.id].uy);
  const area = options.height * options.thickness;
  const inertia = options.thickness * options.height ** 3 / 12;
  const shearModulus = options.youngsModulus / (2 * (1 + options.poissonRatio));
  const analytical = options.tipLoad * options.length ** 3 / (3 * options.youngsModulus * inertia)
    + options.tipLoad * options.length / (options.shearCorrection * shearModulus * area);
  const stress = stressErrorQ4(model, result, options);
  return {
    family: "Q4", formulation, divisionsX: resolution.divisionsX, divisionsY: resolution.divisionsY,
    nodes: model.nodes.length, elements: model.elements.length,
    nodalDofs: result.dofAccounting.nodalDofs, solverDofs: result.dofAccounting.solverDofs,
    tipDeflection, analyticalTimoshenkoDeflection: analytical,
    relativeDeflectionError: Math.abs(tipDeflection - analytical) / analytical,
    stressRmsNormalizedError: stress.rms, stressMaximumNormalizedError: stress.maximum,
    forceBalanceRelative: result.forceBalance.resultant / options.tipLoad,
    momentBalanceRelative: Math.abs(result.momentBalance.residual) / (options.tipLoad * options.length),
    freeDofResidualRelative: result.freeDofResidual / Math.max(options.tipLoad, Number.MIN_VALUE),
    linearSolverRelativeResidual: "solver" in result ? (result as ReturnType<typeof solveQ4_2DSparse>).solver.relativeResidual : null,
    solverMethod: "solver" in result ? ((result as ReturnType<typeof solveQ4_2DSparse>).solver.method === "sparse-direct-cholesky" ? "sparse-direct" : "sparse-pcg") : "dense-direct",
    elapsedMs
  };
}

function solveQ8(model: Q8Model2D, resolution: MatchedCantileverPair["q8"], options: BeamOptions): MatchedCantileverFamilyResult {
  const tip = model.nodes.find(node => Math.abs(node.x - options.length) <= 1e-12 * options.length
    && Math.abs(node.y - options.height / 2) <= 1e-12 * options.height);
  if (!tip) throw new Error("Q8 matched cantilever mesh is missing its centreline tip node.");
  const started = performance.now();
  const result = solveQ8_2D(model, "plane-stress", { maxDof: 4000 });
  const elapsedMs = performance.now() - started;
  const tipDeflection = Math.abs(result.displacement[tip.id].uy);
  const area = options.height * options.thickness;
  const inertia = options.thickness * options.height ** 3 / 12;
  const shearModulus = options.youngsModulus / (2 * (1 + options.poissonRatio));
  const analytical = options.tipLoad * options.length ** 3 / (3 * options.youngsModulus * inertia)
    + options.tipLoad * options.length / (options.shearCorrection * shearModulus * area);
  const stress = stressErrorQ8(model, result.displacement, options);
  return {
    family: "Q8", formulation: "q8-isoparametric", divisionsX: resolution.divisionsX, divisionsY: resolution.divisionsY,
    nodes: model.nodes.length, elements: model.elements.length,
    nodalDofs: result.dofAccounting.nodalDofs, solverDofs: result.dofAccounting.solverDofs,
    tipDeflection, analyticalTimoshenkoDeflection: analytical,
    relativeDeflectionError: Math.abs(tipDeflection - analytical) / analytical,
    stressRmsNormalizedError: stress.rms, stressMaximumNormalizedError: stress.maximum,
    forceBalanceRelative: result.forceBalance.resultant / options.tipLoad,
    momentBalanceRelative: Math.abs(result.momentBalance.residual) / (options.tipLoad * options.length),
    freeDofResidualRelative: result.freeDofResidual / Math.max(options.tipLoad, Number.MIN_VALUE),
    linearSolverRelativeResidual: result.solver.relativeResidual,
    solverMethod: "q8-sparse-cholesky",
    elapsedMs
  };
}

/**
 * Compare independent Q4 and Q8 implementations at near-matched global DOF budgets.
 * Displacement is referenced to a Timoshenko beam estimate; stress is referenced
 * to the Euler-Bernoulli longitudinal bending-stress field at each element Gauss point.
 * These are diagnostic 1D references, not exact 2D elasticity or design validation.
 */
export function runMatchedDofQ4Q8CantileverStudy(
  pairs: MatchedCantileverPair[] = [
    { q4: { divisionsX: 8, divisionsY: 4 }, q8: { divisionsX: 5, divisionsY: 2 } },
    { q4: { divisionsX: 12, divisionsY: 8 }, q8: { divisionsX: 8, divisionsY: 4 } },
    { q4: { divisionsX: 16, divisionsY: 12 }, q8: { divisionsX: 10, divisionsY: 6 } }
  ],
  suppliedOptions: Partial<BeamOptions> = {}
): MatchedCantileverComparison {
  if (!pairs.length) throw new Error("Matched Q4/Q8 cantilever study requires at least one DOF pair.");
  const options = { ...DEFAULT_OPTIONS, ...suppliedOptions };
  const values = Object.values(options);
  if (!values.every(Number.isFinite) || options.length <= 0 || options.height <= 0 || options.thickness <= 0
    || options.youngsModulus <= 0 || options.tipLoad <= 0 || options.poissonRatio <= -1
    || options.poissonRatio >= 0.5 || options.shearCorrection <= 0 || options.shearCorrection > 1) {
    throw new Error("Matched cantilever study requires positive dimensions, E and load, -1 < nu < 0.5, and 0 < shear correction <= 1.");
  }
  const rows = pairs.map(pair => {
    validatePair(pair);
    const q4Model = buildQ4Model(pair, options);
    const q8Model = buildQ8Model(pair, options);
    const q4Standard = solveQ4(q4Model, pair.q4, options, "standard");
    const q4PianSumihara = solveQ4(q4Model, pair.q4, options, "pian-sumihara");
    const q4Eas5 = solveQ4(q4Model, pair.q4, options, "eas5");
    const q8 = solveQ8(q8Model, pair.q8, options);
    const formulationComparisons = [
      { q4Formulation: "standard" as const, q4: q4Standard },
      { q4Formulation: "pian-sumihara" as const, q4: q4PianSumihara },
      { q4Formulation: "eas5" as const, q4: q4Eas5 }
    ].map(({ q4Formulation, q4 }) => ({
      q4Formulation,
      dofGap: Math.abs(q4.nodalDofs - q8.nodalDofs) / Math.max(q4.nodalDofs, q8.nodalDofs),
      lowerDofFamily: familyRank(q4.nodalDofs, q8.nodalDofs),
      lowerDisplacementErrorFamily: familyRank(q4.relativeDeflectionError, q8.relativeDeflectionError),
      lowerStressErrorFamily: familyRank(q4.stressRmsNormalizedError, q8.stressRmsNormalizedError)
    }));
    return { q4Standard, q4PianSumihara, q4Eas5, q8, formulationComparisons };
  });
  return {
    reference: "Timoshenko beam approximation",
    stressReference: "Euler-Bernoulli bending stress distribution",
    assumptions: [
      "Both families use the same rectangular domain, SI material properties, plane-stress constitutive law, full left-edge clamp and uniform right-edge traction resultant.",
      "Standard Q4, Pian-Sumihara Q4, EAS5 Q4 and isoparametric Q8 are compared under the same physical conditions; their Gauss-point stress samples are independently compared against the same beam-theory field, not pointwise against one another.",
      "All three Q4 formulations share one mesh and the same nodal DOF count; each Q4-to-Q8 DOF gap uses total nodal displacement DOFs. Solver DOFs are also reported separately because this benchmark has no MPC constraints. Q4 automatically switches from dense direct to sparse PCG above the dense solver DOF ceiling.",
      "Timoshenko displacement and Euler-Bernoulli stress are 1D engineering references; end effects and 2D elasticity differences remain. No universal element-family winner is presumed."
    ],
    rows
  };
}
