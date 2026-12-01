import type { Node2D, PlaneStressMaterial2D } from "../domain/model";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "./plane-stress-cst";
import { evaluateElementGeometryMapping2D, transformFieldShapeDerivatives2D } from "./element-mapping";

/**
 * Eight-node serendipity quadrilateral reference kernel.
 * Geometry and displacement use the same Q8 interpolation (isoparametric).
 * Node order: four counter-clockwise corners, then midsides 1-2, 2-3, 3-4, 4-1.
 */
export type Q8IntegrationPoint = {
  xi: number;
  eta: number;
  determinantJ: number;
  B: number[][];
};

export type Q8ElementMatrices = {
  area: number;
  D: number[][];
  stiffness: number[][];
  integrationPoints: Q8IntegrationPoint[];
};

export type Q8PointState = {
  determinantJ: number;
  strain: { ex: number; ey: number; gammaXY: number };
  stress: { sx: number; sy: number; txy: number; sz: number };
  vonMises: number;
};

const G3 = Math.sqrt(3 / 5);
const GAUSS_3 = [-G3, 0, G3] as const;
const WEIGHTS_3 = [5 / 9, 8 / 9, 5 / 9] as const;
const G5_OUTER = Math.sqrt(5 + 2 * Math.sqrt(10 / 7)) / 3;
const G5_INNER = Math.sqrt(5 - 2 * Math.sqrt(10 / 7)) / 3;
const GAUSS_5 = [-G5_OUTER, -G5_INNER, 0, G5_INNER, G5_OUTER] as const;
const W5_OUTER = (322 - 13 * Math.sqrt(70)) / 900;
const W5_INNER = (322 + 13 * Math.sqrt(70)) / 900;
const WEIGHTS_5 = [W5_OUTER, W5_INNER, 128 / 225, W5_INNER, W5_OUTER] as const;

export function q8ShapeFunctions(xi: number, eta: number): number[] {
  if (!Number.isFinite(xi) || !Number.isFinite(eta)) {
    throw new Error("Q8 natural coordinates must be finite.");
  }
  return [
    -0.25 * (1 - xi) * (1 - eta) * (1 + xi + eta),
    -0.25 * (1 + xi) * (1 - eta) * (1 - xi + eta),
    -0.25 * (1 + xi) * (1 + eta) * (1 - xi - eta),
    -0.25 * (1 - xi) * (1 + eta) * (1 + xi - eta),
    0.5 * (1 - xi * xi) * (1 - eta),
    0.5 * (1 + xi) * (1 - eta * eta),
    0.5 * (1 - xi * xi) * (1 + eta),
    0.5 * (1 - xi) * (1 - eta * eta)
  ];
}

export function q8ShapeFunctionDerivatives(xi: number, eta: number): { dXi: number[]; dEta: number[] } {
  if (!Number.isFinite(xi) || !Number.isFinite(eta)) {
    throw new Error("Q8 natural coordinates must be finite.");
  }
  return {
    dXi: [
      0.25 * (1 - eta) * (2 * xi + eta),
      0.25 * (1 - eta) * (2 * xi - eta),
      0.25 * (1 + eta) * (2 * xi + eta),
      0.25 * (1 + eta) * (2 * xi - eta),
      -xi * (1 - eta),
      0.5 * (1 - eta * eta),
      -xi * (1 + eta),
      -0.5 * (1 - eta * eta)
    ],
    dEta: [
      0.25 * (1 - xi) * (xi + 2 * eta),
      0.25 * (1 + xi) * (-xi + 2 * eta),
      0.25 * (1 + xi) * (xi + 2 * eta),
      0.25 * (1 - xi) * (-xi + 2 * eta),
      -0.5 * (1 - xi * xi),
      -(1 + xi) * eta,
      0.5 * (1 - xi * xi),
      -(1 - xi) * eta
    ]
  };
}

function elementB(nodes: readonly Node2D[], xi: number, eta: number) {
  const derivatives = q8ShapeFunctionDerivatives(xi, eta);
  const mapping = evaluateElementGeometryMapping2D(nodes, {
    values: q8ShapeFunctions(xi, eta),
    dXi: derivatives.dXi,
    dEta: derivatives.dEta
  });
  const fieldDerivatives = transformFieldShapeDerivatives2D(
    derivatives.dXi,
    derivatives.dEta,
    mapping.jacobian
  );
  const B = Array.from({ length: 3 }, () => Array(16).fill(0) as number[]);
  for (let i = 0; i < 8; i++) {
    B[0][2 * i] = fieldDerivatives.dX[i];
    B[1][2 * i + 1] = fieldDerivatives.dY[i];
    B[2][2 * i] = fieldDerivatives.dY[i];
    B[2][2 * i + 1] = fieldDerivatives.dX[i];
  }
  return { determinantJ: mapping.jacobian.determinant, B };
}
function validateElement(nodes: readonly Node2D[], material: PlaneStressMaterial2D, formulation: CSTFormulation): void {
  if (nodes.length !== 8 || new Set(nodes.map(node => node.id)).size !== 8
    || nodes.some(node => !Number.isFinite(node.x) || !Number.isFinite(node.y))) {
    throw new Error("Q8 element requires eight distinct nodes with finite coordinates.");
  }
  if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
    || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
    throw new Error("Q8 material requires E > 0, thickness > 0 and -1 < nu < 0.5.");
  }
  if (formulation !== "plane-stress" && formulation !== "plane-strain") {
    throw new Error("Unsupported Q8 formulation.");
  }
}

