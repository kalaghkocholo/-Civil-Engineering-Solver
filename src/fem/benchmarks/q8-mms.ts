import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import {
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctions
} from "../q8-element";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "../plane-stress-cst";
import { solveQ8_2D } from "../q8-global";

export type Q8MmsResolution = { divisionsX: number; divisionsY: number };
export type Q8MmsMeshFamily =
  | "regular"
  | "affine-skew"
  | "bilinear-angular-checkerboard"
  | "seeded-random-corner"
  | "physical-curved-top"
  | "parasitic-interior-curved-sides"
  | "tangential-interior-midsides"
  | "tangential-boundary-midsides";

const ANGULAR_VERTEX_OFFSET_RATIO = 0.1;
const AFFINE_SHEAR_PARAMETER = 0.25;
const RANDOM_CORNER_OFFSET_RATIO = 0.06;
const RANDOM_CORNER_SEED = 20261202;
const PHYSICAL_CURVED_TOP_AMPLITUDE = 0.12;
const PARASITIC_MIDSIDE_OFFSET_RATIO = 0.06;
const TANGENTIAL_MIDSIDE_OFFSET_RATIO = 0.06;

export type Q8MmsStudyRow = {
  formulation: CSTFormulation;
  meshFamily: Q8MmsMeshFamily;
  meshDistortionAmplitude: number;
  meshShearParameter: number;
  meshRandomSeed: number | null;
  stiffnessIntegrationOrder: 3 | 5;
  effectiveMeshSize: number;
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
  nodalInterpolationDisplacementRelativeL2Error7x7: number;
  nodalInterpolationStrainEnergyRelativeL2Error7x7: number;
  nodalInterpolationStressRelativeL2Error7x7: number;
  femToNodalInterpolationDisplacementRatio: number;
  femToNodalInterpolationStrainEnergyRatio: number;
  femToNodalInterpolationStressRatio: number;
  quadratureRelativeDifference: number;
  refinementRatio: number | null;
  displacementObservedOrder: number | null;
  strainEnergyObservedOrder: number | null;
  stressObservedOrder: number | null;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  solverRelativeResidual: number;
  freeDofResidual: number;
  bodyForceX: number;
  bodyForceY: number;
  minimumSampledDeterminantJ: number;
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poorElementCount: number;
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
    manufacturedField: "harmonic fifth-degree potential gradient plus quadratic displacement enrichment";
    formulation: CSTFormulation;
    meshFamily: Q8MmsMeshFamily;
    meshGeometry: string;
    meshDistortionAmplitude: number;
    meshShearParameter: number;
    meshRandomSeed: number | null;
    stiffnessIntegrationOrder: 3 | 5;
    bodyForce: "constant nonzero; analytically derived from the quadratic displacement enrichment";
    normQuadrature: "7x7 primary; 3x3 sensitivity diagnostic";
    note: string;
  };
  displacementErrorLogLogFit: Q8MmsMetricFit;
  strainEnergyErrorLogLogFit: Q8MmsMetricFit;
  stressErrorLogLogFit: Q8MmsMetricFit;
  nodalInterpolationDisplacementErrorLogLogFit: Q8MmsMetricFit;
  nodalInterpolationStrainEnergyErrorLogLogFit: Q8MmsMetricFit;
  nodalInterpolationStressErrorLogLogFit: Q8MmsMetricFit;
  rows: Q8MmsStudyRow[];
};

const AMPLITUDE = 1e-7;
const QUADRATIC_UX_COEFFICIENT = 4 * AMPLITUDE;
const QUADRATIC_UY_COEFFICIENT = 4 * AMPLITUDE;
const LENGTH = 1;
const HEIGHT = 1;
const THICKNESS = 0.1;
const YOUNGS_MODULUS = 200e9;
const POISSON_RATIO = 0.3;

