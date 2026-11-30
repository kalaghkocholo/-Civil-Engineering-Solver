import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "./plane-stress-cst";
import { computeQ4ElementMatrices, q4ShapeFunctionDerivatives, type Q4IntegrationPoint } from "./q4-element";

export type Q4PianSumiharaElementMatrices = {
  area: number;
  D: number[][];
  stiffness: number[][];
  integrationPoints: Q4IntegrationPoint[];
  assumedStress: {
    H: number[][];
    G: number[][];
    pXi: number[];
    pEta: number[];
    D: number[][];
  };
};

export type Q4PianSumiharaPointState = {
  xi: number;
  eta: number;
  determinantJ: number;
  strain: { ex: number; ey: number; gammaXY: number };
  stress: { sx: number; sy: number; txy: number; sz: number };
  vonMises: number;
};

function solveSpd(matrix: number[][], rhs: number[][]): number[][] {
  const n = matrix.length;
  if (n === 0 || matrix.some(row => row.length !== n) || rhs.length !== n
    || rhs.some(row => row.length !== rhs[0].length)) {
    throw new Error("Q4 Pian-Sumihara local SPD solve received inconsistent matrix dimensions.");
  }
  const columns = rhs[0].length;
  const scale = Math.max(Number.MIN_VALUE, ...matrix.flat().map(value => Math.abs(value)));
  const lower = Array.from({ length: n }, () => Array(n).fill(0) as number[]);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let value = matrix[i][j];
      for (let k = 0; k < j; k++) value -= lower[i][k] * lower[j][k];
      if (i === j) {
        if (!Number.isFinite(value) || value <= 1e-13 * scale) {
          throw new Error("Q4 Pian-Sumihara local matrix is singular or ill-conditioned; inspect element geometry and material.");
        }
        lower[i][j] = Math.sqrt(value);
      } else {
        lower[i][j] = value / lower[j][j];
      }
    }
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
  if (x.some(row => row.some(value => !Number.isFinite(value)))) {
    throw new Error("Q4 Pian-Sumihara local condensation produced non-finite values.");
  }
  return x;
}

function multiply(a: number[][], b: number[][]): number[][] {
  return a.map(row => Array.from({ length: b[0].length }, (_, j) =>
    row.reduce((sum, value, k) => sum + value * b[k][j], 0)));
}

function transpose(a: number[][]): number[][] {
  return a[0].map((_, j) => a.map(row => row[j]));
}

function stressBasisAtPoint(xi: number, eta: number, pXi: number[], pEta: number[]): number[][] {
  return [
    [1, 0, 0, eta * pXi[0], xi * pEta[0]],
    [0, 1, 0, eta * pXi[1], xi * pEta[1]],
    [0, 0, 1, eta * pXi[2], xi * pEta[2]]
  ];
}

/**
 * Pian-Sumihara five-parameter hybrid-stress Q4.
 * The local stress parameters are statically condensed to an 8x8 nodal stiffness.
 * This is a separate formulation; the standard displacement Q4 is unchanged.
 */
export function computeQ4PianSumiharaElementMatrices(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): Q4PianSumiharaElementMatrices {
  // Reuse the validated isoparametric Q4 mapping and raw compatible B matrices.
  // Plane-strain B-bar is intentionally not used for the PS hybrid-stress formulation.
  const base = computeQ4ElementMatrices(nodes, material, "plane-stress");
  const D = getCSTConstitutiveMatrix(material, formulation);

  const dXi = [-0.25, 0.25, 0.25, -0.25];
  const dEta = [-0.25, -0.25, 0.25, 0.25];
  const xXi = dXi.reduce((sum, value, i) => sum + value * nodes[i].x, 0);
  const yXi = dXi.reduce((sum, value, i) => sum + value * nodes[i].y, 0);
  const xEta = dEta.reduce((sum, value, i) => sum + value * nodes[i].x, 0);
  const yEta = dEta.reduce((sum, value, i) => sum + value * nodes[i].y, 0);
  const pXi = [xXi * xXi, yXi * yXi, xXi * yXi];
  const pEta = [xEta * xEta, yEta * yEta, xEta * yEta];

  const H = Array.from({ length: 5 }, () => Array(5).fill(0) as number[]);
  const G = Array.from({ length: 5 }, () => Array(8).fill(0) as number[]);
  for (const point of base.integrationPoints) {
    const P = stressBasisAtPoint(point.xi, point.eta, pXi, pEta);
    const weight = point.determinantJ * material.thickness;
    const Ptranspose = transpose(P);
    const solvedDP = solveSpd(D, P);
    const localH = multiply(Ptranspose, solvedDP);
    const localG = multiply(Ptranspose, point.B);
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) H[i][j] += localH[i][j] * weight;
      for (let j = 0; j < 8; j++) G[i][j] += localG[i][j] * weight;
    }
  }
  const solvedHG = solveSpd(H, G);
  const stiffness = multiply(transpose(G), solvedHG);
  for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) {
    const average = 0.5 * (stiffness[i][j] + stiffness[j][i]);
    stiffness[i][j] = average;
    stiffness[j][i] = average;
  }
  if (stiffness.some(row => row.some(value => !Number.isFinite(value)))) {
    throw new Error("Q4 Pian-Sumihara condensed stiffness contains non-finite values.");
  }
  return {
    area: base.area, D, stiffness, integrationPoints: base.integrationPoints,
    assumedStress: { H, G, pXi, pEta, D }
  };
}

