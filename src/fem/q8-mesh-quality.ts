import type { Node2D, Q8Model2D } from "../domain/model";
import { q8ShapeFunctionDerivatives } from "./q8-element";

/**
 * valid: interval Bernstein bounds prove det(J) > tolerance over every sub-box.
 * invalid: a sub-box is proven to have det(J) < -tolerance.
 * uncertain: zero/near-zero cannot be excluded within the configured work budget.
 */
export type Q8JacobianStatus = "valid" | "invalid" | "uncertain";
export type Q8ElementQuality = {
  elementId: string;
  jacobianStatus: Q8JacobianStatus;
  minimumSampledDeterminant: number;
  minimumSampledDeterminantAt: { xi: number; eta: number };
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poor: boolean;
  certificationDepth: number;
  certificationBoxes: number;
};
export type Q8MeshQualityReport = {
  elementCount: number;
  jacobianStatus: Q8JacobianStatus;
  minimumSampledDeterminant: number;
  minimumSampledDeterminantAt: { elementId: string; xi: number; eta: number };
  minimumScaledJacobian: number;
  maximumJacobianCondition: number;
  poorElementCount: number;
  invalidElementCount: number;
  uncertainElementCount: number;
  sampledDeterminantDistribution: { minimum: number; p05: number; median: number; mean: number; maximum: number };
  samplingGrid: 5;
  certification: {
    method: "bernstein-subdivision";
    arithmetic: "outward-rounded IEEE-754 interval arithmetic";
    maxDepth: number;
    maxBoxesPerElement: number;
    tolerance: number;
  };
  diagnosticThresholds: { minimumScaledJacobian: number; maximumJacobianCondition: number };
  elements: Q8ElementQuality[];
};

type Interval = [number, number];
type Poly = Interval[][];
const DEGREE = 3;
const SAMPLE_COORDINATES = [-1, -0.5, 0, 0.5, 1] as const;
const DEFAULT_MIN_SCALED_JACOBIAN = 0.2;
const DEFAULT_MAX_JACOBIAN_CONDITION = 10;
const DEFAULT_MAX_CERTIFICATION_DEPTH = 12;
const DEFAULT_MAX_CERTIFICATION_BOXES = 1024;
const BINOMIAL = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1]];

const roundingBuffer = new ArrayBuffer(8);
const roundingView = new DataView(roundingBuffer);
function nextUp(value: number): number {
  if (Number.isNaN(value) || value === Number.POSITIVE_INFINITY) return value;
  if (value === 0) return Number.MIN_VALUE;
  roundingView.setFloat64(0, value, false);
  let bits = roundingView.getBigUint64(0, false);
  bits = value > 0 ? bits + 1n : bits - 1n;
  roundingView.setBigUint64(0, bits, false);
  return roundingView.getFloat64(0, false);
}
function nextDown(value: number): number { return -nextUp(-value); }
function point(value: number): Interval { return [value, value]; }
function intervalAdd(a: Interval, b: Interval): Interval {
  if (a[0] === 0 && a[1] === 0) return b;
  if (b[0] === 0 && b[1] === 0) return a;
  const lower = a[0] + b[0], upper = a[1] + b[1];
  if (Number.isNaN(lower) || Number.isNaN(upper)) throw new Error("Q8 interval addition produced an indeterminate bound.");
  return [nextDown(lower), nextUp(upper)];
}
function intervalNegate(a: Interval): Interval { return [-a[1], -a[0]]; }
function intervalMultiply(a: Interval, b: Interval): Interval {
  if ((a[0] === 0 && a[1] === 0) || (b[0] === 0 && b[1] === 0)) return point(0);
  const products = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  if (products.some(Number.isNaN)) throw new Error("Q8 interval multiplication produced an indeterminate bound.");
  return [nextDown(Math.min(...products)), nextUp(Math.max(...products))];
}
function intervalPower(value: number, exponent: number): Interval {
  let result = point(1), base = point(value);
  for (let i = 0; i < exponent; i++) result = intervalMultiply(result, base);
  return result;
}
function intervalPowerOf(value: Interval, exponent: number): Interval {
  let result = point(1);
  for (let i = 0; i < exponent; i++) result = intervalMultiply(result, value);
  return result;
}
function intervalRatio(numerator: number, denominator: number): Interval {
  const value = numerator / denominator;
  return [nextDown(value), nextUp(value)];
}

