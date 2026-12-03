import type { Node2D, Q8Model2D } from "../../domain/model";
import { generateStructuredQ8Rectangle } from "../mesh-generator";
import {
  evaluateQ8ElementStateAtNaturalPoint,
  q8ShapeFunctions
} from "../q8-element";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "../plane-stress-cst";
import { solveQ8_2D } from "../q8-global";
import { solveSparseCholesky } from "../sparse-cholesky";
import { computePlanarMomentBalance } from "../equilibrium";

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
  forceBalanceReference: number;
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
  for (let j = 0; j <= divisionsY; j++) {
    const isBoundaryEdge = j === 0 || j === divisionsY;
    if (includeBoundary !== isBoundaryEdge) continue;
    for (let i = 0; i < divisionsX; i++) {
      const mid = nodeById.get(`Q8N_${2 * i + 1}_${2 * j}`);
      if (!mid) throw new Error(`Q8 MMS tangential study is missing horizontal midside node (${i}, ${j}).`);
      const sign = (i + j) % 2 === 0 ? 1 : -1;
      mid.x += sign * amplitude * spacingX;
    }
  }
  for (let i = 0; i <= divisionsX; i++) {
    const isBoundaryEdge = i === 0 || i === divisionsX;
    if (includeBoundary !== isBoundaryEdge) continue;
    for (let j = 0; j < divisionsY; j++) {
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
  meshFamily: Q8MmsMeshFamily,
  randomSeed = RANDOM_CORNER_SEED,
  randomAmplitude = RANDOM_CORNER_OFFSET_RATIO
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
    applySeededRandomCornerDistortion(mesh, randomAmplitude, randomSeed);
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

export type Q8MmsStudyOptions = {
  randomSeed?: number;
  randomDistortionAmplitude?: number;
};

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
  stiffnessIntegrationOrder: 3 | 5 = 3,
  options: Q8MmsStudyOptions = {}
): Q8MmsStudy {
  const randomSeed = options.randomSeed ?? RANDOM_CORNER_SEED;
  const randomAmplitude = options.randomDistortionAmplitude ?? RANDOM_CORNER_OFFSET_RATIO;
  if (meshFamily === "seeded-random-corner") {
    if (!Number.isSafeInteger(randomSeed) || randomSeed < 0 || randomSeed > 0xffffffff) {
      throw new Error("Q8 MMS random seed must be an unsigned 32-bit integer.");
    }
    if (!Number.isFinite(randomAmplitude) || randomAmplitude <= 0 || randomAmplitude > 0.2) {
      throw new Error("Q8 MMS random distortion amplitude must be in (0, 0.2].");
    }
  }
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
    const model = createMmsModel(
      resolution.divisionsX, resolution.divisionsY, formulation, meshFamily, randomSeed, randomAmplitude
    );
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
        : meshFamily === "seeded-random-corner" ? randomAmplitude
          : meshFamily === "physical-curved-top" ? PHYSICAL_CURVED_TOP_AMPLITUDE
            : meshFamily === "parasitic-interior-curved-sides" ? PARASITIC_MIDSIDE_OFFSET_RATIO
            : meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides"
              ? TANGENTIAL_MIDSIDE_OFFSET_RATIO : 0,
      meshShearParameter: meshFamily === "affine-skew" ? AFFINE_SHEAR_PARAMETER : 0,
      meshRandomSeed: meshFamily === "seeded-random-corner" ? randomSeed : null,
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
      forceBalanceReference: result.forceBalanceReference,
      forceBalanceRelative: result.relativeForceBalance
        ?? (result.forceBalance.resultant === 0 ? 0 : Number.MAX_SAFE_INTEGER),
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
            ? `Fixed-boundary square domain; interior corner nodes receive deterministic independent x/y offsets in [-${randomAmplitude}h,+${randomAmplitude}h], keyed by normalized rational coordinates and seed ${randomSeed}. Midside nodes are reset to physical edge midpoints; curved-side effects are excluded.`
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
        : meshFamily === "seeded-random-corner" ? randomAmplitude
          : meshFamily === "physical-curved-top" ? PHYSICAL_CURVED_TOP_AMPLITUDE
            : meshFamily === "parasitic-interior-curved-sides" ? PARASITIC_MIDSIDE_OFFSET_RATIO
            : meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides"
              ? TANGENTIAL_MIDSIDE_OFFSET_RATIO : 0,
      meshShearParameter: meshFamily === "affine-skew" ? AFFINE_SHEAR_PARAMETER : 0,
      meshRandomSeed: meshFamily === "seeded-random-corner" ? randomSeed : null,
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


type Q9ElementRecord = {
  id: string;
  nodeIds: [string, string, string, string, string, string, string, string, string];
  materialId: string;
};
type Q9MeshRecord = {
  nodes: Node2D[];
  elements: Q9ElementRecord[];
  supports: Q8Model2D["supports"];
  bodyForces: NonNullable<Q8Model2D["bodyForces"]>;
};

function q9ShapeFunctions(xi: number, eta: number): number[] {
  const lx = [0.5 * xi * (xi - 1), 1 - xi * xi, 0.5 * xi * (xi + 1)];
  const le = [0.5 * eta * (eta - 1), 1 - eta * eta, 0.5 * eta * (eta + 1)];
  return [
    lx[0] * le[0], lx[2] * le[0], lx[2] * le[2], lx[0] * le[2],
    lx[1] * le[0], lx[2] * le[1], lx[1] * le[2], lx[0] * le[1],
    lx[1] * le[1]
  ];
}

function q9ShapeFunctionDerivatives(xi: number, eta: number): { dXi: number[]; dEta: number[] } {
  const lx = [0.5 * xi * (xi - 1), 1 - xi * xi, 0.5 * xi * (xi + 1)];
  const dlx = [xi - 0.5, -2 * xi, xi + 0.5];
  const le = [0.5 * eta * (eta - 1), 1 - eta * eta, 0.5 * eta * (eta + 1)];
  const dle = [eta - 0.5, -2 * eta, eta + 0.5];
  return {
    dXi: [
      dlx[0] * le[0], dlx[2] * le[0], dlx[2] * le[2], dlx[0] * le[2],
      dlx[1] * le[0], dlx[2] * le[1], dlx[1] * le[2], dlx[0] * le[1],
      dlx[1] * le[1]
    ],
    dEta: [
      lx[0] * dle[0], lx[2] * dle[0], lx[2] * dle[2], lx[0] * dle[2],
      lx[1] * dle[0], lx[2] * dle[1], lx[1] * dle[2], lx[0] * dle[1],
      lx[1] * dle[1]
    ]
  };
}

function createMatchedQ9Mesh(model: Q8Model2D): Q9MeshRecord {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const nodes = [...model.nodes];
  const elements: Q9ElementRecord[] = model.elements.map(element => {
    const q8Nodes = element.nodes.map(id => {
      const node = nodeById.get(id);
      if (!node) throw new Error("Q9 comparison cannot find Q8 geometry node " + id + ".");
      return node;
    });
    const centerShape = q8ShapeFunctions(0, 0);
    const center = {
      id: "Q9C_" + element.id,
      x: centerShape.reduce((sum, value, i) => sum + value * q8Nodes[i].x, 0),
      y: centerShape.reduce((sum, value, i) => sum + value * q8Nodes[i].y, 0)
    };
    nodes.push(center);
    return {
      id: element.id,
      nodeIds: [...element.nodes, center.id] as Q9ElementRecord["nodeIds"],
      materialId: element.material
    };
  });
  return {
    nodes,
    elements,
    supports: model.supports,
    bodyForces: model.bodyForces ?? []
  };
}

type Q9Point = {
  determinantJ: number;
  B: number[][];
  x: number;
  y: number;
};

function evaluateQ9Point(nodes: readonly Node2D[], xi: number, eta: number): Q9Point {
  const shape = q9ShapeFunctions(xi, eta);
  const derivatives = q9ShapeFunctionDerivatives(xi, eta);
  let dxDxi = 0, dxDeta = 0, dyDxi = 0, dyDeta = 0, x = 0, y = 0;
  for (let i = 0; i < 9; i++) {
    x += shape[i] * nodes[i].x;
    y += shape[i] * nodes[i].y;
    dxDxi += derivatives.dXi[i] * nodes[i].x;
    dxDeta += derivatives.dEta[i] * nodes[i].x;
    dyDxi += derivatives.dXi[i] * nodes[i].y;
    dyDeta += derivatives.dEta[i] * nodes[i].y;
  }
  const determinantJ = dxDxi * dyDeta - dxDeta * dyDxi;
  if (!(determinantJ > 0) || !Number.isFinite(determinantJ)) {
    throw new Error("Q9 comparison encountered a non-positive or non-finite Jacobian.");
  }
  const dX = derivatives.dXi.map((value, i) =>
    (dyDeta * value - dyDxi * derivatives.dEta[i]) / determinantJ);
  const dY = derivatives.dXi.map((value, i) =>
    (-dxDeta * value + dxDxi * derivatives.dEta[i]) / determinantJ);
  const B = Array.from({ length: 3 }, () => Array(18).fill(0) as number[]);
  for (let i = 0; i < 9; i++) {
    B[0][2 * i] = dX[i];
    B[1][2 * i + 1] = dY[i];
    B[2][2 * i] = dY[i];
    B[2][2 * i + 1] = dX[i];
  }
  return { determinantJ, B, x, y };
}

function q9MeshQuality(mesh: Q9MeshRecord): {
  minimumDeterminant: number;
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
} {
  let minimumDeterminant = Number.POSITIVE_INFINITY;
  let minimumScaledJacobian = Number.POSITIVE_INFINITY;
  let maximumJacobianCondition = 0;
  const byId = new Map(mesh.nodes.map(node => [node.id, node]));
  for (const element of mesh.elements) {
    const nodes = element.nodeIds.map(id => byId.get(id)!) as Node2D[];
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const xi = -1 + i / 4, eta = -1 + j / 4;
      const derivatives = q9ShapeFunctionDerivatives(xi, eta);
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let n = 0; n < 9; n++) {
        j00 += derivatives.dXi[n] * nodes[n].x;
        j01 += derivatives.dEta[n] * nodes[n].x;
        j10 += derivatives.dXi[n] * nodes[n].y;
        j11 += derivatives.dEta[n] * nodes[n].y;
      }
      const determinant = j00 * j11 - j01 * j10;
      if (!(determinant > 0) || !Number.isFinite(determinant)) {
        throw new Error("Q9 comparison mesh failed the positive-Jacobian quality grid.");
      }
      minimumDeterminant = Math.min(minimumDeterminant, determinant);
      minimumScaledJacobian = Math.min(
        minimumScaledJacobian,
        determinant / (Math.hypot(j00, j10) * Math.hypot(j01, j11))
      );
      const frobenius = j00 * j00 + j01 * j01 + j10 * j10 + j11 * j11;
      const discriminant = Math.sqrt(Math.max(0, frobenius * frobenius - 4 * determinant * determinant));
      const lambdaMax = 0.5 * (frobenius + discriminant);
      const lambdaMin = 0.5 * (frobenius - discriminant);
      if (!(lambdaMin > 0)) throw new Error("Q9 comparison mesh has a singular mapping Jacobian.");
      maximumJacobianCondition = Math.max(maximumJacobianCondition, Math.sqrt(lambdaMax / lambdaMin));
    }
  }
  return { minimumDeterminant, minimumScaledJacobian, maximumJacobianCondition };
}

