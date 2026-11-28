import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "./plane-stress-cst";

export type Q4IntegrationPoint = {
  xi: number;
  eta: number;
  determinantJ: number;
  B: number[][];
};

export type Q4ElementMatrices = {
  area: number;
  D: number[][];
  stiffness: number[][];
  integrationPoints: Q4IntegrationPoint[];
};

export type Q4IntegrationPointState = {
  xi: number;
  eta: number;
  determinantJ: number;
  strain: { ex: number; ey: number; gammaXY: number };
  stress: { sx: number; sy: number; txy: number; sz: number };
  vonMises: number;
};

export type Q4ElementState = {
  area: number;
  integrationPoints: Q4IntegrationPointState[];
};

const GAUSS = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)] as const;

export function q4ShapeFunctions(xi: number, eta: number): number[] {
  if (!Number.isFinite(xi) || !Number.isFinite(eta)) throw new Error("Q4 natural coordinates must be finite.");
  return [
    (1 - xi) * (1 - eta) / 4,
    (1 + xi) * (1 - eta) / 4,
    (1 + xi) * (1 + eta) / 4,
    (1 - xi) * (1 + eta) / 4
  ];
}

export function q4ShapeFunctionDerivatives(xi: number, eta: number): { dXi: number[]; dEta: number[] } {
  if (!Number.isFinite(xi) || !Number.isFinite(eta)) throw new Error("Q4 natural coordinates must be finite.");
  return {
    dXi: [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4],
    dEta: [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4]
  };
}

function strainDisplacementMatrix(nodes: [Node2D, Node2D, Node2D, Node2D], xi: number, eta: number) {
  const derivatives = q4ShapeFunctionDerivatives(xi, eta);
  let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
  for (let i = 0; i < 4; i++) {
    j00 += derivatives.dXi[i] * nodes[i].x;
    j01 += derivatives.dEta[i] * nodes[i].x;
    j10 += derivatives.dXi[i] * nodes[i].y;
    j11 += derivatives.dEta[i] * nodes[i].y;
  }
  const determinantJ = j00 * j11 - j01 * j10;
  if (!Number.isFinite(determinantJ) || determinantJ <= 0) {
    throw new Error("Q4 element has a non-positive or invalid Jacobian determinant; use counter-clockwise, non-degenerate node ordering.");
  }
  const inv00 = j11 / determinantJ, inv01 = -j10 / determinantJ;
  const inv10 = -j01 / determinantJ, inv11 = j00 / determinantJ;
  const dX = derivatives.dXi.map((value, i) => inv00 * value + inv01 * derivatives.dEta[i]);
  const dY = derivatives.dXi.map((value, i) => inv10 * value + inv11 * derivatives.dEta[i]);
  const B = Array.from({ length: 3 }, () => Array(8).fill(0) as number[]);
  for (let i = 0; i < 4; i++) {
    B[0][2 * i] = dX[i];
    B[1][2 * i + 1] = dY[i];
    B[2][2 * i] = dY[i];
    B[2][2 * i + 1] = dX[i];
  }
  return { determinantJ, B };
}

export type Q4PointState = {
  determinantJ: number;
  strain: { ex: number; ey: number; gammaXY: number };
  stress: { sx: number; sy: number; txy: number; sz: number };
  vonMises: number;
};

