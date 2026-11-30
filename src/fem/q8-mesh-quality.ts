import type { Node2D, Q8Model2D } from "../domain/model";
import { evaluateElementGeometryMapping2D } from "./element-mapping";
import { q8ShapeFunctionDerivatives, q8ShapeFunctions } from "./q8-element";

export type Q8JacobianStatus = "valid" | "invalid" | "uncertain";
export type Q8ElementQuality = {
  elementId: string;
  jacobianStatus: Q8JacobianStatus;
  minimumDeterminant: number;
  minimumDeterminantAt: { xi: number; eta: number };
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poor: boolean;
  certificationDepth: number;
};
export type Q8MeshQualityReport = {
  elementCount: number;
  jacobianStatus: Q8JacobianStatus;
  minimumDeterminant: number;
  minimumDeterminantAt: { elementId: string; xi: number; eta: number };
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poorElementCount: number;
  invalidElementCount: number;
  uncertainElementCount: number;
  determinantDistribution: { minimum: number; p05: number; median: number; mean: number; maximum: number };
  samplingGrid: 5;
  certification: { method: "bernstein-subdivision"; maxDepth: number; tolerance: number };
  diagnosticThresholds: { minimumScaledJacobian: number; maximumJacobianCondition: number };
  elements: Q8ElementQuality[];
};

type Poly = number[][];
const DEGREE = 3;
const SAMPLE_COORDINATES = [-1, -0.5, 0, 0.5, 1] as const;
const DEFAULT_MIN_SCALED_JACOBIAN = 0.2;
const DEFAULT_MAX_JACOBIAN_CONDITION = 10;
const DEFAULT_MAX_CERTIFICATION_DEPTH = 8;
const BINOMIAL = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];

function zero(): Poly { return Array.from({ length: DEGREE + 1 }, () => Array(DEGREE + 1).fill(0)); }
function constant(value: number): Poly { const p = zero(); p[0][0] = value; return p; }
function add(a: Poly, b: Poly, factor = 1): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) out[i][j] = a[i][j] + factor * b[i][j];
  return out;
}
function scale(p: Poly, factor: number): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) out[i][j] = p[i][j] * factor;
  return out;
}
function multiply(a: Poly, b: Poly): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    if (a[i][j] === 0) continue;
    for (let k = 0; k + i <= DEGREE; k++) for (let l = 0; l + j <= DEGREE; l++) {
      out[i + k][j + l] += a[i][j] * b[k][l];
    }
  }
  return out;
}
function derivative(p: Poly, axis: "xi" | "eta"): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    if (axis === "xi" && i > 0) out[i - 1][j] = i * p[i][j];
    if (axis === "eta" && j > 0) out[i][j - 1] = j * p[i][j];
  }
  return out;
}
function q8ShapePolynomials(): Poly[] {
  const x = zero(), y = zero();
  x[1][0] = 1; y[0][1] = 1;
  const one = constant(1);
  const xm = add(one, x, -1), xp = add(one, x);
  const ym = add(one, y, -1), yp = add(one, y);
  const x2m = add(one, scale(multiply(x, x), -1));
  const y2m = add(one, scale(multiply(y, y), -1));
  return [
    scale(multiply(multiply(xm, ym), add(add(one, x), y)), -0.25),
    scale(multiply(multiply(xp, ym), add(add(one, x, -1), y)), -0.25),
    scale(multiply(multiply(xp, yp), add(add(one, x, -1), y, -1)), -0.25),
    scale(multiply(multiply(xm, yp), add(add(one, x), y, -1)), -0.25),
    scale(multiply(x2m, ym), 0.5),
    scale(multiply(xp, y2m), 0.5),
    scale(multiply(x2m, yp), 0.5),
    scale(multiply(xm, y2m), 0.5)
  ];
}
const SHAPE_POLYNOMIALS = q8ShapePolynomials();

function determinantPolynomial(nodes: readonly Node2D[]): Poly {
  const x = zero(), y = zero();
  const originX = nodes[0].x, originY = nodes[0].y;
  for (let n = 0; n < 8; n++) {
    for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
      x[i][j] += (nodes[n].x - originX) * SHAPE_POLYNOMIALS[n][i][j];
      y[i][j] += (nodes[n].y - originY) * SHAPE_POLYNOMIALS[n][i][j];
    }
  }
  const xXi = derivative(x, "xi"), xEta = derivative(x, "eta");
  const yXi = derivative(y, "xi"), yEta = derivative(y, "eta");
  return add(multiply(xXi, yEta), multiply(xEta, yXi), -1);
}