const Q9_GAUSS_RULES = {
  3: {
    x: [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)],
    w: [5 / 9, 8 / 9, 5 / 9]
  },
  5: {
    x: [
      -0.9061798459386640, -0.5384693101056831, 0,
      0.5384693101056831, 0.9061798459386640
    ],
    w: [
      0.2369268850561891, 0.4786286704993665, 0.5688888888888889,
      0.4786286704993665, 0.2369268850561891
    ]
  }
} as const;

type Q9SolveResult = {
  displacement: Record<string, { ux: number; uy: number }>;
  solverRelativeResidual: number;
  freeDofResidual: number;
  forceBalanceRelative: number;
  momentBalanceRelative: number;
  nodalDofs: number;
  solverDofs: number;
  meshQuality: ReturnType<typeof q9MeshQuality>;
};

function solveMatchedQ9(
  mesh: Q9MeshRecord,
  formulation: CSTFormulation,
  stiffnessIntegrationOrder: 3 | 5
): Q9SolveResult {
  const material = {
    id: "Q8 MMS isotropic material",
    E: YOUNGS_MODULUS,
    nu: POISSON_RATIO,
    thickness: THICKNESS
  };
  const D = getCSTConstitutiveMatrix(material, formulation);
  const nodeIndex = new Map(mesh.nodes.map((node, index) => [node.id, index]));
  const stiffness = Array.from({ length: mesh.nodes.length * 2 }, () => new Map<number, number>());
  const force = Array(mesh.nodes.length * 2).fill(0) as number[];
  const stiffnessRule = Q9_GAUSS_RULES[stiffnessIntegrationOrder];
  // Keep the consistent body-force integration fixed at 3x3 in both runs;
  // only the stiffness quadrature changes in this sensitivity experiment.
  const loadRule = Q9_GAUSS_RULES[3];
  const bodyByElement = new Map(mesh.bodyForces.map(item => [item.element, item]));
  let externalX = 0, externalY = 0;
  for (const element of mesh.elements) {
    const nodes = element.nodeIds.map(id => {
      const node = mesh.nodes[nodeIndex.get(id)!];
      if (!node) throw new Error("Q9 element references a missing node.");
      return node;
    });
    const dofs = element.nodeIds.flatMap(id => {
      const index = nodeIndex.get(id)!;
      return [2 * index, 2 * index + 1];
    });
    const local = Array.from({ length: 18 }, () => Array(18).fill(0) as number[]);
    const body = bodyByElement.get(element.id);
    for (let ix = 0; ix < stiffnessRule.x.length; ix++) for (let iy = 0; iy < stiffnessRule.x.length; iy++) {
      const xi = stiffnessRule.x[ix], eta = stiffnessRule.x[iy];
      const weight = stiffnessRule.w[ix] * stiffnessRule.w[iy];
      const point = evaluateQ9Point(nodes, xi, eta);
      const scale = point.determinantJ * weight * THICKNESS;
      for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) {
        let value = 0;
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
          value += point.B[a][i] * D[a][b] * point.B[b][j];
        }
        local[i][j] += value * scale;
      }
    }
    let area = 0;
    for (let ix = 0; ix < loadRule.x.length; ix++) for (let iy = 0; iy < loadRule.x.length; iy++) {
      const xi = loadRule.x[ix], eta = loadRule.x[iy];
      const weight = loadRule.w[ix] * loadRule.w[iy];
      const point = evaluateQ9Point(nodes, xi, eta);
      const shape = q9ShapeFunctions(xi, eta);
      const scale = point.determinantJ * weight * THICKNESS;
      area += point.determinantJ * weight;
      if (body) for (let i = 0; i < 9; i++) {
        force[dofs[2 * i]] += shape[i] * body.bx * scale;
        force[dofs[2 * i + 1]] += shape[i] * body.by * scale;
      }
    }
    if (body) {
      externalX += area * THICKNESS * body.bx;
      externalY += area * THICKNESS * body.by;
    }
    for (let i = 0; i < 18; i++) for (let j = 0; j < 18; j++) {
      if (local[i][j] === 0) continue;
      const row = dofs[i], col = dofs[j];
      stiffness[row].set(col, (stiffness[row].get(col) ?? 0) + local[i][j]);
    }
  }
  const fixed = new Map<number, number>();
  for (const support of mesh.supports) {
    const index = nodeIndex.get(support.node);
    if (index === undefined) throw new Error("Q9 support references a missing node.");
    if (support.ux !== null) fixed.set(2 * index, support.ux);
    if (support.uy !== null) fixed.set(2 * index + 1, support.uy);
  }
  const dofCount = force.length;
  const free = Array.from({ length: dofCount }, (_, i) => i).filter(i => !fixed.has(i));
  const freeIndex = new Map(free.map((dof, index) => [dof, index]));
  const reduced: Map<number, number>[] = Array.from({ length: free.length }, () => new Map<number, number>());
  const rhs = free.map(row => force[row] - [...fixed].reduce(
    (sum, [col, value]) => sum + (stiffness[row].get(col) ?? 0) * value, 0
  ));
  for (let i = 0; i < free.length; i++) {
    for (const [globalCol, value] of stiffness[free[i]]) {
      const j = freeIndex.get(globalCol);
      if (j !== undefined && j <= i) reduced[i].set(j, value);
    }
  }
  const solved = free.length
    ? solveSparseCholesky(reduced, rhs, { maxDimension: 8000, ordering: "rcm" })
    : { solution: [], relativeResidual: 0 };
  const u = Array(dofCount).fill(0) as number[];
  fixed.forEach((value, dof) => { u[dof] = value; });
  free.forEach((dof, i) => { u[dof] = solved.solution[i]; });
  const internal = stiffness.map(row => {
    let value = 0;
    for (const [col, coefficient] of row) value += coefficient * u[col];
    return value;
  });
  const residual = internal.map((value, i) => value - force[i]);
  const freeDofResidual = Math.sqrt(free.reduce((sum, dof) => sum + residual[dof] ** 2, 0));
  const displacement: Q9SolveResult["displacement"] = {};
  let reactionX = 0, reactionY = 0;
  mesh.nodes.forEach((node, index) => {
    displacement[node.id] = { ux: u[2 * index], uy: u[2 * index + 1] };
    if (fixed.has(2 * index)) reactionX += residual[2 * index];
    if (fixed.has(2 * index + 1)) reactionY += residual[2 * index + 1];
  });
  const forceBalanceRelative = Math.hypot(reactionX + externalX, reactionY + externalY)
    / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH);
  const moment = computePlanarMomentBalance(mesh.nodes, force, residual);
  const momentBalanceRelative = Math.abs(moment.residual)
    / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH ** 2);
  return {
    displacement,
    solverRelativeResidual: solved.relativeResidual,
    freeDofResidual,
    forceBalanceRelative,
    momentBalanceRelative,
    nodalDofs: dofCount,
    solverDofs: free.length,
    meshQuality: q9MeshQuality(mesh)
  };
}