/** Recover the Q4 continuum state directly from nodal displacement at any parent point. */
export function evaluateQ4ElementStateAtNaturalPoint(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  displacement: [number, number, number, number, number, number, number, number],
  xi: number,
  eta: number,
  formulation: CSTFormulation = "plane-stress"
): Q4PointState {
  if (!Number.isFinite(xi) || !Number.isFinite(eta)
    || xi < -1 - 1e-9 || xi > 1 + 1e-9 || eta < -1 - 1e-9 || eta > 1 + 1e-9) {
    throw new Error("Q4 natural coordinates must be finite and lie within [-1, 1].");
  }
  if (displacement.some(value => !Number.isFinite(value))) throw new Error("Q4 element displacement vector must be finite.");
  if (new Set(nodes.map(node => node.id)).size !== 4
    || nodes.some(node => !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q4 element requires four distinct nodes with finite coordinates.");
  }
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("Q4 material requires E > 0, thickness > 0 and -1 < nu < 0.5.");
  }
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 formulation.");
  const { determinantJ, B } = strainDisplacementMatrix(nodes, Math.max(-1, Math.min(1, xi)), Math.max(-1, Math.min(1, eta)));
  const D = getCSTConstitutiveMatrix(material, formulation);
  const strain = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 8; j++) strain[i] += B[i][j] * displacement[j];
  const stress = D.map(row => row.reduce((sum, value, index) => sum + value * strain[index], 0));
  const [sx, sy, txy] = stress;
  const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
  const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
  if ([...strain, ...stress, sz, vonMises].some(value => !Number.isFinite(value))) {
    throw new Error("Q4 recovered strain or stress contains non-finite values.");
  }
  return { determinantJ, strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] }, stress: { sx, sy, txy, sz }, vonMises };
}

export function computeQ4ElementMatrices(
  nodes: [Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): Q4ElementMatrices {
  if (new Set(nodes.map(node => node.id)).size !== 4) throw new Error("Q4 element must use four distinct nodes.");
  if (nodes.some(node => !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q4 element coordinates must be finite.");
  }
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("Q4 material requires E > 0, thickness > 0 and -1 < nu < 0.5.");
  }
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 formulation.");
  const D = getCSTConstitutiveMatrix(material, formulation);
  if (D.some(row => row.some(value => !Number.isFinite(value)))) throw new Error("Q4 constitutive matrix contains non-finite values.");
  // For a bilinear Q4 map, det(J) is affine over the parent square; checking
  // all four corners prevents a folded/inverted mapping between Gauss points.
  for (const xi of [-1, 1]) for (const eta of [-1, 1]) {
    strainDisplacementMatrix(nodes, xi, eta);
  }
  const stiffness = Array.from({ length: 8 }, () => Array(8).fill(0) as number[]);
  const integrationPoints: Q4IntegrationPoint[] = [];
  let area = 0;
  for (const xi of GAUSS) {
    for (const eta of GAUSS) {
      const { determinantJ, B } = strainDisplacementMatrix(nodes, xi, eta);
      if (B.some(row => row.some(value => !Number.isFinite(value)))) throw new Error("Q4 strain-displacement matrix contains non-finite values.");
      area += determinantJ;
      integrationPoints.push({ xi, eta, determinantJ, B });
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
          let value = 0;
          for (let a = 0; a < 3; a++) {
            for (let b = 0; b < 3; b++) value += B[a][i] * D[a][b] * B[b][j];
          }
          stiffness[i][j] += value * determinantJ * material.thickness;
          if (!Number.isFinite(stiffness[i][j])) throw new Error("Q4 element stiffness contains non-finite values; check units and material magnitudes.");
        }
      }
    }
  }
  if (!(area > 0) || !Number.isFinite(area)) throw new Error("Q4 element area is zero or non-finite.");
  return { area, D, stiffness, integrationPoints };
}

export function recoverQ4ElementState(
  matrices: Q4ElementMatrices,
  displacement: [number, number, number, number, number, number, number, number],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress"
): Q4ElementState {
  if (displacement.some(value => !Number.isFinite(value))) throw new Error("Q4 element displacement vector must be finite.");
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 formulation.");
  const integrationPoints = matrices.integrationPoints.map(point => {
    const strain = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 8; j++) strain[i] += point.B[i][j] * displacement[j];
    }
    const stress = matrices.D.map(row => row.reduce((sum, value, index) => sum + value * strain[index], 0));
    const [sx, sy, txy] = stress;
    if (strain.some(value => !Number.isFinite(value)) || stress.some(value => !Number.isFinite(value))) throw new Error("Q4 recovered strain or stress contains non-finite values.");
    const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
    const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
    if (!Number.isFinite(sz) || !Number.isFinite(vonMises)) throw new Error("Q4 recovered equivalent stress is non-finite.");
    return {
      xi: point.xi, eta: point.eta, determinantJ: point.determinantJ,
      strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] },
      stress: { sx, sy, txy, sz }, vonMises
    };
  });
  return { area: matrices.area, integrationPoints };
}