function exactDisplacement(x: number, y: number): { ux: number; uy: number } {
  // The harmonic-potential gradient is enriched by quadratic terms that generate constant body force.
  return {
    ux: AMPLITUDE * (5 * x ** 4 - 30 * x ** 2 * y ** 2 + 5 * y ** 4)
      + QUADRATIC_UX_COEFFICIENT * x ** 2,
    uy: AMPLITUDE * (-20 * x ** 3 * y + 20 * x * y ** 3)
      + QUADRATIC_UY_COEFFICIENT * y ** 2
  };
}

function exactStrain(x: number, y: number): [number, number, number] {
  return [
    AMPLITUDE * (20 * x ** 3 - 60 * x * y ** 2) + 2 * QUADRATIC_UX_COEFFICIENT * x,
    AMPLITUDE * (-20 * x ** 3 + 60 * x * y ** 2) + 2 * QUADRATIC_UY_COEFFICIENT * y,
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

function applyAffineSkew(mesh: ReturnType<typeof generateStructuredQ8Rectangle>, shear: number): void {
  for (const node of mesh.nodes) node.x += shear * node.y;
}

function applyPhysicalCurvedTopGeometry(
  mesh: ReturnType<typeof generateStructuredQ8Rectangle>,
  amplitude: number
): void {
  // Map the reference square to a physical domain with y_top(x)=H*(1+a*sin(pi*x/L)).
  // The exact MMS field and its derivatives remain defined in physical x/y coordinates.
  for (const node of mesh.nodes) {
    const xi = node.x / LENGTH;
    const eta = node.y / HEIGHT;
    node.y = eta * HEIGHT * (1 + amplitude * Math.sin(Math.PI * xi));
  }
}

function applyParasiticInteriorCurvedSides(
  mesh: ReturnType<typeof generateStructuredQ8Rectangle>,
  amplitude: number
): void {
  const { divisionsX, divisionsY } = mesh;
  const spacingX = LENGTH / divisionsX;
  const spacingY = HEIGHT / divisionsY;
  const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));

  // Displace only shared interior-edge midside nodes normal to their original
  // straight chords. The external square boundary remains exactly unchanged.
  for (let j = 1; j < divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    const mid = nodeById.get(`Q8N_${2 * i + 1}_${2 * j}`);
    if (!mid) throw new Error(`Q8 MMS parasitic curvature is missing horizontal midside node (${i}, ${j}).`);
    const sign = (i + j) % 2 === 0 ? 1 : -1;
    mid.y += sign * amplitude * spacingY;
  }
  for (let j = 0; j < divisionsY; j++) for (let i = 1; i < divisionsX; i++) {
    const mid = nodeById.get(`Q8N_${2 * i}_${2 * j + 1}`);
    if (!mid) throw new Error(`Q8 MMS parasitic curvature is missing vertical midside node (${i}, ${j}).`);
    const sign = (i + j) % 2 === 0 ? 1 : -1;
    mid.x += sign * amplitude * spacingX;
  }
}

function applyTangentialMidsideOffsets(
  mesh: ReturnType<typeof generateStructuredQ8Rectangle>,
  amplitude: number,
  includeBoundary: boolean
): void {
  const { divisionsX, divisionsY } = mesh;
  const spacingX = LENGTH / divisionsX;
  const spacingY = HEIGHT / divisionsY;
  const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));

  // Horizontal edge midsides move along the original horizontal chord (x);
  // vertical edge midsides move along the original vertical chord (y).
  // Shared internal nodes are moved once, preserving inter-element conformity.
  for (let j = includeBoundary ? 0 : 1; j <= (includeBoundary ? divisionsY : divisionsY - 1); j++) {
    for (let i = 0; i < divisionsX; i++) {
      const mid = nodeById.get(`Q8N_${2 * i + 1}_${2 * j}`);
      if (!mid) throw new Error(`Q8 MMS tangential study is missing horizontal midside node (${i}, ${j}).`);
      const sign = (i + j) % 2 === 0 ? 1 : -1;
      mid.x += sign * amplitude * spacingX;
    }
  }
  for (let j = 0; j < divisionsY; j++) {
    for (let i = includeBoundary ? 0 : 1; i <= (includeBoundary ? divisionsX : divisionsX - 1); i++) {
      const mid = nodeById.get(`Q8N_${2 * i}_${2 * j + 1}`);
      if (!mid) throw new Error(`Q8 MMS tangential study is missing vertical midside node (${i}, ${j}).`);
      const sign = (i + j) % 2 === 0 ? 1 : -1;
      mid.y += sign * amplitude * spacingY;
    }
  }
}