type Q9NormErrors = { displacementRelativeL2: number; strainEnergyRelativeL2: number; stressRelativeL2: number };

function evaluateQ9NormErrors(
  mesh: Q9MeshRecord,
  displacement: Record<string, { ux: number; uy: number }>,
  formulation: CSTFormulation
): Q9NormErrors {
  const material = {
    id: "Q8 MMS isotropic material",
    E: YOUNGS_MODULUS,
    nu: POISSON_RATIO,
    thickness: THICKNESS
  };
  const D = getCSTConstitutiveMatrix(material, formulation);
  const gauss = [
    -0.9491079123427585, -0.7415311855993945, -0.4058451513773972,
    0, 0.4058451513773972, 0.7415311855993945, 0.9491079123427585
  ];
  const weights = [
    0.1294849661688697, 0.2797053914892766, 0.3818300505051189,
    0.4179591836734694, 0.3818300505051189, 0.2797053914892766,
    0.1294849661688697
  ];
  const byId = new Map(mesh.nodes.map(node => [node.id, node]));
  let uErr = 0, uRef = 0, eErr = 0, eRef = 0, sErr = 0, sRef = 0;
  for (const element of mesh.elements) {
    const nodes = element.nodeIds.map(id => byId.get(id)!);
    const values = element.nodeIds.flatMap(id => {
      const value = displacement[id];
      if (!value) throw new Error("Q9 norm recovery is missing nodal displacement.");
      return [value.ux, value.uy];
    });
    for (let ix = 0; ix < 7; ix++) for (let iy = 0; iy < 7; iy++) {
      const point = evaluateQ9Point(nodes, gauss[ix], gauss[iy]);
      const shape = q9ShapeFunctions(gauss[ix], gauss[iy]);
      let ux = 0, uy = 0, ex = 0, ey = 0, gamma = 0;
      for (let i = 0; i < 9; i++) {
        ux += shape[i] * values[2 * i];
        uy += shape[i] * values[2 * i + 1];
        ex += point.B[0][2 * i] * values[2 * i] + point.B[0][2 * i + 1] * values[2 * i + 1];
        ey += point.B[1][2 * i] * values[2 * i] + point.B[1][2 * i + 1] * values[2 * i + 1];
        gamma += point.B[2][2 * i] * values[2 * i] + point.B[2][2 * i + 1] * values[2 * i + 1];
      }
      const exactU = exactDisplacement(point.x, point.y);
      const exactEps = exactStrain(point.x, point.y);
      const strainError = [ex - exactEps[0], ey - exactEps[1], gamma - exactEps[2]];
      const stress = D.map(row => row.reduce((sum, value, i) => sum + value * [ex, ey, gamma][i], 0));
      const exactStress = D.map(row => row.reduce((sum, value, i) => sum + value * exactEps[i], 0));
      const stressError = stress.map((value, i) => value - exactStress[i]);
      const weight = weights[ix] * weights[iy] * point.determinantJ * THICKNESS;
      uErr += weight * ((ux - exactU.ux) ** 2 + (uy - exactU.uy) ** 2);
      uRef += weight * (exactU.ux ** 2 + exactU.uy ** 2);
      eErr += weight * quadraticForm(strainError, D);
      eRef += weight * quadraticForm(exactEps, D);
      sErr += weight * (stressError[0] ** 2 + stressError[1] ** 2 + 2 * stressError[2] ** 2);
      sRef += weight * (exactStress[0] ** 2 + exactStress[1] ** 2 + 2 * exactStress[2] ** 2);
    }
  }
  if (![uErr, uRef, eErr, eRef, sErr, sRef].every(Number.isFinite) || !(uRef > 0 && eRef > 0 && sRef > 0)) {
    throw new Error("Q9 MMS norm is zero or non-finite.");
  }
  return {
    displacementRelativeL2: Math.sqrt(uErr / uRef),
    strainEnergyRelativeL2: Math.sqrt(eErr / eRef),
    stressRelativeL2: Math.sqrt(sErr / sRef)
  };
}

