import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import { evaluateQ8ElementStateAtPhysicalPoint, q8ShapeFunctions } from "../q8-element";
import { solveQ8_2D } from "../q8-global";

export type Q8MmsResolution = { divisionsX: number; divisionsY: number };

export type Q8MmsStudyRow = {
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  stressRelativeL2Error3x3: number;
  stressRelativeL2Error5x5: number;
  quadratureRelativeDifference: number;
  refinementRatio: number | null;
  stressObservedOrder: number | null;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  solverRelativeResidual: number;
  freeDofResidual: number;
  maximumInverseMappingResidual: number;
  minimumSampledDeterminantJ: number;
  elapsedMs: number;
};

export type Q8MmsStudy = {
  assumptions: {
    manufacturedField: "harmonic-potential polynomial displacement, degree four";
    formulation: "plane-stress";
    bodyForce: "zero; exact field satisfies homogeneous Navier equilibrium";
    note: string;
  };
  stressErrorLogLogFit: {
    sampleCount: number;
    observedOrder: number | null;
    rSquared: number | null;
    monotonicallyDecreasing: boolean;
    diagnostic: string;
  };
  rows: Q8MmsStudyRow[];
};

const AMPLITUDE = 1e-7;
const LENGTH = 1;
const HEIGHT = 1;
const THICKNESS = 0.1;
const YOUNGS_MODULUS = 200e9;
const POISSON_RATIO = 0.3;

function exactDisplacement(x: number, y: number): { ux: number; uy: number } {
  // u = grad(phi), phi = A * Re((x + i y)^5). Since phi is harmonic,
  // div(sigma(u)) = 0 for homogeneous isotropic linear elasticity.
  return {
    ux: AMPLITUDE * (5 * x ** 4 - 30 * x ** 2 * y ** 2 + 5 * y ** 4),
    uy: AMPLITUDE * (-20 * x ** 3 * y + 20 * x * y ** 3)
  };
}

function exactStress(x: number, y: number) {
  const scale = YOUNGS_MODULUS * AMPLITUDE / (1 + POISSON_RATIO);
  const sx = scale * (20 * x ** 3 - 60 * x * y ** 2);
  return {
    sx,
    sy: -sx,
    txy: scale * (-60 * x ** 2 * y + 20 * y ** 3)
  };
}

function tensorNormSquared(value: { sx: number; sy: number; txy: number }): number {
  return value.sx ** 2 + value.sy ** 2 + 2 * value.txy ** 2;
}

const GAUSS_RULES = {
  3: {
    x: [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)],
    w: [5 / 9, 8 / 9, 5 / 9]
  },
  5: {
    x: [
      -Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3,
      -Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3,
      0,
      Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3,
      Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3
    ],
    w: [
      (322 - 13 * Math.sqrt(70)) / 900,
      (322 + 13 * Math.sqrt(70)) / 900,
      128 / 225,
      (322 + 13 * Math.sqrt(70)) / 900,
      (322 - 13 * Math.sqrt(70)) / 900
    ]
  }
} as const;

function createMmsModel(divisionsX: number, divisionsY: number): Q8Model2D {
  const material = {
    id: "Q8 MMS isotropic material",
    E: YOUNGS_MODULUS,
    nu: POISSON_RATIO,
    thickness: THICKNESS
  };
  const mesh = generateStructuredQ8Rectangle({
    width: LENGTH, height: HEIGHT, divisionsX, divisionsY, materialId: material.id
  });
  const tolerance = 1e-12;
  const supports = mesh.nodes.filter(node =>
    Math.abs(node.x) <= tolerance || Math.abs(node.x - LENGTH) <= tolerance
      || Math.abs(node.y) <= tolerance || Math.abs(node.y - HEIGHT) <= tolerance
  ).map(node => {
    const value = exactDisplacement(node.x, node.y);
    return { node: node.id, ux: value.ux, uy: value.uy };
  });
  return {
    ...mesh,
    materials: [material],
    loads: [],
    supports,
    edgeTractions: [],
    edgePressures: [],
    bodyForces: []
  };
}

