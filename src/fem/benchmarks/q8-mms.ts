import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import {
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctions
} from "../q8-element";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "../plane-stress-cst";
import { solveQ8_2D } from "../q8-global";

export type Q8MmsResolution = { divisionsX: number; divisionsY: number };

export type Q8MmsStudyRow = {
  formulation: CSTFormulation;
  divisionsX: number;
  divisionsY: number;
  nodes: number;
  elements: number;
  nodalDofs: number;
  solverDofs: number;
  displacementRelativeL2Error3x3: number;
  displacementRelativeL2Error7x7: number;
  strainEnergyRelativeL2Error3x3: number;
  strainEnergyRelativeL2Error7x7: number;
  stressRelativeL2Error3x3: number;
  stressRelativeL2Error7x7: number;
  quadratureRelativeDifference: number;
  refinementRatio: number | null;
  displacementObservedOrder: number | null;
  strainEnergyObservedOrder: number | null;
  stressObservedOrder: number | null;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  solverRelativeResidual: number;
  freeDofResidual: number;
  minimumSampledDeterminantJ: number;
  jacobianStatus: "valid" | "invalid" | "uncertain";
  elapsedMs: number;
};

export type Q8MmsMetricFit = {
  sampleCount: number;
  observedOrder: number | null;
  rSquared: number | null;
  monotonicallyDecreasing: boolean;
  diagnostic: string;
};

export type Q8MmsStudy = {
  assumptions: {
    manufacturedField: "gradient of a harmonic fifth-degree potential";
    formulation: CSTFormulation;
    bodyForce: "zero; exact field satisfies homogeneous Navier equilibrium";
    normQuadrature: "7x7 primary; 3x3 sensitivity diagnostic";
    note: string;
  };
  displacementErrorLogLogFit: Q8MmsMetricFit;
  strainEnergyErrorLogLogFit: Q8MmsMetricFit;
  stressErrorLogLogFit: Q8MmsMetricFit;
  rows: Q8MmsStudyRow[];
};

const AMPLITUDE = 1e-7;
const LENGTH = 1;
const HEIGHT = 1;
const THICKNESS = 0.1;
const YOUNGS_MODULUS = 200e9;
const POISSON_RATIO = 0.3;

function exactDisplacement(x: number, y: number): { ux: number; uy: number } {
  // u = grad(phi), phi = A*Re((x+i*y)^5); hence div(u)=laplacian(phi)=0.
  return {
    ux: AMPLITUDE * (5 * x ** 4 - 30 * x ** 2 * y ** 2 + 5 * y ** 4),
    uy: AMPLITUDE * (-20 * x ** 3 * y + 20 * x * y ** 3)
  };
}

function exactStrain(x: number, y: number): [number, number, number] {
  return [
    AMPLITUDE * (20 * x ** 3 - 60 * x * y ** 2),
    AMPLITUDE * (-20 * x ** 3 + 60 * x * y ** 2),
    AMPLITUDE * (-120 * x ** 2 * y + 40 * y ** 3)
  ];
}

