/**
 * Language- and element-family-neutral separation of geometric and field
 * interpolation for 2D finite elements.
 *
 * Geometry nodes define the reference-to-physical map. Field shape functions
 * may use a different interpolation space, but that choice must be validated
 * independently (e.g. with affine patch tests).
 */
export type Point2D = { x: number; y: number };

export type ReferenceShapeData = {
  values: readonly number[];
  dXi: readonly number[];
  dEta: readonly number[];
};

export type GeometryJacobian2D = {
  /** J = [[dx/dxi, dx/deta], [dy/dxi, dy/deta]]. */
  j00: number;
  j01: number;
  j10: number;
  j11: number;
  determinant: number;
};

export type ElementGeometryMapping2D = {
  physicalPoint: Point2D;
  jacobian: GeometryJacobian2D;
};

/** Evaluate the physical point and Jacobian using geometry interpolation only. */
export function evaluateElementGeometryMapping2D(
  geometryNodes: readonly Point2D[],
  geometryShape: ReferenceShapeData
): ElementGeometryMapping2D {
  const count = geometryNodes.length;
  if (count < 3 || geometryShape.values.length !== count
    || geometryShape.dXi.length !== count || geometryShape.dEta.length !== count) {
    throw new Error("Geometry node and shape-function dimensions must match and contain at least three nodes.");
  }
  if (geometryNodes.some(node => !Number.isFinite(node.x) || !Number.isFinite(node.y))
    || [...geometryShape.values, ...geometryShape.dXi, ...geometryShape.dEta].some(value => !Number.isFinite(value))) {
    throw new Error("Geometry mapping inputs must be finite.");
  }

  let x = 0, y = 0, j00 = 0, j01 = 0, j10 = 0, j11 = 0;
  for (let i = 0; i < count; i++) {
    const node = geometryNodes[i];
    x += geometryShape.values[i] * node.x;
    y += geometryShape.values[i] * node.y;
    j00 += geometryShape.dXi[i] * node.x;
    j01 += geometryShape.dEta[i] * node.x;
    j10 += geometryShape.dXi[i] * node.y;
    j11 += geometryShape.dEta[i] * node.y;
  }
  const determinant = j00 * j11 - j01 * j10;
  if (![x, y, determinant].every(Number.isFinite) || determinant <= 0) {
    throw new Error("Geometry mapping has a non-positive or non-finite Jacobian determinant.");
  }
  return {
    physicalPoint: { x, y },
    jacobian: { j00, j01, j10, j11, determinant }
  };
}

/**
 * Transform derivatives belonging to an independently selected field space
 * through the geometry Jacobian. This enables explicit experiments with
 * isoparametric and superparametric combinations without conflating spaces.
 */
export function transformFieldShapeDerivatives2D(
  fieldDXi: readonly number[],
  fieldDEta: readonly number[],
  jacobian: GeometryJacobian2D
): { dX: number[]; dY: number[] } {
  if (fieldDXi.length === 0 || fieldDXi.length !== fieldDEta.length
    || [...fieldDXi, ...fieldDEta].some(value => !Number.isFinite(value))) {
    throw new Error("Field derivative arrays must be non-empty, finite and equal in length.");
  }
  const { j00, j01, j10, j11, determinant } = jacobian;
  if (![j00, j01, j10, j11, determinant].every(Number.isFinite) || determinant <= 0) {
    throw new Error("A valid positive geometry Jacobian is required for field derivative transformation.");
  }
  // Chain rule: [d/dxi, d/deta]^T = J^T [d/dx, d/dy]^T.
  // Therefore physical gradients use (J^T)^-1, not J^-1.
  const invT00 = j11 / determinant;
  const invT01 = -j10 / determinant;
  const invT10 = -j01 / determinant;
  const invT11 = j00 / determinant;
  return {
    dX: fieldDXi.map((value, i) => invT00 * value + invT01 * fieldDEta[i]),
    dY: fieldDXi.map((value, i) => invT10 * value + invT11 * fieldDEta[i])
  };
}
