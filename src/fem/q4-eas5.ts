import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "./plane-stress-cst";
import { computeQ4ElementMatrices, q4ShapeFunctionDerivatives, type Q4ElementState, type Q4IntegrationPoint } from "./q4-element";

export type Q4EAS5ElementDiagnostics = {
  compatibleStiffness: number[][];
  rawStiffness: number[][];
  preSymmetrySkew: number;
  stiffnessQuadratureOrder: 3;
  reportingQuadratureOrder: 2;
};

export type Q4EAS5ElementMatrices = {
  area: number;
  D: number[][];
  stiffness: number[][];
  enhancedStrainMatrices: number[][][];
  internalH: number[][];
  couplingR: number[][];
  /** 2x2 constitutive reporting points; EAS5 stiffness uses 3x3 quadrature. */
  integrationPoints: Q4IntegrationPoint[];
  /** Present only when includeDiagnostics is explicitly requested. */
  diagnostics?: Q4EAS5ElementDiagnostics;
};

function solveSpd(matrix: number[][], rhs: number[][]): number[][] {
  const n = matrix.length;
  if (n === 0 || matrix.some(row => row.length !== n) || rhs.length !== n
    || rhs.some(row => row.length !== rhs[0].length)) throw new Error("Q4 EAS5 local solve received inconsistent dimensions.");
  const columns = rhs[0].length;
  const scale = Math.max(Number.MIN_VALUE, ...matrix.flat().map(Math.abs));
  const lower = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let value = matrix[i][j];
    for (let k = 0; k < j; k++) value -= lower[i][k] * lower[j][k];
    if (i === j) {
      if (!Number.isFinite(value) || value <= 1e-13 * scale) throw new Error("Q4 EAS5 internal matrix is singular or ill-conditioned.");
      lower[i][j] = Math.sqrt(value);
    } else lower[i][j] = value / lower[j][j];
  }
  const y = Array.from({ length: n }, () => Array(columns).fill(0) as number[]);
  for (let i = 0; i < n; i++) for (let col = 0; col < columns; col++) {
    let value = rhs[i][col];
    for (let k = 0; k < i; k++) value -= lower[i][k] * y[k][col];
    y[i][col] = value / lower[i][i];
  }
  const x = Array.from({ length: n }, () => Array(columns).fill(0) as number[]);
  for (let i = n - 1; i >= 0; i--) for (let col = 0; col < columns; col++) {
    let value = y[i][col];
    for (let k = i + 1; k < n; k++) value -= lower[k][i] * x[k][col];
    x[i][col] = value / lower[i][i];
  }
  if (x.some(row => row.some(value => !Number.isFinite(value)))) throw new Error("Q4 EAS5 condensation produced non-finite values.");
  return x;
}
function multiply(a: number[][], b: number[][]): number[][] {
  return a.map(row => Array.from({ length: b[0].length }, (_, j) => row.reduce((sum, value, k) => sum + value * b[k][j], 0)));
}
function transpose(a: number[][]): number[][] { return a[0].map((_, j) => a.map(row => row[j])); }
function compatiblePoint(
  nodes: [Node2D, Node2D, Node2D, Node2D], xi: number, eta: number
): Q4IntegrationPoint {
  const derivatives = q4ShapeFunctionDerivatives(xi, eta);
  let xXi = 0, yXi = 0, xEta = 0, yEta = 0;
  // Shape-function derivatives sum to zero. Subtract a local origin before
  // forming the Jacobian so large rigid translations do not cause cancellation.
  const originX = nodes[0].x;
  const originY = nodes[0].y;
  for (let i = 0; i < 4; i++) {
    xXi += derivatives.dXi[i] * (nodes[i].x - originX);
    yXi += derivatives.dXi[i] * (nodes[i].y - originY);
    xEta += derivatives.dEta[i] * (nodes[i].x - originX);
    yEta += derivatives.dEta[i] * (nodes[i].y - originY);
  }
  const determinantJ = xXi * yEta - xEta * yXi;
  if (!(determinantJ > 0) || !Number.isFinite(determinantJ)) {
    throw new Error("Q4 EAS5 has a non-positive or invalid Jacobian determinant.");
  }
  const dX = derivatives.dXi.map((value, i) =>
    (yEta * value - yXi * derivatives.dEta[i]) / determinantJ);
  const dY = derivatives.dXi.map((value, i) =>
    (-xEta * value + xXi * derivatives.dEta[i]) / determinantJ);
  const B = Array.from({ length: 3 }, () => Array(8).fill(0) as number[]);
  for (let i = 0; i < 4; i++) {
    B[0][2 * i] = dX[i];
    B[1][2 * i + 1] = dY[i];
    B[2][2 * i] = dY[i];
    B[2][2 * i + 1] = dX[i];
  }
  return { xi, eta, determinantJ, B };
}
function eas5Modes(xi: number, eta: number, determinantJ: number, determinantJ0: number, transform: number[][]): number[][] {
  const covariantModes = [
    [xi, 0, 0, 0, xi * eta],
    [0, eta, 0, 0, -xi * eta],
    [0, 0, xi, eta, xi * xi - eta * eta]
  ];
  return multiply(transform, covariantModes).map(row => row.map(value => value * determinantJ0 / determinantJ));
}