function logLogFit(xValues: number[], yValues: number[]): Q8MmsMetricFit {
  const points = xValues.map((x, i) => ({ x: Math.log(x), y: Math.log(yValues[i]) }));
  const n = points.length;
  const meanX = points.reduce((sum, p) => sum + p.x, 0) / n;
  const meanY = points.reduce((sum, p) => sum + p.y, 0) / n;
  const sxx = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
  const sxy = points.reduce((sum, p) => sum + (p.x - meanX) * (p.y - meanY), 0);
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const residual = points.reduce((sum, p) => sum + (p.y - intercept - slope * p.x) ** 2, 0);
  const total = points.reduce((sum, p) => sum + (p.y - meanY) ** 2, 0);
  return {
    sampleCount: n,
    observedOrder: Number.isFinite(slope) ? slope : null,
    rSquared: total > 0 ? 1 - residual / total : 1,
    monotonicallyDecreasing: yValues.every((value, i) => i === 0 || value <= yValues[i - 1] * (1 + 1e-10)),
    diagnostic: "Descriptive log-log fit; approximation-space comparison only, not a GCI or certification."
  };
}

export type Q8Q9MmsComparison = {
  formulation: CSTFormulation;
  meshFamily: "tangential-interior-midsides" | "tangential-boundary-midsides";
  geometryMatchingMaximumAbsoluteDifference: number;
  q8DisplacementFit: Q8MmsMetricFit;
  q8EnergyFit: Q8MmsMetricFit;
  q8StressFit: Q8MmsMetricFit;
  q9DisplacementFit: Q8MmsMetricFit;
  q9EnergyFit: Q8MmsMetricFit;
  q9StressFit: Q8MmsMetricFit;
  rows: Array<{
    divisionsX: number;
    divisionsY: number;
    q8Nodes: number;
    q9Nodes: number;
    q8SolverDofs: number;
    q9SolverDofs: number;
    q8DisplacementError: number;
    q8EnergyError: number;
    q8StressError: number;
    q9DisplacementError: number;
    q9EnergyError: number;
    q9StressError: number;
    q8MinimumScaledJacobian: number;
    q9MinimumScaledJacobian: number;
    q8MaximumJacobianCondition: number;
    q9MaximumJacobianCondition: number;
    q8SolverResidual: number;
    q9SolverResidual: number;
    q8ForceBalanceRelative: number;
    q9ForceBalanceRelative: number;
    q8MomentBalanceRelative: number;
    q9MomentBalanceRelative: number;
  }>;
};