function binomial(n: number, k: number): number { return BINOMIAL[n][k] ?? 0; }
function transformedPowerCoefficients(p: Poly, xi0: number, xi1: number, eta0: number, eta1: number): Poly {
  const out = zero();
  const dx = xi1 - xi0, dy = eta1 - eta0;
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    const coefficient = p[i][j];
    if (coefficient === 0) continue;
    for (let k = 0; k <= i; k++) for (let l = 0; l <= j; l++) {
      out[k][l] += coefficient * binomial(i, k) * xi0 ** (i - k) * dx ** k
        * binomial(j, l) * eta0 ** (j - l) * dy ** l;
    }
  }
  return out;
}
function powerToBernstein(p: Poly): number[][] {
  const b = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    for (let k = 0; k <= i; k++) for (let l = 0; l <= j; l++) {
      b[i][j] += p[k][l] * binomial(i, k) / binomial(DEGREE, k)
        * binomial(j, l) / binomial(DEGREE, l);
    }
  }
  return b;
}
function splitBernsteinCurve(values: number[]): [number[], number[]] {
  const levels: number[][] = [values];
  while (levels[levels.length - 1].length > 1) {
    const previous = levels[levels.length - 1];
    levels.push(previous.slice(0, -1).map((value, index) => 0.5 * (value + previous[index + 1])));
  }
  const left = levels.map(level => level[0]);
  const right = levels.map(level => level[level.length - 1]).reverse();
  return [left, right];
}
function splitBernstein(b: number[][], axis: "xi" | "eta"): [number[][], number[][]] {
  const left = zero(), right = zero();
  if (axis === "xi") {
    for (let j = 0; j <= DEGREE; j++) {
      const [a, c] = splitBernsteinCurve(Array.from({ length: DEGREE + 1 }, (_, i) => b[i][j]));
      for (let i = 0; i <= DEGREE; i++) { left[i][j] = a[i]; right[i][j] = c[i]; }
    }
  } else {
    for (let i = 0; i <= DEGREE; i++) {
      const [a, c] = splitBernsteinCurve(b[i]);
      for (let j = 0; j <= DEGREE; j++) { left[i][j] = a[j]; right[i][j] = c[j]; }
    }
  }
  return [left, right];
}
function certifyPositive(
  polynomial: Poly, box: [number, number, number, number], tolerance: number, depth: number, maxDepth: number
): { status: Q8JacobianStatus; deepest: number } {
  const [xi0, xi1, eta0, eta1] = box;
  const coefficients = powerToBernstein(transformedPowerCoefficients(polynomial, xi0, xi1, eta0, eta1)).flat();
  if (coefficients.every(value => value > tolerance)) return { status: "valid", deepest: depth };
  if (coefficients.every(value => value <= tolerance)) return { status: "invalid", deepest: depth };
  if (depth >= maxDepth) return { status: "uncertain", deepest: depth };
  const b = powerToBernstein(transformedPowerCoefficients(polynomial, xi0, xi1, eta0, eta1));
  const [left, right] = splitBernstein(b, "xi");
  const midXi = 0.5 * (xi0 + xi1);
  const children = [
    certifyPositive(polynomial, [xi0, midXi, eta0, eta1], tolerance, depth + 1, maxDepth),
    certifyPositive(polynomial, [midXi, xi1, eta0, eta1], tolerance, depth + 1, maxDepth)
  ];
  const statuses = children.map(child => child.status);
  return {
    status: statuses.includes("invalid") ? "invalid" : statuses.every(status => status === "valid") ? "valid" : "uncertain",
    deepest: Math.max(depth, ...children.map(child => child.deepest))
  };
}