function centerCovariantToCartesian(nodes: [Node2D, Node2D, Node2D, Node2D]) {
  // Use coordinates relative to node 1; the Jacobian is translation-invariant,
  // while evaluating the raw alternating sums at large offsets loses precision.
  const x1 = nodes[0].x, y1 = nodes[0].y;
  const xXi = ((nodes[1].x - x1) + (nodes[2].x - x1) - (nodes[3].x - x1)) / 4;
  const yXi = ((nodes[1].y - y1) + (nodes[2].y - y1) - (nodes[3].y - y1)) / 4;
  const xEta = (-(nodes[1].x - x1) + (nodes[2].x - x1) + (nodes[3].x - x1)) / 4;
  const yEta = (-(nodes[1].y - y1) + (nodes[2].y - y1) + (nodes[3].y - y1)) / 4;
  const determinantJ0 = xXi * yEta - xEta * yXi;
  if (!(determinantJ0 > 0) || !Number.isFinite(determinantJ0)) throw new Error("Q4 EAS5 requires a positive center Jacobian.");
  // DIANA's tensor relation is eps_phys = (J0/J) T eps_iso T^T, T = J0^{-T}.
  // Convert that relation to the engineering-strain Voigt order
  // [eps_xixi, eps_etaeta, gamma_xieta] -> [eps_xx, eps_yy, gamma_xy].
  const inverseDeterminant = 1 / determinantJ0;
  const t11 = yEta * inverseDeterminant;
  const t12 = -xEta * inverseDeterminant;
  const t21 = -yXi * inverseDeterminant;
  const t22 = xXi * inverseDeterminant;
  // Engineering shear is gamma = 2*epsilon_xy. The normal-to-shear
  // terms therefore carry factor 2, while shear-to-normal terms carry 1.
  const transform = [
    [t11 * t11, t21 * t21, t11 * t21],
    [t12 * t12, t22 * t22, t12 * t22],
    [2 * t11 * t12, 2 * t21 * t22, t11 * t22 + t12 * t21]
  ];
  return { determinantJ0, transform };
}

/**
 * Simo-Rifai five-parameter enhanced-assumed-strain quadrilateral (Q4E5).
 * The covariant enhanced modes are mapped to physical Cartesian strains using
 * the center Jacobian and J0/J scaling, then statically condensed per element.
 */
