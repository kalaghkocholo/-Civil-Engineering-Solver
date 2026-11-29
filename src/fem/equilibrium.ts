import type { Node2D } from "../domain/model";

export type PlanarMomentBalance = {
  /** Moment of the consistently assembled external nodal load vector about the global origin. */
  appliedMoment: number;
  /** Moment of the full nodal equilibrium residual, including support and MPC constraint forces. */
  nodalResidualMoment: number;
  /** Global moment imbalance: appliedMoment + nodalResidualMoment; expected to approach zero. */
  residual: number;
};

/**
 * Computes a global planar moment balance from the same assembled load vector
 * and full nodal residual used by the FEM solve. Consistent edge/body load
 * vectors preserve their resultant moment; MPC residuals remain represented
 * at their physical slave/master nodes rather than being dropped.
 */
export function computePlanarMomentBalance(
  nodes: readonly Node2D[],
  externalNodalForce: readonly number[],
  nodalResidual: readonly number[]
): PlanarMomentBalance {
  if (externalNodalForce.length !== 2 * nodes.length || nodalResidual.length !== 2 * nodes.length) {
    throw new Error("Planar moment balance requires two force components per mesh node.");
  }
  let appliedMoment = 0;
  let nodalResidualMoment = 0;
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index];
    const fx = externalNodalForce[2 * index], fy = externalNodalForce[2 * index + 1];
    const rx = nodalResidual[2 * index], ry = nodalResidual[2 * index + 1];
    if (![node.x, node.y, fx, fy, rx, ry].every(Number.isFinite)) {
      throw new Error("Planar moment balance received non-finite coordinates or force components.");
    }
    appliedMoment += node.x * fy - node.y * fx;
    nodalResidualMoment += node.x * ry - node.y * rx;
  }
  const residual = appliedMoment + nodalResidualMoment;
  if (![appliedMoment, nodalResidualMoment, residual].every(Number.isFinite)) {
    throw new Error("Planar moment balance overflowed to a non-finite value.");
  }
  return { appliedMoment, nodalResidualMoment, residual };
}