export type Q8MeshQualityOptions = {
  minimumScaledJacobian?: number;
  maximumJacobianCondition?: number;
  maxCertificationDepth?: number;
};
export function assessQ8MeshQuality(
  model: Pick<Q8Model2D, "nodes" | "elements">,
  options: Q8MeshQualityOptions = {}
): Q8MeshQualityReport {
  const minScaled = options.minimumScaledJacobian ?? DEFAULT_MIN_SCALED_JACOBIAN;
  const maxCondition = options.maximumJacobianCondition ?? DEFAULT_MAX_JACOBIAN_CONDITION;
  const maxDepth = options.maxCertificationDepth ?? DEFAULT_MAX_CERTIFICATION_DEPTH;
  if (!(minScaled >= 0 && minScaled <= 1) || !(maxCondition >= 1) || !Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 12) {
    throw new Error("Q8 quality thresholds or certification depth are invalid.");
  }
  if (!model.nodes.length || !model.elements.length) throw new Error("Q8 mesh quality assessment requires nodes and elements.");
  const nodeMap = new Map<string, Node2D>();
  for (const node of model.nodes) {
    if (!node.id.trim() || nodeMap.has(node.id)) throw new Error("Q8 mesh quality assessment requires unique non-empty node IDs.");
    if (![node.x, node.y].every(Number.isFinite)) throw new Error(`Q8 mesh node ${node.id} has non-finite coordinates.`);
    nodeMap.set(node.id, node);
  }
  const elementIds = new Set<string>();
  const elements = model.elements.map(element => {
    if (!element.id.trim() || elementIds.has(element.id)) throw new Error("Q8 mesh quality assessment requires unique non-empty element IDs.");
    elementIds.add(element.id);
    if (element.nodes.length !== 8 || new Set(element.nodes).size !== 8) throw new Error(`Q8 element ${element.id} must reference eight distinct nodes.`);
    const nodes = element.nodes.map(id => {
      const node = nodeMap.get(id);
      if (!node) throw new Error(`Q8 element ${element.id} references missing node ${id}.`);
      return node;
    });
    const polynomial = determinantPolynomial(nodes);
    const geometryScale = Math.max(...nodes.map(node => Math.hypot(node.x - nodes[0].x, node.y - nodes[0].y)));
    if (!(geometryScale > 0) || !Number.isFinite(geometryScale)) throw new Error(`Q8 element ${element.id} has degenerate geometry.`);
    const tolerance = geometryScale * geometryScale * 256 * Number.EPSILON;
    const certification = certifyPositive(polynomial, [-1, 1, -1, 1], tolerance, 0, maxDepth);
    let minimumDeterminant = Number.POSITIVE_INFINITY;
    let minimumAt = { xi: 0, eta: 0 };
    let minimumScaledJacobian = Number.POSITIVE_INFINITY;
    let maximumJacobianCondition = 0;
    for (const xi of SAMPLE_COORDINATES) for (const eta of SAMPLE_COORDINATES) {
      const derivatives = q8ShapeFunctionDerivatives(xi, eta);
      const mapping = evaluateElementGeometryMapping2D(nodes, { values: q8ShapeFunctions(xi, eta), dXi: derivatives.dXi, dEta: derivatives.dEta });
      const { j00, j01, j10, j11, determinant } = mapping.jacobian;
      if (determinant < minimumDeterminant) { minimumDeterminant = determinant; minimumAt = { xi, eta }; }
      const scale = Math.max(Math.abs(j00), Math.abs(j01), Math.abs(j10), Math.abs(j11));
      if (!(scale > 0) || !Number.isFinite(scale)) throw new Error(`Q8 element ${element.id} has a degenerate Jacobian.`);
      const a = j00 / scale, b = j01 / scale, c = j10 / scale, d = j11 / scale;
      const normalizedDeterminant = a * d - b * c;
      const scaledJacobian = normalizedDeterminant / (Math.hypot(a, c) * Math.hypot(b, d));
      const frobeniusSquared = a * a + b * b + c * c + d * d;
      const discriminant = Math.sqrt(Math.max(0, frobeniusSquared ** 2 - 4 * normalizedDeterminant ** 2));
      const sigmaMax = Math.sqrt(0.5 * (frobeniusSquared + discriminant));
      const sigmaMin = Math.abs(normalizedDeterminant) / sigmaMax;
      const condition = sigmaMax / sigmaMin;
      if (![determinant, scaledJacobian, condition].every(Number.isFinite)) throw new Error(`Q8 element ${element.id} has non-finite Jacobian quality.`);
      minimumScaledJacobian = Math.min(minimumScaledJacobian, scaledJacobian);
      maximumJacobianCondition = Math.max(maximumJacobianCondition, condition);
    }
    return {
      elementId: element.id, jacobianStatus: certification.status, minimumDeterminant, minimumDeterminantAt: minimumAt,
      minimumScaledJacobian, maximumJacobianCondition,
      poor: minimumScaledJacobian < minScaled || maximumJacobianCondition > maxCondition,
      certificationDepth: certification.deepest
    };
  });
  const determinants = elements.map(element => element.minimumDeterminant).sort((a, b) => a - b);
  const percentile = (p: number) => determinants[Math.min(determinants.length - 1, Math.floor(p * (determinants.length - 1)))];
  const minimumElement = elements.reduce((a, b) => a.minimumDeterminant <= b.minimumDeterminant ? a : b);
  const statuses = elements.map(element => element.jacobianStatus);
  const jacobianStatus: Q8JacobianStatus = statuses.includes("invalid") ? "invalid" : statuses.every(status => status === "valid") ? "valid" : "uncertain";
  return {
    elementCount: elements.length, jacobianStatus,
    minimumDeterminant: minimumElement.minimumDeterminant,
    minimumDeterminantAt: { elementId: minimumElement.elementId, ...minimumElement.minimumDeterminantAt },
    minimumScaledJacobian: Math.min(...elements.map(element => element.minimumScaledJacobian)),
    maximumJacobianCondition: Math.max(...elements.map(element => element.maximumJacobianCondition)),
    poorElementCount: elements.filter(element => element.poor).length,
    invalidElementCount: elements.filter(element => element.jacobianStatus === "invalid").length,
    uncertainElementCount: elements.filter(element => element.jacobianStatus === "uncertain").length,
    determinantDistribution: {
      minimum: determinants[0], p05: percentile(0.05), median: percentile(0.5),
      mean: determinants.reduce((sum, value) => sum + value, 0) / determinants.length,
      maximum: determinants[determinants.length - 1]
    },
    samplingGrid: 5, certification: { method: "bernstein-subdivision", maxDepth, tolerance: Math.max(...elements.map(element => {
      const ns = model.elements.find(candidate => candidate.id === element.elementId)!.nodes.map(id => nodeMap.get(id)!);
      const scale = Math.max(...ns.map(node => Math.hypot(node.x - ns[0].x, node.y - ns[0].y)));
      return scale * scale * 256 * Number.EPSILON;
    })) },
    diagnosticThresholds: { minimumScaledJacobian: minScaled, maximumJacobianCondition: maxCondition },
    elements
  };
}