export function computeQ4EAS5ElementMatrices(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress",
  options: { includeDiagnostics?: boolean } = {}
): Q4EAS5ElementMatrices {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 EAS5 formulation.");
  // Obtain compatible displacement B matrices. Do not apply plane-strain B-bar here.
  const base = computeQ4ElementMatrices(nodes, material, "plane-stress");
  const D = getCSTConstitutiveMatrix(material, formulation);
  const { determinantJ0, transform } = centerCovariantToCartesian(nodes);
  const Kuu = Array.from({ length: 8 }, () => Array(8).fill(0) as number[]);
  const H = Array.from({ length: 5 }, () => Array(5).fill(0) as number[]);
  const R = Array.from({ length: 5 }, () => Array(8).fill(0) as number[]);
  const enhancedStrainMatrices = base.integrationPoints.map(point =>
    eas5Modes(point.xi, point.eta, point.determinantJ, determinantJ0, transform));
  // The fifth Simo-Rifai mode has a (xi^2 - eta^2) shear component.
  // At 2x2 Gauss points that component vanishes; 3x3 quadrature samples it
  // and integrates the higher-order enhanced-strain interpolation more faithfully.
  const gauss = [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)];
  const gaussWeights = [5 / 9, 8 / 9, 5 / 9];
  for (let iXi = 0; iXi < 3; iXi++) for (let iEta = 0; iEta < 3; iEta++) {
    const point = compatiblePoint(nodes, gauss[iXi], gauss[iEta]);
    const G = eas5Modes(point.xi, point.eta, point.determinantJ, determinantJ0, transform);
    const B = point.B;
    const weight = point.determinantJ * material.thickness * gaussWeights[iXi] * gaussWeights[iEta];
    const BtDB = multiply(transpose(B), multiply(D, B));
    const GtDG = multiply(transpose(G), multiply(D, G));
    const GtDB = multiply(transpose(G), multiply(D, B));
    for (let row = 0; row < 8; row++) for (let column = 0; column < 8; column++) {
      Kuu[row][column] += BtDB[row][column] * weight;
    }
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 5; column++) H[row][column] += GtDG[row][column] * weight;
      for (let column = 0; column < 8; column++) R[row][column] += GtDB[row][column] * weight;
    }
    if ([...G.flat(), ...BtDB.flat(), ...GtDG.flat(), ...GtDB.flat()].some(value => !Number.isFinite(value))) {
      throw new Error("Q4 EAS5 integration produced non-finite coefficients.");
    }
  }
  const correction = multiply(transpose(R), solveSpd(H, R));
  const stiffness = Kuu.map((row, i) => row.map((value, j) => value - correction[i][j]));
  let preSymmetrySkew = 0;
  let rawScale = Number.MIN_VALUE;
  if (options.includeDiagnostics) {
    for (const row of stiffness) for (const value of row) rawScale = Math.max(rawScale, Math.abs(value));
    for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
      preSymmetrySkew = Math.max(preSymmetrySkew, Math.abs(stiffness[i][j] - stiffness[j][i]) / rawScale);
    }
  }
  const diagnostics: Q4EAS5ElementDiagnostics | undefined = options.includeDiagnostics ? {
    compatibleStiffness: Kuu.map(row => [...row]),
    rawStiffness: stiffness.map(row => [...row]),
    preSymmetrySkew,
    stiffnessQuadratureOrder: 3,
    reportingQuadratureOrder: 2
  } : undefined;
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const average = 0.5 * (stiffness[i][j] + stiffness[j][i]);
    stiffness[i][j] = average; stiffness[j][i] = average;
  }
  if (stiffness.some(row => row.some(value => !Number.isFinite(value)))) throw new Error("Q4 EAS5 condensed stiffness contains non-finite values.");
  return {
    area: base.area, D, stiffness, enhancedStrainMatrices, internalH: H, couplingR: R,
    integrationPoints: base.integrationPoints,
    ...(diagnostics ? { diagnostics } : {})
  };
}

/**
 * Returns constitutive stress samples at the 2x2 reporting points using
 * epsilon = B*u + G*alpha. In the linear-elastic EAS formulation the stress
 * is obtained from the constitutive law at the enhanced strain; this routine
 * does not perform extrapolation or stress smoothing.
 */