const GAUSS_RULES = {
  3: {
    x: [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)],
    w: [5 / 9, 8 / 9, 5 / 9]
  },
  7: {
    x: [
      -0.9491079123427585, -0.7415311855993945, -0.4058451513773972,
      0, 0.4058451513773972, 0.7415311855993945, 0.9491079123427585
    ],
    w: [
      0.1294849661688697, 0.2797053914892766, 0.3818300505051189,
      0.4179591836734694, 0.3818300505051189, 0.2797053914892766,
      0.1294849661688697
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
};

type NormErrors = {
  displacementRelativeL2: number;
  strainEnergyRelativeL2: number;
  stressRelativeL2: number;
};

function quadraticForm(vector: readonly number[], matrix: readonly number[][]): number {
  let value = 0;
  for (let i = 0; i < vector.length; i++) {
    for (let j = 0; j < vector.length; j++) value += vector[i] * matrix[i][j] * vector[j];
  }
  return value;
}

function evaluateNormErrors(
  model: Q8Model2D,
  result: ReturnType<typeof solveQ8_2D>,
  formulation: CSTFormulation,
  order: 3 | 7
): NormErrors {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const material = model.materials[0];
  const D = getCSTConstitutiveMatrix(material, formulation);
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
    return { nodes, displacement };
  });

  const rule = GAUSS_RULES[order];
  let displacementErrorSquared = 0;
  let displacementReferenceSquared = 0;
  let strainEnergyErrorSquared = 0;
  let strainEnergyReferenceSquared = 0;
  let stressErrorSquared = 0;
  let stressReferenceSquared = 0;

  for (const element of recoveries) {
    for (let ix = 0; ix < rule.x.length; ix++) for (let iy = 0; iy < rule.x.length; iy++) {
      const xi = rule.x[ix], eta = rule.x[iy];
      const shape = q8ShapeFunctions(xi, eta);
      let x = 0, y = 0, ux = 0, uy = 0;
      for (let node = 0; node < 8; node++) {
        x += shape[node] * element.nodes[node].x;
        y += shape[node] * element.nodes[node].y;
        ux += shape[node] * element.displacement[2 * node];
        uy += shape[node] * element.displacement[2 * node + 1];
      }
      const state = evaluateQ8ElementStateAtNaturalPoint(
        element.nodes, material, element.displacement, xi, eta, formulation
      );
      const exactU = exactDisplacement(x, y);
      const exactEps = exactStrain(x, y);
      const errorEps = [
        state.strain.ex - exactEps[0],
        state.strain.ey - exactEps[1],
        state.strain.gammaXY - exactEps[2]
      ];
      const exactStress = D.map(row =>
        row.reduce((sum, value, index) => sum + value * exactEps[index], 0)
      );
      const stressError = [
        state.stress.sx - exactStress[0],
        state.stress.sy - exactStress[1],
        state.stress.txy - exactStress[2]
      ];
      const weight = rule.w[ix] * rule.w[iy] * state.determinantJ * THICKNESS;
      displacementErrorSquared += weight * ((ux - exactU.ux) ** 2 + (uy - exactU.uy) ** 2);
      displacementReferenceSquared += weight * (exactU.ux ** 2 + exactU.uy ** 2);
      strainEnergyErrorSquared += weight * quadraticForm(errorEps, D);
      strainEnergyReferenceSquared += weight * quadraticForm(exactEps, D);
      stressErrorSquared += weight * (
        stressError[0] ** 2 + stressError[1] ** 2 + 2 * stressError[2] ** 2
      );
      stressReferenceSquared += weight * (
        exactStress[0] ** 2 + exactStress[1] ** 2 + 2 * exactStress[2] ** 2
      );
    }
  }

  const denominators = [
    displacementReferenceSquared, strainEnergyReferenceSquared, stressReferenceSquared
  ];
  const numerators = [
    displacementErrorSquared, strainEnergyErrorSquared, stressErrorSquared
  ];
  if (denominators.some(value => !(value > 0) || !Number.isFinite(value))
    || numerators.some(value => value < 0 || !Number.isFinite(value))) {
    throw new Error("Q8 MMS error norm is zero or non-finite.");
  }
  return {
    displacementRelativeL2: Math.sqrt(displacementErrorSquared / displacementReferenceSquared),
    strainEnergyRelativeL2: Math.sqrt(strainEnergyErrorSquared / strainEnergyReferenceSquared),
    stressRelativeL2: Math.sqrt(stressErrorSquared / stressReferenceSquared)
  };
}

function fitMetric(
  rows: Q8MmsStudyRow[],
  key: "displacementRelativeL2Error7x7" | "strainEnergyRelativeL2Error7x7" | "stressRelativeL2Error7x7"
): Q8MmsMetricFit {
  const points = rows.map(row => ({
    x: Math.log(1 / Math.sqrt(row.divisionsX * row.divisionsY)),
    y: Math.log(row[key])
  }));
  const monotonicallyDecreasing = rows.every((row, index) =>
    index === 0 || row[key] <= rows[index - 1][key] * (1 + 1e-10)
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
    diagnostic: "Descriptive log-log least-squares fit only; not an asymptotic-convergence certification or GCI."
  };
}