/** Assemble a Q8 isoparametric element using tensor-product 3x3 or 5x5 Gauss integration. */
export function computeQ8ElementMatrices(
  nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  formulation: CSTFormulation = "plane-stress",
  integrationOrder: 3 | 5 = 3,
  options: { allowUncertainJacobian?: boolean } = {}
): Q8ElementMatrices {
  validateElement(nodes, material, formulation);
  if (integrationOrder !== 3 && integrationOrder !== 5) {
    throw new Error("Q8 integration order must be 3 or 5.");
  }
  const gauss = integrationOrder === 3 ? GAUSS_3 : GAUSS_5;
  const weights = integrationOrder === 3 ? WEIGHTS_3 : WEIGHTS_5;
  // Check a 5x5 parent-space grid to catch folded mappings between integration points.
  // A zero determinant on the reference boundary may be admitted only when the
  // caller has explicitly accepted an uncertain (not certified-positive) map.
  // Actual Gauss points still pass through elementB and must have det(J) > 0.
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
    const xi = -1 + i / 2, eta = -1 + j / 2;
    const derivatives = q8ShapeFunctionDerivatives(xi, eta);
    let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
    for (let node = 0; node < 8; node++) {
      const dx = nodes[node].x - nodes[0].x;
      const dy = nodes[node].y - nodes[0].y;
      j00 += derivatives.dXi[node] * dx;
      j01 += derivatives.dEta[node] * dx;
      j10 += derivatives.dXi[node] * dy;
      j11 += derivatives.dEta[node] * dy;
    }
    const determinant = j00 * j11 - j01 * j10;
    if (!Number.isFinite(determinant) || determinant < 0
      || (determinant === 0 && !options.allowUncertainJacobian)) {
      throw new Error("Q8 mapping has a non-positive Jacobian on the quality-check grid; an uncertain boundary Jacobian requires an explicit override.");
    }
  }
  const D = getCSTConstitutiveMatrix(material, formulation);
  const stiffness = Array.from({ length: 16 }, () => Array(16).fill(0) as number[]);
  const integrationPoints: Q8IntegrationPoint[] = [];
  let area = 0;
  for (let i = 0; i < gauss.length; i++) for (let j = 0; j < gauss.length; j++) {
    const xi = gauss[i], eta = gauss[j];
    const point = elementB(nodes, xi, eta);
    const weightedJacobian = point.determinantJ * weights[i] * weights[j];
    area += weightedJacobian;
    integrationPoints.push({ xi, eta, ...point });
    for (let row = 0; row < 16; row++) for (let col = 0; col < 16; col++) {
      let value = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        value += point.B[a][row] * D[a][b] * point.B[b][col];
      }
      stiffness[row][col] += value * weightedJacobian * material.thickness;
      if (!Number.isFinite(stiffness[row][col])) {
        throw new Error("Q8 element stiffness contains non-finite values.");
      }
    }
  }
  if (!(area > 0) || !Number.isFinite(area)) throw new Error("Q8 element area is zero or non-finite.");
  return { area, D, stiffness, integrationPoints };
}

/** Evaluate Q8 strain and stress at a parent-space point from its 16 nodal displacement values. */
export function evaluateQ8ElementStateAtNaturalPoint(
  nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  displacement: [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number],
  xi: number,
  eta: number,
  formulation: CSTFormulation = "plane-stress"
): Q8PointState {
  validateElement(nodes, material, formulation);
  if (![xi, eta].every(Number.isFinite) || xi < -1 - 1e-9 || xi > 1 + 1e-9 || eta < -1 - 1e-9 || eta > 1 + 1e-9) {
    throw new Error("Q8 natural coordinates must lie within [-1, 1].");
  }
  if (displacement.length !== 16 || displacement.some(value => !Number.isFinite(value))) {
    throw new Error("Q8 displacement vector must contain exactly 16 finite values.");
  }
  const point = elementB(nodes, Math.max(-1, Math.min(1, xi)), Math.max(-1, Math.min(1, eta)));
  const strain = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 16; j++) strain[i] += point.B[i][j] * displacement[j];
  const D = getCSTConstitutiveMatrix(material, formulation);
  const stress = D.map(row => row.reduce((sum, value, index) => sum + value * strain[index], 0));
  const [sx, sy, txy] = stress;
  const sz = formulation === "plane-strain" ? material.nu * (sx + sy) : 0;
  const vonMises = Math.sqrt(0.5 * ((sx - sy) ** 2 + (sy - sz) ** 2 + (sz - sx) ** 2) + 3 * txy * txy);
  if ([...strain, ...stress, sz, vonMises].some(value => !Number.isFinite(value))) {
    throw new Error("Q8 recovered strain or stress contains non-finite values.");
  }
  return {
    determinantJ: point.determinantJ,
    strain: { ex: strain[0], ey: strain[1], gammaXY: strain[2] },
    stress: { sx, sy, txy, sz },
    vonMises
  };
}