type ElementRecovery = {
  nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D];
  displacement: [number, number, number, number, number, number, number, number,
    number, number, number, number, number, number, number, number];
  elementId: string;
};

function evaluateStressError(
  model: Q8Model2D,
  result: ReturnType<typeof solveQ8_2D>,
  order: 3 | 5
): { relativeError: number; maximumInverseMappingResidual: number; minimumSampledDeterminantJ: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const recoveries: ElementRecovery[] = model.elements.map(element => {
    const nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error(`Q8 MMS element ${element.id} references missing node ${id}.`);
      return node;
    }) as ElementRecovery["nodes"];
    const displacement = element.nodes.flatMap(id => {
      const value = result.displacement[id];
      if (!value) throw new Error(`Q8 MMS missing displacement at node ${id}.`);
      return [value.ux, value.uy];
    }) as ElementRecovery["displacement"];
    return { nodes, displacement, elementId: element.id };
  });
  const rule = GAUSS_RULES[order];
  let errorSquared = 0;
  let referenceSquared = 0;
  let maximumInverseMappingResidual = 0;
  let minimumSampledDeterminantJ = Number.POSITIVE_INFINITY;
  for (const element of recoveries) {
    for (let ix = 0; ix < rule.x.length; ix++) for (let iy = 0; iy < rule.x.length; iy++) {
      const xi = rule.x[ix], eta = rule.x[iy];
      const shape = q8ShapeFunctions(xi, eta);
      let x = 0, y = 0;
      for (let node = 0; node < 8; node++) {
        x += shape[node] * element.nodes[node].x;
        y += shape[node] * element.nodes[node].y;
      }
      const actual = evaluateQ8ElementStateAtPhysicalPoint(
        element.nodes, material, element.displacement, x, y, "plane-stress"
      );
      const reference = exactStress(x, y);
      const weight = rule.w[ix] * rule.w[iy] * actual.determinantJ * THICKNESS;
      errorSquared += weight * (
        (actual.stress.sx - reference.sx) ** 2
        + (actual.stress.sy - reference.sy) ** 2
        + 2 * (actual.stress.txy - reference.txy) ** 2
      );
      referenceSquared += weight * tensorNormSquared(reference);
      maximumInverseMappingResidual = Math.max(maximumInverseMappingResidual, actual.mappingResidual);
      minimumSampledDeterminantJ = Math.min(minimumSampledDeterminantJ, actual.determinantJ);
    }
  }
  if (!(referenceSquared > 0) || !Number.isFinite(errorSquared)) {
    throw new Error("Q8 MMS stress norm is zero or non-finite.");
  }
  return {
    relativeError: Math.sqrt(errorSquared / referenceSquared),
    maximumInverseMappingResidual,
    minimumSampledDeterminantJ
  };
}

function fitStressError(rows: Q8MmsStudyRow[]): Q8MmsStudy["stressErrorLogLogFit"] {
  const points = rows.map(row => ({
    x: Math.log(1 / Math.sqrt(row.divisionsX * row.divisionsY)),
    y: Math.log(row.stressRelativeL2Error5x5)
  }));
  const monotonicallyDecreasing = rows.every((row, index) =>
    index === 0 || row.stressRelativeL2Error5x5 <= rows[index - 1].stressRelativeL2Error5x5 * (1 + 1e-10)
  );
  if (points.length < 3 || points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return {
      sampleCount: points.length, observedOrder: null, rSquared: null,
      monotonicallyDecreasing, diagnostic: "Insufficient finite positive error samples."
    };
  }
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const sxx = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
  const sxy = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0);
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const residual = points.reduce((sum, point) => sum + (point.y - intercept - slope * point.x) ** 2, 0);
  const total = points.reduce((sum, point) => sum + (point.y - meanY) ** 2, 0);
  const rSquared = total > 0 ? 1 - residual / total : 1;
  return {
    sampleCount: points.length,
    observedOrder: Number.isFinite(slope) ? slope : null,
    rSquared: Number.isFinite(rSquared) ? rSquared : null,
    monotonicallyDecreasing,
    diagnostic: "Descriptive log-log least-squares fit only; it is not an asymptotic-convergence certification or GCI."
  };
}