function zero(): Poly {
  return Array.from({ length: DEGREE + 1 }, () =>
    Array.from({ length: DEGREE + 1 }, () => point(0)));
}
function add(a: Poly, b: Poly, factor = 1): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    out[i][j] = intervalAdd(a[i][j], intervalMultiply(point(factor), b[i][j]));
  }
  return out;
}
function scale(p: Poly, factor: number): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    out[i][j] = intervalMultiply(p[i][j], point(factor));
  }
  return out;
}
function multiply(a: Poly, b: Poly): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    if (a[i][j][0] === 0 && a[i][j][1] === 0) continue;
    for (let k = 0; k + i <= DEGREE; k++) for (let l = 0; l + j <= DEGREE; l++) {
      out[i + k][j + l] = intervalAdd(out[i + k][j + l], intervalMultiply(a[i][j], b[k][l]));
    }
  }
  return out;
}
function derivative(p: Poly, axis: "xi" | "eta"): Poly {
  const out = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    if (axis === "xi" && i > 0) out[i - 1][j] = intervalMultiply(point(i), p[i][j]);
    if (axis === "eta" && j > 0) out[i][j - 1] = intervalMultiply(point(j), p[i][j]);
  }
  return out;
}
function shapePolynomial(terms: [number, number, number][]): Poly {
  const polynomial = zero();
  for (const [xiPower, etaPower, coefficient] of terms) {
    polynomial[xiPower][etaPower] = point(coefficient);
  }
  return polynomial;
}
// Exact binary fractions for the standard Q8 serendipity interpolation.
const SHAPE_POLYNOMIALS: Poly[] = [
  shapePolynomial([[2, 1, -0.25], [2, 0, 0.25], [1, 2, -0.25], [1, 1, 0.25], [0, 2, 0.25], [0, 0, -0.25]]),
  shapePolynomial([[2, 1, -0.25], [2, 0, 0.25], [1, 2, 0.25], [1, 1, -0.25], [0, 2, 0.25], [0, 0, -0.25]]),
  shapePolynomial([[2, 1, 0.25], [2, 0, 0.25], [1, 2, 0.25], [1, 1, 0.25], [0, 2, 0.25], [0, 0, -0.25]]),
  shapePolynomial([[2, 1, 0.25], [2, 0, 0.25], [1, 2, -0.25], [1, 1, -0.25], [0, 2, 0.25], [0, 0, -0.25]]),
  shapePolynomial([[2, 1, 0.5], [2, 0, -0.5], [0, 1, -0.5], [0, 0, 0.5]]),
  shapePolynomial([[1, 2, -0.5], [1, 0, 0.5], [0, 2, -0.5], [0, 0, 0.5]]),
  shapePolynomial([[2, 1, -0.5], [2, 0, -0.5], [0, 1, 0.5], [0, 0, 0.5]]),
  shapePolynomial([[1, 2, 0.5], [1, 0, -0.5], [0, 2, -0.5], [0, 0, 0.5]])
];
function determinantPolynomial(nodes: readonly Node2D[]): Poly {
  const x = zero(), y = zero();
  const originX = nodes[0].x, originY = nodes[0].y;
  for (let n = 0; n < 8; n++) {
    const dx = intervalAdd(point(nodes[n].x), intervalNegate(point(originX)));
    const dy = intervalAdd(point(nodes[n].y), intervalNegate(point(originY)));
    for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
      x[i][j] = intervalAdd(x[i][j], intervalMultiply(dx, SHAPE_POLYNOMIALS[n][i][j]));
      y[i][j] = intervalAdd(y[i][j], intervalMultiply(dy, SHAPE_POLYNOMIALS[n][i][j]));
    }
  }
  const xXi = derivative(x, "xi"), xEta = derivative(x, "eta");
  const yXi = derivative(y, "xi"), yEta = derivative(y, "eta");
  return add(multiply(xXi, yEta), multiply(xEta, yXi), -1);
}