export type Q8PhysicalPointState = Q8PointState & {
  naturalCoordinates: { xi: number; eta: number };
  physicalPoint: { x: number; y: number };
  mappingResidual: number;
};

/**
 * Recover Q8 strain/stress at an exact physical coordinate.
 * The inverse isoparametric map is solved with damped Newton iterations;
 * no nearest-Gauss-point or nodal stress extrapolation is used.
 */
export function evaluateQ8ElementStateAtPhysicalPoint(
  nodes: [Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D, Node2D],
  material: PlaneStressMaterial2D,
  displacement: [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number],
  x: number,
  y: number,
  formulation: CSTFormulation = "plane-stress"
): Q8PhysicalPointState {
  if (![x, y].every(Number.isFinite)) throw new Error("Q8 physical coordinates must be finite.");
  validateElement(nodes, material, formulation);
  // Translate geometry and target by one element node before inversion. This avoids
  // loss of precision when a small element is located far from the global origin.
  const origin = nodes[0];
  const localNodes = nodes.map(node => ({ ...node, x: node.x - origin.x, y: node.y - origin.y })) as typeof nodes;
  const targetX = x - origin.x, targetY = y - origin.y;
  const geometryScale = Math.max(...localNodes.map(a => Math.max(...localNodes.map(b => Math.hypot(a.x - b.x, a.y - b.y)))));
  if (!(geometryScale > 0) || !Number.isFinite(geometryScale)) throw new Error("Q8 element has degenerate physical dimensions.");
  const coordinateScale = Math.max(Math.abs(x), Math.abs(y), ...nodes.map(node => Math.max(Math.abs(node.x), Math.abs(node.y))));
  const residualTolerance = Math.max(geometryScale * 1e-10, coordinateScale * 4 * Number.EPSILON);
  const map = (xi: number, eta: number) => {
    const derivatives = q8ShapeFunctionDerivatives(xi, eta);
    return evaluateElementGeometryMapping2D(localNodes, {
      values: q8ShapeFunctions(xi, eta),
      dXi: derivatives.dXi,
      dEta: derivatives.dEta
    });
  };

  let xi = 0, eta = 0;
  let converged = false;
  let residual = Number.POSITIVE_INFINITY;
  for (let iteration = 0; iteration < 40; iteration++) {
    const mapped = map(xi, eta);
    const rx = mapped.physicalPoint.x - targetX;
    const ry = mapped.physicalPoint.y - targetY;
    residual = Math.hypot(rx, ry);
    if (residual <= residualTolerance) {
      converged = true;
      break;
    }
    const { j00, j01, j10, j11, determinant } = mapped.jacobian;
    const deltaXi = (j11 * rx - j01 * ry) / determinant;
    const deltaEta = (-j10 * rx + j00 * ry) / determinant;
    let accepted = false;
    let damping = 1;
    for (let search = 0; search < 14; search++) {
      const trialXi = xi - damping * deltaXi;
      const trialEta = eta - damping * deltaEta;
      try {
        const trial = map(trialXi, trialEta);
        const trialResidual = Math.hypot(trial.physicalPoint.x - targetX, trial.physicalPoint.y - targetY);
        if (trialResidual < residual) {
          xi = trialXi;
          eta = trialEta;
          accepted = true;
          break;
        }
      } catch {
        // A trial outside the valid mapping domain is rejected; damp the step.
      }
      damping *= 0.5;
    }
    if (!accepted) break;
  }

  const finalMap = map(xi, eta);
  residual = Math.hypot(finalMap.physicalPoint.x - targetX, finalMap.physicalPoint.y - targetY);
  if (!converged && residual <= residualTolerance) converged = true;
  if (!converged) throw new Error("Q8 inverse isoparametric mapping did not converge at the requested physical point.");
  const naturalTolerance = 1e-8;
  if (xi < -1 - naturalTolerance || xi > 1 + naturalTolerance
    || eta < -1 - naturalTolerance || eta > 1 + naturalTolerance) {
    throw new Error("Requested physical point lies outside the Q8 element.");
  }
  const state = evaluateQ8ElementStateAtNaturalPoint(
    localNodes, material, displacement, Math.max(-1, Math.min(1, xi)), Math.max(-1, Math.min(1, eta)), formulation
  );
  return {
    ...state,
    naturalCoordinates: { xi: Math.max(-1, Math.min(1, xi)), eta: Math.max(-1, Math.min(1, eta)) },
    physicalPoint: { x, y },
    mappingResidual: residual
  };
}