export function runQ8Q9MmsComparison(
  resolutions: Q8MmsResolution[] = [
    { divisionsX: 4, divisionsY: 4 },
    { divisionsX: 8, divisionsY: 8 },
    { divisionsX: 12, divisionsY: 12 },
    { divisionsX: 16, divisionsY: 16 },
    { divisionsX: 24, divisionsY: 24 }
  ],
  formulation: CSTFormulation = "plane-stress",
  meshFamily: "tangential-interior-midsides" | "tangential-boundary-midsides" = "tangential-interior-midsides"
): Q8Q9MmsComparison {
  if (meshFamily !== "tangential-interior-midsides" && meshFamily !== "tangential-boundary-midsides") {
    throw new Error("Q8/Q9 comparison requires one of the explicit tangential midside families.");
  }
  if (resolutions.length < 3) throw new Error("Q8/Q9 comparison requires at least three mesh levels.");
  const rows: Q8Q9MmsComparison["rows"] = [];
  let geometryMatchingMaximumAbsoluteDifference = 0;
  for (const resolution of resolutions) {
    const q8Model = createMmsModel(resolution.divisionsX, resolution.divisionsY, formulation, meshFamily);
    const q9Mesh = createMatchedQ9Mesh(q8Model);
    const q8Result = solveQ8_2D(q8Model, formulation, { integrationOrder: 3, maxDof: 8000 });
    const q9Result = solveMatchedQ9(q9Mesh, formulation, 3);
    const q8Errors = evaluateNormErrors(q8Model, q8Result, formulation, 7);
    const q9Errors = evaluateQ9NormErrors(q9Mesh, q9Result.displacement, formulation);
    const q8ById = new Map(q8Model.nodes.map(node => [node.id, node]));
    const q9ById = new Map(q9Mesh.nodes.map(node => [node.id, node]));
    for (const element of q8Model.elements) {
      const q8Nodes = element.nodes.map(id => q8ById.get(id)!);
      const q9Nodes = [...element.nodes, "Q9C_" + element.id].map(id => q9ById.get(id)!);
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const xi = -1 + i / 2, eta = -1 + j / 2;
        const n8 = q8ShapeFunctions(xi, eta), n9 = q9ShapeFunctions(xi, eta);
        let x8 = 0, y8 = 0, x9 = 0, y9 = 0;
        for (let n = 0; n < 8; n++) {
          x8 += n8[n] * q8Nodes[n].x; y8 += n8[n] * q8Nodes[n].y;
        }
        for (let n = 0; n < 9; n++) {
          x9 += n9[n] * q9Nodes[n].x; y9 += n9[n] * q9Nodes[n].y;
        }
        geometryMatchingMaximumAbsoluteDifference = Math.max(
          geometryMatchingMaximumAbsoluteDifference, Math.hypot(x8 - x9, y8 - y9)
        );
      }
    }
    rows.push({
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      q8Nodes: q8Model.nodes.length,
      q9Nodes: q9Mesh.nodes.length,
      q8SolverDofs: q8Result.dofAccounting.solverDofs,
      q9SolverDofs: q9Result.solverDofs,
      q8DisplacementError: q8Errors.displacementRelativeL2,
      q8EnergyError: q8Errors.strainEnergyRelativeL2,
      q8StressError: q8Errors.stressRelativeL2,
      q9DisplacementError: q9Errors.displacementRelativeL2,
      q9EnergyError: q9Errors.strainEnergyRelativeL2,
      q9StressError: q9Errors.stressRelativeL2,
      q8MinimumScaledJacobian: q8Result.meshQuality.minimumScaledJacobian,
      q9MinimumScaledJacobian: q9Result.meshQuality.minimumScaledJacobian,
      q8MaximumJacobianCondition: q8Result.meshQuality.maximumJacobianCondition,
      q9MaximumJacobianCondition: q9Result.meshQuality.maximumJacobianCondition,
      q8SolverResidual: q8Result.solver.relativeResidual,
      q9SolverResidual: q9Result.solverRelativeResidual,
      q8ForceBalanceRelative: q8Result.forceBalance.resultant
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH),
      q9ForceBalanceRelative: q9Result.forceBalanceRelative,
      q8MomentBalanceRelative: Math.abs(q8Result.momentBalance.residual)
        / (YOUNGS_MODULUS * AMPLITUDE * THICKNESS * LENGTH ** 2),
      q9MomentBalanceRelative: q9Result.momentBalanceRelative
    });
  }
  const h = rows.map(row => Math.sqrt(
    (meshFamily === "tangential-interior-midsides" || meshFamily === "tangential-boundary-midsides"
      ? LENGTH * HEIGHT : LENGTH * HEIGHT) / (row.divisionsX * row.divisionsY)
  ));
  return {
    formulation,
    meshFamily,
    geometryMatchingMaximumAbsoluteDifference,
    q8DisplacementFit: logLogFit(h, rows.map(row => row.q8DisplacementError)),
    q8EnergyFit: logLogFit(h, rows.map(row => row.q8EnergyError)),
    q8StressFit: logLogFit(h, rows.map(row => row.q8StressError)),
    q9DisplacementFit: logLogFit(h, rows.map(row => row.q9DisplacementError)),
    q9EnergyFit: logLogFit(h, rows.map(row => row.q9EnergyError)),
    q9StressFit: logLogFit(h, rows.map(row => row.q9StressError)),
    rows
  };
}


