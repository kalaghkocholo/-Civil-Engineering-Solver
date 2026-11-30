import type { Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { solveQ8_2D } from "../q8-global";

export type Q8CantileverOptions = {
  length?: number;
  height?: number;
  thickness?: number;
  youngsModulus?: number;
  poissonRatio?: number;
  tipLoad?: number;
  shearCorrection?: number;
};

export type Q8CantileverResolution = {
  divisionsX: number;
  divisionsY: number;
};

export type Q8CantileverStudyRow = {
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  tipDeflection: number;
  analyticalTimoshenkoDeflection: number;
  relativeDeflectionError: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  freeDofResidual: number;
  solverRelativeResidual: number;
  elapsedMs: number;
  refinementRatioFromPrevious: number | null;
  observedOrderFromPrevious: number | null;
};

export type Q8CantileverStudy = {
  assumptions: {
    reference: "Timoshenko beam approximation";
    shearCorrection: number;
    note: string;
  };
  rows: Q8CantileverStudyRow[];
};

function validateOptions(options: Required<Q8CantileverOptions>): void {
  const values = [options.length, options.height, options.thickness, options.youngsModulus,
    options.poissonRatio, options.tipLoad, options.shearCorrection];
  if (!values.every(Number.isFinite) || options.length <= 0 || options.height <= 0
    || options.thickness <= 0 || options.youngsModulus <= 0 || options.tipLoad <= 0
    || options.poissonRatio <= -1 || options.poissonRatio >= 0.5
    || options.shearCorrection <= 0 || options.shearCorrection > 1) {
    throw new Error("Q8 cantilever benchmark requires positive dimensions, E and load, -1 < nu < 0.5, and 0 < shear correction <= 1.");
  }
}

function createCantileverModel(
  divisionsX: number, divisionsY: number, options: Required<Q8CantileverOptions>
): Q8Model2D {
  if (!Number.isSafeInteger(divisionsX) || divisionsX < 1
    || !Number.isSafeInteger(divisionsY) || divisionsY < 1) {
    throw new Error("Q8 cantilever mesh requires positive integer X and Y divisions.");
  }
  const material = {
    id: "Q8 cantilever benchmark material",
    E: options.youngsModulus,
    nu: options.poissonRatio,
    thickness: options.thickness
  };
  const mesh = generateStructuredQ8Rectangle({
    width: options.length, height: options.height,
    divisionsX, divisionsY, materialId: material.id
  });
  const supports = mesh.nodes
    .filter(node => Math.abs(node.x) <= 1e-12 * options.length)
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions = Array.from({ length: divisionsY }, (_, j) => ({
    id: `q8-tip-traction-${j + 1}`,
    element: `Q8_${j * divisionsX + divisionsX}`,
    edge: 1 as const,
    tx: 0,
    ty: -options.tipLoad / (options.height * options.thickness)
  }));
  return {
    ...mesh, materials: [material], loads: [], supports,
    edgeTractions, edgePressures: [], bodyForces: []
  };
}

/**
 * Q8 diagnostic cantilever study. The reference is the 1D Timoshenko beam
 * approximation; it is not an exact 2D elasticity solution or design validation.
 */
export function runQ8CantileverStudy(
  resolutions: Q8CantileverResolution[] = [
    { divisionsX: 6, divisionsY: 2 },
    { divisionsX: 12, divisionsY: 4 },
    { divisionsX: 24, divisionsY: 8 }
  ],
  suppliedOptions: Q8CantileverOptions = {}
): Q8CantileverStudy {
  if (resolutions.length < 2) throw new Error("Q8 cantilever study requires at least two mesh resolutions.");
  for (let index = 1; index < resolutions.length; index += 1) {
    const previous = resolutions[index - 1];
    const current = resolutions[index];
    if (current.divisionsX < previous.divisionsX || current.divisionsY < previous.divisionsY
      || (current.divisionsX === previous.divisionsX && current.divisionsY === previous.divisionsY)) {
      throw new Error("Q8 cantilever resolutions must be ordered from coarse to fine without reducing either axis.");
    }
  }
  const options: Required<Q8CantileverOptions> = {
    length: suppliedOptions.length ?? 4,
    height: suppliedOptions.height ?? 0.2,
    thickness: suppliedOptions.thickness ?? 0.1,
    youngsModulus: suppliedOptions.youngsModulus ?? 200e9,
    poissonRatio: suppliedOptions.poissonRatio ?? 0.3,
    tipLoad: suppliedOptions.tipLoad ?? 1_000,
    shearCorrection: suppliedOptions.shearCorrection ?? 5 / 6
  };
  validateOptions(options);

  const area = options.height * options.thickness;
  const secondMoment = options.thickness * options.height ** 3 / 12;
  const shearModulus = options.youngsModulus / (2 * (1 + options.poissonRatio));
  const analyticalDeflection = options.tipLoad * options.length ** 3
    / (3 * options.youngsModulus * secondMoment)
    + options.tipLoad * options.length / (options.shearCorrection * shearModulus * area);
  if (!Number.isFinite(analyticalDeflection) || analyticalDeflection <= 0) {
    throw new Error("Q8 cantilever analytical reference is outside the finite numeric range.");
  }

  const rawRows = resolutions.map(resolution => {
    const model = createCantileverModel(resolution.divisionsX, resolution.divisionsY, options);
    const centerTip = model.nodes.find(node =>
      Math.abs(node.x - options.length) <= 1e-12 * options.length
      && Math.abs(node.y - options.height / 2) <= 1e-12 * options.height
    );
    if (!centerTip) throw new Error("Q8 cantilever mesh does not contain the centreline tip node.");
    const started = performance.now();
    const result = solveQ8_2D(model, "plane-stress", { maxDof: 4000 });
    const elapsedMs = performance.now() - started;
    const tipDeflection = Math.abs(result.displacement[centerTip.id].uy);
    const relativeDeflectionError = Math.abs(tipDeflection - analyticalDeflection) / analyticalDeflection;
    return {
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      nodes: model.nodes.length,
      elements: model.elements.length,
      nodalDofs: result.dofAccounting.nodalDofs,
      solverDofs: result.dofAccounting.solverDofs,
      tipDeflection,
      analyticalTimoshenkoDeflection: analyticalDeflection,
      relativeDeflectionError,
      forceBalanceRelative: result.forceBalance.resultant / options.tipLoad,
      momentBalanceRelative: Math.abs(result.momentBalance.residual) / (options.tipLoad * options.length),
      freeDofResidual: result.freeDofResidual,
      solverRelativeResidual: result.solver.relativeResidual,
      elapsedMs
    };
  });

  const rows: Q8CantileverStudyRow[] = rawRows.map((row, index) => {
    if (index === 0) return { ...row, refinementRatioFromPrevious: null, observedOrderFromPrevious: null };
    const previous = rawRows[index - 1];
    const refinementRatio = Math.sqrt(
      (row.divisionsX / previous.divisionsX) * (row.divisionsY / previous.divisionsY)
    );
    const observedOrder = previous.relativeDeflectionError > 0 && row.relativeDeflectionError > 0
      ? Math.log(previous.relativeDeflectionError / row.relativeDeflectionError) / Math.log(refinementRatio)
      : null;
    return {
      ...row,
      refinementRatioFromPrevious: refinementRatio,
      observedOrderFromPrevious: observedOrder !== null && Number.isFinite(observedOrder) ? observedOrder : null
    };
  });

  return {
    assumptions: {
      reference: "Timoshenko beam approximation",
      shearCorrection: options.shearCorrection,
      note: "A uniform traction resultant on the end face is compared with a 1D Timoshenko point-load estimate. Equal resultants do not imply identical local end fields; end effects, 2D elasticity, mesh locking and discretization error remain. Reported observed orders are diagnostic only and are not accepted as asymptotic convergence proof or code-compliance validation."
    },
    rows
  };
}