function binomial(n: number, k: number): number { return BINOMIAL[n][k] ?? 0; }
function transformedPowerCoefficients(p: Poly, xi0: number, xi1: number, eta0: number, eta1: number): Poly {
  const out = zero();
  const dx = intervalAdd(point(xi1), intervalNegate(point(xi0)));
  const dy = intervalAdd(point(eta1), intervalNegate(point(eta0)));
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    const coefficient = p[i][j];
    if (coefficient[0] === 0 && coefficient[1] === 0) continue;
    for (let k = 0; k <= i; k++) for (let l = 0; l <= j; l++) {
      let term = intervalMultiply(coefficient, point(binomial(i, k)));
      term = intervalMultiply(term, intervalPower(xi0, i - k));
      term = intervalMultiply(term, intervalPowerOf(dx, k));
      term = intervalMultiply(term, point(binomial(j, l)));
      term = intervalMultiply(term, intervalPower(eta0, j - l));
      term = intervalMultiply(term, intervalPowerOf(dy, l));
      out[k][l] = intervalAdd(out[k][l], term);
    }
  }
  return out;
}
/** Outward-rounded Bernstein coefficient intervals bound a polynomial over the unit square. */
function powerToBernstein(p: Poly): Poly {
  const b = zero();
  for (let i = 0; i <= DEGREE; i++) for (let j = 0; j <= DEGREE; j++) {
    for (let k = 0; k <= i; k++) for (let l = 0; l <= j; l++) {
      const xiRatio = intervalRatio(binomial(i, k), binomial(DEGREE, k));
      const etaRatio = intervalRatio(binomial(j, l), binomial(DEGREE, l));
      const term = intervalMultiply(intervalMultiply(p[k][l], xiRatio), etaRatio);
      b[i][j] = intervalAdd(b[i][j], term);
    }
  }
  return b;
}
function certifyPositive(
  polynomial: Poly, box: [number, number, number, number], tolerance: number, depth: number, maxDepth: number,
  budget: { visited: number; maximum: number }
): { status: Q8JacobianStatus; deepest: number } {
  if (budget.visited >= budget.maximum) return { status: "uncertain", deepest: depth };
  budget.visited++;
  const [xi0, xi1, eta0, eta1] = box;
  const coefficients = powerToBernstein(transformedPowerCoefficients(polynomial, xi0, xi1, eta0, eta1)).flat();
  if (coefficients.every(value => value[0] > tolerance)) return { status: "valid", deepest: depth };
  if (coefficients.every(value => value[1] < -tolerance)) return { status: "invalid", deepest: depth };
  if (depth >= maxDepth) return { status: "uncertain", deepest: depth };
  // Alternating axis bisection bounds the worst-case leaf count by 2^maxDepth.
  const splitXi = depth % 2 === 0;
  const mid = splitXi ? 0.5 * (xi0 + xi1) : 0.5 * (eta0 + eta1);
  const childBoxes: [number, number, number, number][] = splitXi
    ? [[xi0, mid, eta0, eta1], [mid, xi1, eta0, eta1]]
    : [[xi0, xi1, eta0, mid], [xi0, xi1, mid, eta1]];
  let allValid = true;
  let deepest = depth;
  for (const childBox of childBoxes) {
    const child = certifyPositive(polynomial, childBox, tolerance, depth + 1, maxDepth, budget);
    deepest = Math.max(deepest, child.deepest);
    if (child.status === "invalid") return { status: "invalid", deepest };
    if (child.status !== "valid") allValid = false;
  }
  return { status: allValid ? "valid" : "uncertain", deepest };
}

