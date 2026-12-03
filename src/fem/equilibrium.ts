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

export type PlanarForceBalanceMetrics = {
  /** Absolute norm of the global force imbalance, in force units. */
  absoluteResidual: number;
  /** Sum of magnitudes of independently applied load contributions, in force units. */
  referenceForce: number;
  /** Dimensionless imbalance; null when the model has no applied force scale. */
  relativeResidual: number | null;
  status: "defined" | "zero-reference-force";
};

/**
 * Scale-aware Q4 global force-balance metric.
 *
 * The reference is the sum of magnitudes of nodal, edge-traction and
 * integrated body-force contributions (an L1 sum over load sources), not the
 * magnitude of their possibly-cancelling resultant. This avoids an
 * artificially small denominator for self-equilibrated load systems.
 */
export function computeQ4ForceBalanceMetrics(
  model: import("../domain/model").PlaneStressQ4Model,
  balance: { resultant: number }
): PlanarForceBalanceMetrics {
  if (!Number.isFinite(balance.resultant) || balance.resultant < 0) {
    throw new Error("Q4 force balance residual must be finite and non-negative.");
  }
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  let referenceForce = 0;
  for (const load of model.loads) {
    if (![load.fx, load.fy].every(Number.isFinite)) {
      throw new Error("Q4 force-balance reference contains a non-finite nodal load.");
    }
    referenceForce += Math.hypot(load.fx, load.fy);
  }
  for (const body of model.bodyForces ?? []) {
    const element = elementById.get(body.element);
    const material = element ? materialById.get(element.material) : undefined;
    if (!element || !material || ![body.bx, body.by, material.thickness].every(Number.isFinite)
      || !(material.thickness > 0)) {
      throw new Error("Q4 force-balance reference contains an invalid body-force or material reference.");
    }
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) throw new Error("Q4 force-balance reference cannot find an element node.");
    let twiceArea = 0;
    for (let index = 0; index < 4; index++) {
      const current = vertices[index]!;
      const next = vertices[(index + 1) % 4]!;
      twiceArea += current.x * next.y - next.x * current.y;
    }
    const area = Math.abs(twiceArea) / 2;
    if (!(area > 0) || !Number.isFinite(area)) {
      throw new Error("Q4 force-balance reference encountered an invalid element area.");
    }
    referenceForce += Math.hypot(body.bx, body.by) * area * material.thickness;
  }
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
  for (const traction of model.edgeTractions ?? []) {
    const element = elementById.get(traction.element);
    const material = element ? materialById.get(element.material) : undefined;
    const pair = edgePairs[traction.edge];
    if (!element || !material || !pair || ![traction.tx, traction.ty, material.thickness].every(Number.isFinite)
      || !(material.thickness > 0)) {
      throw new Error("Q4 force-balance reference contains an invalid edge traction or material reference.");
    }
    const a = nodeById.get(element.nodes[pair[0]]);
    const b = nodeById.get(element.nodes[pair[1]]);
    if (!a || !b) throw new Error("Q4 force-balance reference cannot find an edge node.");
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 0) || !Number.isFinite(length)) {
      throw new Error("Q4 force-balance reference encountered an invalid edge length.");
    }
    referenceForce += Math.hypot(traction.tx, traction.ty) * length * material.thickness;
  }
  if (!Number.isFinite(referenceForce)) {
    throw new Error("Q4 force-balance reference overflowed to a non-finite value.");
  }
  if (referenceForce === 0) {
    return {
      absoluteResidual: balance.resultant,
      referenceForce,
      relativeResidual: null,
      status: "zero-reference-force"
    };
  }
  return {
    absoluteResidual: balance.resultant,
    referenceForce,
    relativeResidual: balance.resultant / referenceForce,
    status: "defined"
  };
}