function isStructuredBoundaryNode(node: Node2D, divisionsX: number, divisionsY: number): boolean {
  const match = /^Q8N_(\d+)_(\d+)$/.exec(node.id);
  if (!match) return false;
  const gridX = Number(match[1]);
  const gridY = Number(match[2]);
  return gridX === 0 || gridX === 2 * divisionsX || gridY === 0 || gridY === 2 * divisionsY;
}

function greatestCommonDivisor(a: number, b: number): number {
  let x = Math.abs(a), y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x || 1;
}

function stableCoordinateHash(seed: number, key: string): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash / 0x1_0000_0000;
}

function applySeededRandomCornerDistortion(
  mesh: ReturnType<typeof generateStructuredQ8Rectangle>,
  amplitude: number,
  seed: number
): void {
  const { divisionsX, divisionsY } = mesh;
  const spacingX = LENGTH / divisionsX;
  const spacingY = HEIGHT / divisionsY;
  const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
  for (let j = 1; j < divisionsY; j++) for (let i = 1; i < divisionsX; i++) {
    const node = nodeById.get(`Q8N_${2 * i}_${2 * j}`);
    if (!node) throw new Error(`Q8 MMS random distortion is missing corner node (${i}, ${j}).`);
    const gx = greatestCommonDivisor(i, divisionsX);
    const gy = greatestCommonDivisor(j, divisionsY);
    const coordinateKey = `${i / gx}/${divisionsX / gx}:${j / gy}/${divisionsY / gy}`;
    const randomX = 2 * stableCoordinateHash(seed, `${coordinateKey}:x`) - 1;
    const randomY = 2 * stableCoordinateHash(seed, `${coordinateKey}:y`) - 1;
    node.x += amplitude * spacingX * randomX;
    node.y += amplitude * spacingY * randomY;
  }

  // Keep the domain boundary fixed and retain straight physical edges. The
  // normalized-coordinate hashing makes the pattern reproducible across
  // resolutions; equal rational coordinates receive equal dimensionless offsets.
  for (let j = 0; j <= divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    const a = nodeById.get(`Q8N_${2 * i}_${2 * j}`);
    const b = nodeById.get(`Q8N_${2 * (i + 1)}_${2 * j}`);
    const mid = nodeById.get(`Q8N_${2 * i + 1}_${2 * j}`);
    if (!a || !b || !mid) throw new Error(`Q8 MMS random distortion is missing horizontal edge nodes (${i}, ${j}).`);
    mid.x = 0.5 * (a.x + b.x);
    mid.y = 0.5 * (a.y + b.y);
  }
  for (let j = 0; j < divisionsY; j++) for (let i = 0; i <= divisionsX; i++) {
    const a = nodeById.get(`Q8N_${2 * i}_${2 * j}`);
    const b = nodeById.get(`Q8N_${2 * i}_${2 * (j + 1)}`);
    const mid = nodeById.get(`Q8N_${2 * i}_${2 * j + 1}`);
    if (!a || !b || !mid) throw new Error(`Q8 MMS random distortion is missing vertical edge nodes (${i}, ${j}).`);
    mid.x = 0.5 * (a.x + b.x);
    mid.y = 0.5 * (a.y + b.y);
  }
}