export type Q8MeshQualityOptions = {
  minimumScaledJacobian?: number;
  maximumJacobianCondition?: number;
  maxCertificationDepth?: number;
  maxCertificationBoxes?: number;
};
export function assessQ8MeshQuality(
  model: Pick<Q8Model2D, "nodes" | "elements">,
  options: Q8MeshQualityOptions = {}
): Q8MeshQualityReport {
  const minScaled = options.minimumScaledJacobian ?? DEFAULT_MIN_SCALED_JACOBIAN;
  const maxCondition = options.maximumJacobianCondition ?? DEFAULT_MAX_JACOBIAN_CONDITION;
  const maxDepth = options.maxCertificationDepth ?? DEFAULT_MAX_CERTIFICATION_DEPTH;
  const maxBoxes = options.maxCertificationBoxes ?? DEFAULT_MAX_CERTIFICATION_BOXES;
  if (!(minScaled >= 0 && minScaled <= 1) || !(maxCondition >= 1) || !Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 12
    || !Number.isInteger(maxBoxes) || maxBoxes < 1 || maxBoxes > 8191) {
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
  let maximumTolerance = 0;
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
    maximumTolerance = Math.max(maximumTolerance, tolerance);
    const budget = { visited: 0, maximum: maxBoxes };
    const certification = certifyPositive(polynomial, [-1, 1, -1, 1], tolerance, 0, maxDepth, budget);
    let minimumSampledDeterminant = Number.POSITIVE_INFINITY;
    let minimumAt = { xi: 0, eta: 0 };
    let minimumScaledJacobian = Number.POSITIVE_INFINITY;
    let maximumJacobianCondition = 0;
    for (const xi of SAMPLE_COORDINATES) for (const eta of SAMPLE_COORDINATES) {
      const derivatives = q8ShapeFunctionDerivatives(xi, eta);
      let j00 = 0, j01 = 0, j10 = 0, j11 = 0;
      for (let nodeIndex = 0; nodeIndex < 8; nodeIndex++) {
        j00 += derivatives.dXi[nodeIndex] * (nodes[nodeIndex].x - nodes[0].x);
        j01 += derivatives.dEta[nodeIndex] * (nodes[nodeIndex].x - nodes[0].x);
        j10 += derivatives.dXi[nodeIndex] * (nodes[nodeIndex].y - nodes[0].y);
        j11 += derivatives.dEta[nodeIndex] * (nodes[nodeIndex].y - nodes[0].y);
      }
      const determinant = j00 * j11 - j01 * j10;
      if (!Number.isFinite(determinant)) throw new Error(`Q8 element ${element.id} has a non-finite sampled Jacobian.`);
      if (determinant < minimumSampledDeterminant) { minimumSampledDeterminant = determinant; minimumAt = { xi, eta }; }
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
      if (![determinant, scaledJacobian].every(Number.isFinite) || Number.isNaN(condition)) throw new Error(`Q8 element ${element.id} has non-finite Jacobian quality.`);
      minimumScaledJacobian = Math.min(minimumScaledJacobian, scaledJacobian);
      maximumJacobianCondition = Math.max(maximumJacobianCondition, condition);
    }
    return {
      elementId: element.id, jacobianStatus: certification.status, minimumSampledDeterminant, minimumSampledDeterminantAt: minimumAt,
      minimumScaledJacobian, maximumJacobianCondition,
      poor: minimumScaledJacobian < minScaled || maximumJacobianCondition > maxCondition,
      certificationDepth: certification.deepest,
      certificationBoxes: budget.visited
    };
  });
  const determinants = elements.map(element => element.minimumSampledDeterminant).sort((a, b) => a - b);
  const percentile = (p: number) => determinants[Math.min(determinants.length - 1, Math.floor(p * (determinants.length - 1)))];
  const minimumElement = elements.reduce((a, b) => a.minimumSampledDeterminant <= b.minimumSampledDeterminant ? a : b);
  const statuses = elements.map(element => element.jacobianStatus);
  const jacobianStatus: Q8JacobianStatus = statuses.includes("invalid") ? "invalid" : statuses.every(status => status === "valid") ? "valid" : "uncertain";
  return {
    elementCount: elements.length, jacobianStatus,
    minimumSampledDeterminant: minimumElement.minimumSampledDeterminant,
    minimumSampledDeterminantAt: { elementId: minimumElement.elementId, ...minimumElement.minimumSampledDeterminantAt },
    minimumScaledJacobian: Math.min(...elements.map(element => element.minimumScaledJacobian)),
    maximumJacobianCondition: Math.max(...elements.map(element => element.maximumJacobianCondition)),
    poorElementCount: elements.filter(element => element.poor).length,
    invalidElementCount: elements.filter(element => element.jacobianStatus === "invalid").length,
    uncertainElementCount: elements.filter(element => element.jacobianStatus === "uncertain").length,
    sampledDeterminantDistribution: {
      minimum: determinants[0], p05: percentile(0.05), median: percentile(0.5),
      mean: determinants.reduce((sum, value) => sum + value, 0) / determinants.length,
      maximum: determinants[determinants.length - 1]
    },
    samplingGrid: 5, certification: {
      method: "bernstein-subdivision",
      arithmetic: "outward-rounded IEEE-754 interval arithmetic",
      maxDepth,
      maxBoxesPerElement: maxBoxes,
      tolerance: maximumTolerance
    },
    diagnosticThresholds: { minimumScaledJacobian: minScaled, maximumJacobianCondition: maxCondition },
    elements
  };
}