export function runQ8MmsStudy(
  resolutions: Q8MmsResolution[] = [
    { divisionsX: 4, divisionsY: 4 },
    { divisionsX: 8, divisionsY: 8 },
    { divisionsX: 12, divisionsY: 12 },
    { divisionsX: 16, divisionsY: 16 },
    { divisionsX: 24, divisionsY: 24 }
  ]
): Q8MmsStudy {
  if (resolutions.length < 3) throw new Error("Q8 MMS study requires at least three mesh levels.");
  for (let i = 0; i < resolutions.length; i++) {
    const item = resolutions[i];
    if (!Number.isSafeInteger(item.divisionsX) || !Number.isSafeInteger(item.divisionsY)
      || item.divisionsX < 1 || item.divisionsY < 1) {
      throw new Error("Q8 MMS mesh divisions must be positive integers.");
    }
    if (i > 0 && (item.divisionsX <= resolutions[i - 1].divisionsX
      || item.divisionsY <= resolutions[i - 1].divisionsY)) {
      throw new Error("Q8 MMS mesh levels must be strictly increasing in both directions.");
    }
  }
  const rawRows = resolutions.map(resolution => {
    const model = createMmsModel(resolution.divisionsX, resolution.divisionsY);
    const started = performance.now();
    const result = solveQ8_2D(model, "plane-stress", { integrationOrder: 3, maxDof: 8000 });
    const elapsedMs = performance.now() - started;
    const coarse = evaluateStressError(model, result, 3);
    const primary = evaluateStressError(model, result, 5);
    return {
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      nodes: model.nodes.length,
      elements: model.elements.length,
      nodalDofs: result.dofAccounting.nodalDofs,
      solverDofs: result.dofAccounting.solverDofs,
      stressRelativeL2Error3x3: coarse.relativeError,
      stressRelativeL2Error5x5: primary.relativeError,
      quadratureRelativeDifference: Math.abs(primary.relativeError - coarse.relativeError)
        / Math.max(primary.relativeError, 1e-14),
      refinementRatio: null as number | null,
      stressObservedOrder: null as number | null,
      forceBalanceRelative: result.forceBalance.resultant
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH),
      momentBalanceRelative: Math.abs(result.momentBalance.residual)
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH ** 2),
      solverRelativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      maximumInverseMappingResidual: Math.max(coarse.maximumInverseMappingResidual, primary.maximumInverseMappingResidual),
      minimumSampledDeterminantJ: Math.min(coarse.minimumSampledDeterminantJ, primary.minimumSampledDeterminantJ),
      elapsedMs
    };
  });
  const rows = rawRows.map((row, index) => {
    if (index === 0) return row;
    const previous = rawRows[index - 1];
    const ratioX = row.divisionsX / previous.divisionsX;
    const ratioY = row.divisionsY / previous.divisionsY;
    const ratio = Math.sqrt(ratioX * ratioY);
    const proportional = Math.abs(Math.log(ratioX / ratioY)) <= 1e-8;
    const order = proportional && previous.stressRelativeL2Error5x5 > 0 && row.stressRelativeL2Error5x5 > 0
      ? Math.log(previous.stressRelativeL2Error5x5 / row.stressRelativeL2Error5x5) / Math.log(ratio)
      : null;
    return {
      ...row,
      refinementRatio: ratio,
      stressObservedOrder: order !== null && Number.isFinite(order) ? order : null
    };
  });
  return {
    assumptions: {
      manufacturedField: "harmonic-potential polynomial displacement, degree four",
      formulation: "plane-stress",
      bodyForce: "zero; exact field satisfies homogeneous Navier equilibrium",
      note: "The exact displacement is the gradient of A*Re((x+i*y)^5), a harmonic potential. Exact displacement is prescribed on all four boundaries; the resulting homogeneous Navier equation has zero body force. Stress error is integrated element-by-element using each element's own Gauss points, avoiding a discontinuous cross-element overlay. The 5x5 rule is the primary error norm and 3x3 is a quadrature sensitivity diagnostic."
    },
    stressErrorLogLogFit: fitStressError(rows),
    rows
  };
}