export type Q9QuadratureSensitivity = {
  formulation: CSTFormulation;
  meshFamily: "tangential-interior-midsides" | "tangential-boundary-midsides";
  stiffnessQuadratureComparison: "3x3 versus 5x5; body-force integration fixed at 3x3; error norms fixed at 7x7";
  q9ThreePointDisplacementFit: Q8MmsMetricFit;
  q9FivePointDisplacementFit: Q8MmsMetricFit;
  q9ThreePointEnergyFit: Q8MmsMetricFit;
  q9FivePointEnergyFit: Q8MmsMetricFit;
  q9ThreePointStressFit: Q8MmsMetricFit;
  q9FivePointStressFit: Q8MmsMetricFit;
  rows: Array<{
    divisionsX: number;
    divisionsY: number;
    q9Nodes: number;
    q9SolverDofs: number;
    displacementError3x3: number;
    displacementError5x5: number;
    energyError3x3: number;
    energyError5x5: number;
    stressError3x3: number;
    stressError5x5: number;
    nodalSolutionRelativeDifference3x3Vs5x5: number;
    displacementErrorRelativeDifference: number;
    energyErrorRelativeDifference: number;
    stressErrorRelativeDifference: number;
    solverResidual3x3: number;
    solverResidual5x5: number;
    freeDofResidual3x3: number;
    freeDofResidual5x5: number;
    forceBalanceRelative3x3: number;
    forceBalanceRelative5x5: number;
    momentBalanceRelative3x3: number;
    momentBalanceRelative5x5: number;
    minimumScaledJacobian: number;
    maximumJacobianCondition: number;
  }>;
};