function applyBilinearAngularCheckerboardDistortion(
  mesh: ReturnType<typeof generateStructuredQ8Rectangle>,
  amplitude: number
): void {
  const { divisionsX, divisionsY } = mesh;
  const spacingX = LENGTH / divisionsX;
  const spacingY = HEIGHT / divisionsY;
  const nodeById = new Map(mesh.nodes.map(node => [node.id, node]));
  const corner = (i: number, j: number) => {
    const node = nodeById.get(`Q8N_${2 * i}_${2 * j}`);
    if (!node) throw new Error(`Q8 MMS distortion is missing corner node (${i}, ${j}).`);
    return node;
  };

  // Keep the physical square boundary fixed. Interior corner-node offsets are
  // O(h), with a fixed dimensionless checkerboard amplitude at every level.
  for (let j = 1; j < divisionsY; j++) for (let i = 1; i < divisionsX; i++) {
    const node = corner(i, j);
    const xSign = (i + j) % 2 === 0 ? 1 : -1;
    const ySign = xSign;
    node.x += amplitude * spacingX * xSign;
    node.y += amplitude * spacingY * ySign;
  }

  // Straight-sided Q8 geometry: every midside node remains the exact physical
  // midpoint of its two corner nodes. This isolates angular/bilinear distortion
  // from curved-side and parasitic midside-node effects.
  for (let j = 0; j <= divisionsY; j++) for (let i = 0; i < divisionsX; i++) {
    const a = corner(i, j), b = corner(i + 1, j);
    const mid = nodeById.get(`Q8N_${2 * i + 1}_${2 * j}`);
    if (!mid) throw new Error(`Q8 MMS distortion is missing horizontal midside node (${i}, ${j}).`);
    mid.x = 0.5 * (a.x + b.x);
    mid.y = 0.5 * (a.y + b.y);
  }
  for (let j = 0; j < divisionsY; j++) for (let i = 0; i <= divisionsX; i++) {
    const a = corner(i, j), b = corner(i, j + 1);
    const mid = nodeById.get(`Q8N_${2 * i}_${2 * j + 1}`);
    if (!mid) throw new Error(`Q8 MMS distortion is missing vertical midside node (${i}, ${j}).`);
    mid.x = 0.5 * (a.x + b.x);
    mid.y = 0.5 * (a.y + b.y);
  }
}

function exactBodyForce(formulation: CSTFormulation): { bx: number; by: number } {
  const material = {
    id: "Q8 MMS isotropic material",
    E: YOUNGS_MODULUS,
    nu: POISSON_RATIO,
    thickness: THICKNESS
  };
  const constitutive = getCSTConstitutiveMatrix(material, formulation);
  return {
    bx: -2 * QUADRATIC_UX_COEFFICIENT * constitutive[0][0],
    by: -2 * QUADRATIC_UY_COEFFICIENT * constitutive[1][1]
  };
}