export function recoverQ4EAS5ElementState(
  matrices: Q4EAS5ElementMatrices,
  displacement: [number, number, number, number, number, number, number, number],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): Q4ElementState {
  if (displacement.some(value => !Number.isFinite(value))) throw new Error("Q4 EAS5 displacement vector must be finite.");
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 EAS5 recovery formulation.");
  const Rdu = matrices.couplingR.map(row => row.reduce((sum, value, index) => sum + value * displacement[index], 0));
  const alpha = solveSpd(matrices.internalH, Rdu.map(value => [-value])).map(row => row[0]);
  const integrationPoints = matrices.integrationPoints.map((point, index) => {
    const compatible = point.B.map(row => row.reduce((sum, value, dof) => sum + value * displacement[dof], 0));
    const enhanced = matrices.enhancedStrainMatrices[index].map(row => row.reduce((sum, value, parameter) => sum + value * alpha[parameter], 0));
    const strain = compatible.map((value, component) => value + enhanced[component]);
    const stress = matrices.D.map(row => row.reduce((sum, value, component) => sum + value * strain[component], 0));
    const [sx, sy, txy] = stress;
    const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
    const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
    if ([...strain, ...stress, sz, vonMises].some(value => !Number.isFinite(value))) throw new Error("Q4 EAS5 recovery produced non-finite strain or stress.");
    return { xi: point.xi, eta: point.eta, determinantJ: point.determinantJ,
      strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] },
      stress: { sx, sy, txy, sz }, vonMises };
  });
  return { area: matrices.area, integrationPoints };
}

/** Recover the EAS5 enhanced strain/stress field at an arbitrary parent-space point. */
export function evaluateQ4EAS5StateAtNaturalPoint(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  matrices: Q4EAS5ElementMatrices,
  displacement: [number, number, number, number, number, number, number, number],
  material: PlaneStressMaterial2D,
  xi: number,
  eta: number,
  formulation: CSTFormulation = "plane-stress"
): Q4ElementState["integrationPoints"][number] {
  if (![xi, eta].every(Number.isFinite) || xi < -1 - 1e-9 || xi > 1 + 1e-9 || eta < -1 - 1e-9 || eta > 1 + 1e-9) {
    throw new Error("Q4 EAS5 natural coordinates must lie within [-1, 1].");
  }
  if (displacement.some(value => !Number.isFinite(value))) throw new Error("Q4 EAS5 displacement vector must be finite.");
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 EAS5 recovery formulation.");
  const localXi = Math.max(-1, Math.min(1, xi)), localEta = Math.max(-1, Math.min(1, eta));
  const Rdu = matrices.couplingR.map(row => row.reduce((sum, value, index) => sum + value * displacement[index], 0));
  const alpha = solveSpd(matrices.internalH, Rdu.map(value => [-value])).map(row => row[0]);
  const point = compatiblePoint(nodes, localXi, localEta);
  const { determinantJ0, transform } = centerCovariantToCartesian(nodes);
  const G = eas5Modes(localXi, localEta, point.determinantJ, determinantJ0, transform);
  const compatible = point.B.map(row => row.reduce((sum, value, dof) => sum + value * displacement[dof], 0));
  const enhanced = G.map(row => row.reduce((sum, value, parameter) => sum + value * alpha[parameter], 0));
  const strain = compatible.map((value, component) => value + enhanced[component]);
  const stress = matrices.D.map(row => row.reduce((sum, value, component) => sum + value * strain[component], 0));
  const [sx, sy, txy] = stress;
  const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
  const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
  if ([...strain, ...stress, sz, vonMises].some(value => !Number.isFinite(value))) {
    throw new Error("Q4 EAS5 point recovery produced non-finite strain or stress.");
  }
  return { xi: localXi, eta: localEta, determinantJ: point.determinantJ,
    strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] },
    stress: { sx, sy, txy, sz }, vonMises };
}