export function runQ9QuadratureSensitivity(
  resolutions: Q8MmsResolution[] = [
    { divisionsX: 4, divisionsY: 4 },
    { divisionsX: 8, divisionsY: 8 },
    { divisionsX: 12, divisionsY: 12 },
    { divisionsX: 16, divisionsY: 16 },
    { divisionsX: 24, divisionsY: 24 }
  ],
  formulation: CSTFormulation = "plane-stress",
  meshFamily: "tangential-interior-midsides" | "tangential-boundary-midsides" = "tangential-interior-midsides"
): Q9QuadratureSensitivity {
  if (meshFamily !== "tangential-interior-midsides" && meshFamily !== "tangential-boundary-midsides") {
    throw new Error("Q9 quadrature sensitivity requires an explicit tangential midside family.");
  }
  if (resolutions.length < 3) throw new Error("Q9 quadrature sensitivity requires at least three mesh levels.");
  const rows: Q9QuadratureSensitivity["rows"] = [];
  for (const resolution of resolutions) {
    const model = createMmsModel(resolution.divisionsX, resolution.divisionsY, formulation, meshFamily);
    const mesh = createMatchedQ9Mesh(model);
    const three = solveMatchedQ9(mesh, formulation, 3);
    const five = solveMatchedQ9(mesh, formulation, 5);
    const errorsThree = evaluateQ9NormErrors(mesh, three.displacement, formulation);
    const errorsFive = evaluateQ9NormErrors(mesh, five.displacement, formulation);
    let solutionDifferenceSquared = 0, solutionReferenceSquared = 0;
    for (const node of mesh.nodes) {
      const a = three.displacement[node.id], b = five.displacement[node.id];
      solutionDifferenceSquared += (a.ux - b.ux) ** 2 + (a.uy - b.uy) ** 2;
      solutionReferenceSquared += b.ux ** 2 + b.uy ** 2;
    }
    const relativeDifference = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), Number.MIN_VALUE);
    rows.push({
      divisionsX: resolution.divisionsX,
      divisionsY: resolution.divisionsY,
      q9Nodes: mesh.nodes.length,
      q9SolverDofs: three.solverDofs,
      displacementError3x3: errorsThree.displacementRelativeL2,
      displacementError5x5: errorsFive.displacementRelativeL2,
      energyError3x3: errorsThree.strainEnergyRelativeL2,
      energyError5x5: errorsFive.strainEnergyRelativeL2,
      stressError3x3: errorsThree.stressRelativeL2,
      stressError5x5: errorsFive.stressRelativeL2,
      nodalSolutionRelativeDifference3x3Vs5x5:
        Math.sqrt(solutionDifferenceSquared / Math.max(solutionReferenceSquared, Number.MIN_VALUE)),
      displacementErrorRelativeDifference:
        relativeDifference(errorsThree.displacementRelativeL2, errorsFive.displacementRelativeL2),
      energyErrorRelativeDifference:
        relativeDifference(errorsThree.strainEnergyRelativeL2, errorsFive.strainEnergyRelativeL2),
      stressErrorRelativeDifference:
        relativeDifference(errorsThree.stressRelativeL2, errorsFive.stressRelativeL2),
      solverResidual3x3: three.solverRelativeResidual,
      solverResidual5x5: five.solverRelativeResidual,
      freeDofResidual3x3: three.freeDofResidual,
      freeDofResidual5x5: five.freeDofResidual,
      forceBalanceRelative3x3: three.forceBalanceRelative,
      forceBalanceRelative5x5: five.forceBalanceRelative,
      momentBalanceRelative3x3: three.momentBalanceRelative,
      momentBalanceRelative5x5: five.momentBalanceRelative,
      minimumScaledJacobian: Math.min(
        three.meshQuality.minimumScaledJacobian, five.meshQuality.minimumScaledJacobian
      ),
      maximumJacobianCondition: Math.max(
        three.meshQuality.maximumJacobianCondition, five.meshQuality.maximumJacobianCondition
      )
    });
  }
  const h = rows.map(row => Math.sqrt(LENGTH * HEIGHT / (row.divisionsX * row.divisionsY)));
  return {
    formulation,
    meshFamily,
    stiffnessQuadratureComparison: "3x3 versus 5x5; body-force integration fixed at 3x3; error norms fixed at 7x7",
    q9ThreePointDisplacementFit: logLogFit(h, rows.map(row => row.displacementError3x3)),
    q9FivePointDisplacementFit: logLogFit(h, rows.map(row => row.displacementError5x5)),
    q9ThreePointEnergyFit: logLogFit(h, rows.map(row => row.energyError3x3)),
    q9FivePointEnergyFit: logLogFit(h, rows.map(row => row.energyError5x5)),
    q9ThreePointStressFit: logLogFit(h, rows.map(row => row.stressError3x3)),
    q9FivePointStressFit: logLogFit(h, rows.map(row => row.stressError5x5)),
    rows
  };
}