function createMmsModel(
  divisionsX: number,
  divisionsY: number,
  formulation: CSTFormulation,
  meshFamily: Q8MmsMeshFamily
): Q8Model2D {
  const material = {
    id: "Q8 MMS isotropic material",
    E: YOUNGS_MODULUS,
    nu: POISSON_RATIO,
    thickness: THICKNESS
  };
  const mesh = generateStructuredQ8Rectangle({
    width: LENGTH, height: HEIGHT, divisionsX, divisionsY, materialId: material.id
  });
  if (meshFamily === "affine-skew") {
    applyAffineSkew(mesh, AFFINE_SHEAR_PARAMETER);
  } else if (meshFamily === "bilinear-angular-checkerboard") {
    applyBilinearAngularCheckerboardDistortion(mesh, ANGULAR_VERTEX_OFFSET_RATIO);
  } else if (meshFamily === "seeded-random-corner") {
    applySeededRandomCornerDistortion(mesh, RANDOM_CORNER_OFFSET_RATIO, RANDOM_CORNER_SEED);
  } else if (meshFamily === "physical-curved-top") {
    applyPhysicalCurvedTopGeometry(mesh, PHYSICAL_CURVED_TOP_AMPLITUDE);
  } else if (meshFamily === "parasitic-interior-curved-sides") {
    applyParasiticInteriorCurvedSides(mesh, PARASITIC_MIDSIDE_OFFSET_RATIO);
  } else if (meshFamily === "tangential-interior-midsides") {
    applyTangentialMidsideOffsets(mesh, TANGENTIAL_MIDSIDE_OFFSET_RATIO, false);
  } else if (meshFamily === "tangential-boundary-midsides") {
    applyTangentialMidsideOffsets(mesh, TANGENTIAL_MIDSIDE_OFFSET_RATIO, true);
  }
  // The added quadratic displacement terms produce constant exact body-force
  // densities: b = -div(sigma), with sigma = D * epsilon.
  const { bx: bodyForceX, by: bodyForceY } = exactBodyForce(formulation);
  const tolerance = 1e-12;
  const supports = mesh.nodes.filter(node => {
    if (meshFamily === "physical-curved-top" || meshFamily === "parasitic-interior-curved-sides"
      || meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides") {
      return isStructuredBoundaryNode(node, divisionsX, divisionsY);
    }
    if (meshFamily === "affine-skew") {
      const unshearedX = node.x - AFFINE_SHEAR_PARAMETER * node.y;
      return Math.abs(unshearedX) <= tolerance
        || Math.abs(unshearedX - LENGTH) <= tolerance
        || Math.abs(node.y) <= tolerance
        || Math.abs(node.y - HEIGHT) <= tolerance;
    }
    return Math.abs(node.x) <= tolerance || Math.abs(node.x - LENGTH) <= tolerance
      || Math.abs(node.y) <= tolerance || Math.abs(node.y - HEIGHT) <= tolerance;
  }).map(node => {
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
    bodyForces: mesh.elements.map(element => ({
      id: `Q8 MMS body force ${element.id}`,
      element: element.id,
      bx: bodyForceX,
      by: bodyForceY
    }))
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
  order: 3 | 7,
  displacementOverride?: Record<string, { ux: number; uy: number }>
): NormErrors {
  const displacementValues = displacementOverride ?? result.displacement;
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
      const value = displacementValues[id];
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
    | "nodalInterpolationDisplacementRelativeL2Error7x7"
    | "nodalInterpolationStrainEnergyRelativeL2Error7x7"
    | "nodalInterpolationStressRelativeL2Error7x7"
): Q8MmsMetricFit {
  const points = rows.map(row => ({
    x: Math.log(row.effectiveMeshSize),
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
  formulation: CSTFormulation = "plane-stress",
  meshFamily: Q8MmsMeshFamily = "regular",
  stiffnessIntegrationOrder: 3 | 5 = 3
): Q8MmsStudy {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") {
    throw new Error("Q8 MMS formulation must be plane-stress or plane-strain.");
  }
  if (stiffnessIntegrationOrder !== 3 && stiffnessIntegrationOrder !== 5) {
    throw new Error("Q8 MMS stiffness integration order must be 3 or 5.");
  }
  if (meshFamily !== "regular" && meshFamily !== "affine-skew"
    && meshFamily !== "bilinear-angular-checkerboard" && meshFamily !== "seeded-random-corner"
    && meshFamily !== "physical-curved-top" && meshFamily !== "parasitic-interior-curved-sides"
    && meshFamily !== "tangential-interior-midsides" && meshFamily !== "tangential-boundary-midsides") {
    throw new Error("Q8 MMS mesh family is not supported.");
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
    const model = createMmsModel(resolution.divisionsX, resolution.divisionsY, formulation, meshFamily);
    const started = performance.now();
    const result = solveQ8_2D(model, formulation, { integrationOrder: stiffnessIntegrationOrder, maxDof: 8000 });
    const elapsedMs = performance.now() - started;
    const coarse = evaluateNormErrors(model, result, formulation, 3);
    const primary = evaluateNormErrors(model, result, formulation, 7);
    const exactNodalDisplacements: Record<string, { ux: number; uy: number }> = {};
    for (const node of model.nodes) exactNodalDisplacements[node.id] = exactDisplacement(node.x, node.y);
    const nodalInterpolation = evaluateNormErrors(
      model, result, formulation, 7, exactNodalDisplacements
    );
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
      meshFamily,
      meshDistortionAmplitude: meshFamily === "bilinear-angular-checkerboard" ? ANGULAR_VERTEX_OFFSET_RATIO
        : meshFamily === "seeded-random-corner" ? RANDOM_CORNER_OFFSET_RATIO
          : meshFamily === "physical-curved-top" ? PHYSICAL_CURVED_TOP_AMPLITUDE
            : meshFamily === "parasitic-interior-curved-sides" ? PARASITIC_MIDSIDE_OFFSET_RATIO
            : meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides"
              ? TANGENTIAL_MIDSIDE_OFFSET_RATIO : 0,
      meshShearParameter: meshFamily === "affine-skew" ? AFFINE_SHEAR_PARAMETER : 0,
      meshRandomSeed: meshFamily === "seeded-random-corner" ? RANDOM_CORNER_SEED : null,
      stiffnessIntegrationOrder,
      effectiveMeshSize: Math.sqrt(
        (meshFamily === "physical-curved-top"
          ? LENGTH * HEIGHT * (1 + 2 * PHYSICAL_CURVED_TOP_AMPLITUDE / Math.PI)
          : LENGTH * HEIGHT) / (resolution.divisionsX * resolution.divisionsY)
      ),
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
      nodalInterpolationDisplacementRelativeL2Error7x7: nodalInterpolation.displacementRelativeL2,
      nodalInterpolationStrainEnergyRelativeL2Error7x7: nodalInterpolation.strainEnergyRelativeL2,
      nodalInterpolationStressRelativeL2Error7x7: nodalInterpolation.stressRelativeL2,
      femToNodalInterpolationDisplacementRatio:
        primary.displacementRelativeL2 / nodalInterpolation.displacementRelativeL2,
      femToNodalInterpolationStrainEnergyRatio:
        primary.strainEnergyRelativeL2 / nodalInterpolation.strainEnergyRelativeL2,
      femToNodalInterpolationStressRatio:
        primary.stressRelativeL2 / nodalInterpolation.stressRelativeL2,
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
      bodyForceX: exactBodyForce(formulation).bx,
      bodyForceY: exactBodyForce(formulation).by,
      minimumSampledDeterminantJ: result.meshQuality.minimumSampledDeterminant,
      minimumScaledJacobian: result.meshQuality.minimumScaledJacobian,
      maximumJacobianCondition: result.meshQuality.maximumJacobianCondition,
      poorElementCount: result.meshQuality.poorElementCount,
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
      manufacturedField: "harmonic fifth-degree potential gradient plus quadratic displacement enrichment",
      formulation,
      meshFamily,
      meshGeometry: meshFamily === "regular"
        ? "Uniform square mesh; straight-sided elements; affine element maps."
        : meshFamily === "affine-skew"
          ? "Unit-square reference grid transformed by x'=x+0.25*y, y'=y; all elements remain affine parallelograms and the physical domain is a parallelogram."
          : meshFamily === "seeded-random-corner"
            ? "Fixed-boundary square domain; interior corner nodes receive deterministic independent x/y offsets in [-0.06h,+0.06h], keyed by normalized rational coordinates and seed 20261202. Midside nodes are reset to physical edge midpoints; curved-side effects are excluded."
            : meshFamily === "physical-curved-top"
              ? "Geometry-consistent curved physical domain mapped by x'=x, y'=y*(1+0.12*sin(pi*x)); the top boundary is a smooth physical curve, the other three boundaries remain straight, and Q8 boundary midsides lie on the analytic curve at their parametric locations."
              : meshFamily === "parasitic-interior-curved-sides"
                ? "Unit-square physical domain with corner nodes and all external boundary nodes fixed; shared interior Q8 midside nodes are displaced normal to their original chords by alternating +/-0.06h, creating conforming parasitic curved internal interfaces without changing the outer domain."
                : meshFamily === "tangential-interior-midsides"
                  ? "Unit-square physical domain with all external boundary nodes fixed; shared interior Q8 midside nodes are displaced tangentially along their original straight chords by alternating +/-0.06h. The edges remain geometrically straight but have a nonuniform parametric mapping."
                  : meshFamily === "tangential-boundary-midsides"
                    ? "Unit-square physical domain; all boundary midside nodes are displaced tangentially along the same straight physical boundary segments by alternating +/-0.06h. The outer boundary remains the same square, while edge parameterization and adjacent element mappings change."
                    : "Fixed-boundary square domain with deterministic interior checkerboard corner offsets of the same alternating sign in x and y, each equal to 0.10*h; straight midsides are reset to physical edge midpoints. This gives canonical angular parameters delta_x=delta_y=0.20 and deliberately excludes curved-side distortion.",
      meshDistortionAmplitude: meshFamily === "bilinear-angular-checkerboard" ? ANGULAR_VERTEX_OFFSET_RATIO
        : meshFamily === "seeded-random-corner" ? RANDOM_CORNER_OFFSET_RATIO
          : meshFamily === "physical-curved-top" ? PHYSICAL_CURVED_TOP_AMPLITUDE
            : meshFamily === "parasitic-interior-curved-sides" ? PARASITIC_MIDSIDE_OFFSET_RATIO
            : meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides"
              ? TANGENTIAL_MIDSIDE_OFFSET_RATIO : 0,
      meshShearParameter: meshFamily === "affine-skew" ? AFFINE_SHEAR_PARAMETER : 0,
      meshRandomSeed: meshFamily === "seeded-random-corner" ? RANDOM_CORNER_SEED : null,
      stiffnessIntegrationOrder,
      bodyForce: "constant nonzero; analytically derived from the quadratic displacement enrichment",
      normQuadrature: "7x7 primary; 3x3 sensitivity diagnostic",
      note: "The manufactured displacement is u=grad(phi)+[B*x^2,C*y^2], where phi=A*Re((x+i*y)^5), B=4*A and C=4*A. The harmonic-potential part satisfies homogeneous Navier equilibrium in physical coordinates. The quadratic enrichment contributes constant body-force densities bx=-2*B*D11 and by=-2*C*D22 for the selected plane-stress or plane-strain constitutive matrix D. Exact displacement is prescribed on the complete physical boundary and the constant body force is integrated elementwise. For physical-curved-top, the domain map is x'=x, y'=y*(1+0.12*sin(pi*x)); its exact area is 1+0.24/pi and this area is used in effective mesh size. For parasitic-interior-curved-sides, only shared internal midside nodes are offset and the external square boundary remains fixed. For tangential-interior-midsides and tangential-boundary-midsides, the Q8 midside nodes are shifted along their original chords; the physical square boundary remains geometrically straight, although its parametric node placement changes in the boundary variant. Displacement L2, constitutive strain-energy and tensor stress L2 norms are integrated independently at 7x7 Gauss points; 3x3 is retained as a quadrature-sensitivity diagnostic. The exact nodal Q8 interpolant is also evaluated independently at 7x7 Gauss points; FEM-to-interpolant error ratios are diagnostics only and are not Céa constants or certified estimators. The stiffness matrix uses the explicit stiffnessIntegrationOrder setting (3x3 or 5x5). The log-log fits are descriptive and are not presented as GCI or proof of the asymptotic regime."
    },
    displacementErrorLogLogFit: fitMetric(rows, "displacementRelativeL2Error7x7"),
    strainEnergyErrorLogLogFit: fitMetric(rows, "strainEnergyRelativeL2Error7x7"),
    stressErrorLogLogFit: fitMetric(rows, "stressRelativeL2Error7x7"),
    nodalInterpolationDisplacementErrorLogLogFit:
      fitMetric(rows, "nodalInterpolationDisplacementRelativeL2Error7x7"),
    nodalInterpolationStrainEnergyErrorLogLogFit:
      fitMetric(rows, "nodalInterpolationStrainEnergyRelativeL2Error7x7"),
    nodalInterpolationStressErrorLogLogFit:
      fitMetric(rows, "nodalInterpolationStressRelativeL2Error7x7"),
    rows
  };
}