export function recoverQ4PianSumiharaElementState(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  matrices: Q4PianSumiharaElementMatrices,
  displacement: [number, number, number, number, number, number, number, number],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): Q4PianSumiharaPointState[] {
  if (displacement.some(value => !Number.isFinite(value))) {
    throw new Error("Q4 Pian-Sumihara displacement vector must contain only finite values.");
  }
  const localForce = matrices.assumedStress.G.map(row =>
    row.reduce((sum, value, index) => sum + value * displacement[index], 0));
  const alpha = solveSpd(matrices.assumedStress.H, localForce.map(value => [value])).map(row => row[0]);
  return matrices.integrationPoints.map(point => {
    const P = stressBasisAtPoint(point.xi, point.eta, matrices.assumedStress.pXi, matrices.assumedStress.pEta);
    const stressVector = P.map(row => row.reduce((sum, value, index) => sum + value * alpha[index], 0));
    const strainVector = solveSpd(matrices.assumedStress.D, stressVector.map(value => [value])).map(row => row[0]);
    const [sx, sy, txy] = stressVector;
    const [ex, ey, gammaXY] = strainVector;
    const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
    const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
    if ([sx, sy, txy, ex, ey, gammaXY, sz, vonMises].some(value => !Number.isFinite(value))) {
      throw new Error("Q4 Pian-Sumihara stress recovery produced non-finite values.");
    }
    return { xi: point.xi, eta: point.eta, determinantJ: point.determinantJ,
      strain: { ex, ey, gammaXY }, stress: { sx, sy, txy, sz }, vonMises };
  });
}

/** Recover the Pian–Sumihara hybrid stress field at one arbitrary parent-space point. */
export function evaluateQ4PianSumiharaStateAtNaturalPoint(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  matrices: Q4PianSumiharaElementMatrices,
  displacement: [number, number, number, number, number, number, number, number],
  material: PlaneStressMaterial2D,
  xi: number,
  eta: number,
  formulation: CSTFormulation = "plane-stress"
): Q4PianSumiharaPointState {
  if (![xi, eta].every(Number.isFinite) || xi < -1 - 1e-9 || xi > 1 + 1e-9 || eta < -1 - 1e-9 || eta > 1 + 1e-9) {
    throw new Error("Pian–Sumihara natural coordinates must lie within [-1, 1].");
  }
  if (displacement.some(value => !Number.isFinite(value))) throw new Error("Pian–Sumihara displacement vector must be finite.");
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Pian–Sumihara formulation.");
  const localForce = matrices.assumedStress.G.map(row =>
    row.reduce((sum, value, index) => sum + value * displacement[index], 0));
  const alpha = solveSpd(matrices.assumedStress.H, localForce.map(value => [value])).map(row => row[0]);
  const P = stressBasisAtPoint(Math.max(-1, Math.min(1, xi)), Math.max(-1, Math.min(1, eta)),
    matrices.assumedStress.pXi, matrices.assumedStress.pEta);
  const stressVector = P.map(row => row.reduce((sum, value, index) => sum + value * alpha[index], 0));
  const strainVector = solveSpd(matrices.assumedStress.D, stressVector.map(value => [value])).map(row => row[0]);
  const [sx, sy, txy] = stressVector;
  const [ex, ey, gammaXY] = strainVector;
  const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
  const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
  if ([sx, sy, txy, ex, ey, gammaXY, sz, vonMises].some(value => !Number.isFinite(value))) {
    throw new Error("Pian–Sumihara point recovery produced non-finite values.");
  }
  const derivatives = q4ShapeFunctionDerivatives(Math.max(-1, Math.min(1, xi)), Math.max(-1, Math.min(1, eta)));
  let xXi = 0, xEta = 0, yXi = 0, yEta = 0;
  for (let i = 0; i < 4; i++) {
    xXi += derivatives.dXi[i] * nodes[i].x; xEta += derivatives.dEta[i] * nodes[i].x;
    yXi += derivatives.dXi[i] * nodes[i].y; yEta += derivatives.dEta[i] * nodes[i].y;
  }
  const determinantJ = xXi * yEta - xEta * yXi;
  if (!(determinantJ > 0) || !Number.isFinite(determinantJ)) throw new Error("Pian–Sumihara point mapping has a non-positive Jacobian.");
  return { xi, eta, determinantJ,
    strain: { ex, ey, gammaXY }, stress: { sx, sy, txy, sz }, vonMises };
}