export function runQ8MmsStudy(
  resolutions: Q8MmsResolution[] = [
    { divisionsX: 4, divisionsY: 4 },
    { divisionsX: 8, divisionsY: 8 },
    { divisionsX: 12, divisionsY: 12 },
    { divisionsX: 16, divisionsY: 16 },
    { divisionsX: 24, divisionsY: 24 }
  ],
  formulation: CSTFormulation = "plane-stress"
): Q8MmsStudy {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") {
    throw new Error("Q8 MMS formulation must be plane-stress or plane-strain.");
  }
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
    const result = solveQ8_2D(model, formulation, { integrationOrder: 3, maxDof: 8000 });
    const elapsedMs = performance.now() - started;
    const coarse = evaluateNormErrors(model, result, formulation, 3);
    const primary = evaluateNormErrors(model, result, formulation, 7);
    const relativeDifferences = [
      Math.abs(primary.displacementRelativeL2 - coarse.displacementRelativeL2)
        / Math.max(primary.displacementRelativeL2, 1e-14),
      Math.abs(primary.strainEnergyRelativeL2 - coarse.strainEnergyRelativeL2)
        / Math.max(primary.strainEnergyRelativeL2, 1e-14),
      Math.abs(primary.stressRelativeL2 - coarse.stressRelativeL2)
        / Math.max(primary.stressRelativeL2, 1e-14)
    ];
    return {
      formulation,
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      nodes: model.nodes.length,
      elements: model.elements.length,
      nodalDofs: result.dofAccounting.nodalDofs,
      solverDofs: result.dofAccounting.solverDofs,
      displacementRelativeL2Error3x3: coarse.displacementRelativeL2,
      displacementRelativeL2Error7x7: primary.displacementRelativeL2,
      strainEnergyRelativeL2Error3x3: coarse.strainEnergyRelativeL2,
      strainEnergyRelativeL2Error7x7: primary.strainEnergyRelativeL2,
      stressRelativeL2Error3x3: coarse.stressRelativeL2,
      stressRelativeL2Error7x7: primary.stressRelativeL2,
      quadratureRelativeDifference: Math.max(...relativeDifferences),
      refinementRatio: null as number | null,
      displacementObservedOrder: null as number | null,
      strainEnergyObservedOrder: null as number | null,
      stressObservedOrder: null as number | null,
      forceBalanceRelative: result.forceBalance.resultant
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH),
      momentBalanceRelative: Math.abs(result.momentBalance.residual)
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH ** 2),
      solverRelativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      minimumSampledDeterminantJ: result.meshQuality.minimumSampledDeterminant,
      jacobianStatus: result.meshQuality.jacobianStatus,
      elapsedMs
    };
  });

  const rows = rawRows.map((row, index) => {
    if (index === 0) return row;
    const previous = rawRows[index - 1];
    const ratioX = row.divisionsX / previous.divisionsX;
    const ratioY = row.divisionsY / previous.divisionsY;
    const ratio = Math.sqrt(ratioX * ratioY);
    const order = (coarse: number, fine: number) =>
      coarse > 0 && fine > 0 ? Math.log(coarse / fine) / Math.log(ratio) : null;
    return {
      ...row,
      refinementRatio: ratio,
      displacementObservedOrder: order(previous.displacementRelativeL2Error7x7, row.displacementRelativeL2Error7x7),
      strainEnergyObservedOrder: order(previous.strainEnergyRelativeL2Error7x7, row.strainEnergyRelativeL2Error7x7),
      stressObservedOrder: order(previous.stressRelativeL2Error7x7, row.stressRelativeL2Error7x7)
    };
  });

  return {
    assumptions: {
      manufacturedField: "gradient of a harmonic fifth-degree potential",
      formulation,
      bodyForce: "zero; exact field satisfies homogeneous Navier equilibrium",
      normQuadrature: "7x7 primary; 3x3 sensitivity diagnostic",
      note: "The exact displacement is grad(phi), phi=A*Re((x+i*y)^5). Since laplacian(phi)=0, both div(u)=0 and laplacian(u)=0; the homogeneous isotropic Navier operator therefore vanishes for plane stress and plane strain. Exact displacement is prescribed on all four boundaries. Displacement L2, constitutive strain-energy and tensor stress L2 norms are integrated independently at 7x7 Gauss points; 3x3 is retained as a quadrature-sensitivity diagnostic. The log-log fits are descriptive and are not presented as GCI or proof of the asymptotic regime."
    },
    displacementErrorLogLogFit: fitMetric(rows, "displacementRelativeL2Error7x7"),
    strainEnergyErrorLogLogFit: fitMetric(rows, "strainEnergyRelativeL2Error7x7"),
    stressErrorLogLogFit: fitMetric(rows, "stressRelativeL2Error7x7"),
    rows
  };
}
