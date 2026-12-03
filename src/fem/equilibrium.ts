import type { Node2D, PlaneStressCSTModel, PlaneStressQ4Model, Truss2DModel } from "../domain/model";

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
 * Scale-aware global force-balance metric for CST and Q4 continuum models.
 *
 * The reference is an L1 sum of independently applied nodal, edge-traction,
 * and integrated body-force contributions. It deliberately does not use the
 * magnitude of the possibly-cancelling global load resultant.
 */
export function computePlanarContinuumForceBalanceMetrics(
  model: PlaneStressCSTModel | PlaneStressQ4Model,
  balance: { resultant: number }
): PlanarForceBalanceMetrics {
  if (!Number.isFinite(balance.resultant) || balance.resultant < 0) {
    throw new Error("Continuum force balance residual must be finite and non-negative.");
  }
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  let referenceForce = 0;
  for (const load of model.loads) {
    if (![load.fx, load.fy].every(Number.isFinite)) {
      throw new Error("Continuum force-balance reference contains a non-finite nodal load.");
    }
    referenceForce += Math.hypot(load.fx, load.fy);
  }
  for (const body of model.bodyForces ?? []) {
    const element = elementById.get(body.element);
    const material = element ? materialById.get(element.material) : undefined;
    if (!element || !material || ![body.bx, body.by, material.thickness].every(Number.isFinite)
      || !(material.thickness > 0)) {
      throw new Error("Continuum force-balance reference contains an invalid body-force or material reference.");
    }
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.length < 3 || vertices.some(node => !node)) {
      throw new Error("Continuum force-balance reference cannot find valid element nodes.");
    }
    const origin = vertices[0]!;
    let twiceArea = 0;
    for (let index = 1; index < vertices.length - 1; index++) {
      const current = vertices[index]!;
      const next = vertices[index + 1]!;
      twiceArea += (current.x - origin.x) * (next.y - origin.y)
        - (current.y - origin.y) * (next.x - origin.x);
    }
    const area = Math.abs(twiceArea) / 2;
    if (!(area > 0) || !Number.isFinite(area)) {
      throw new Error("Continuum force-balance reference encountered an invalid element area.");
    }
    referenceForce += Math.hypot(body.bx, body.by) * area * material.thickness;
  }
  for (const traction of model.edgeTractions ?? []) {
    const element = elementById.get(traction.element);
    const material = element ? materialById.get(element.material) : undefined;
    const edgePairs = element?.nodes.length === 3
      ? [[0, 1], [1, 2], [2, 0]] as const
      : element?.nodes.length === 4
        ? [[0, 1], [1, 2], [2, 3], [3, 0]] as const
        : null;
    const pair = edgePairs?.[traction.edge];
    if (!element || !material || !pair || !Number.isInteger(traction.edge)
      || ![traction.tx, traction.ty, material.thickness].every(Number.isFinite)
      || !(material.thickness > 0)) {
      throw new Error("Continuum force-balance reference contains an invalid edge traction or material reference.");
    }
    const nodeAId = element.nodes[pair[0]];
    const nodeBId = element.nodes[pair[1]];
    if (nodeAId === undefined || nodeBId === undefined) {
      throw new Error("Continuum force-balance reference contains an invalid edge-node index.");
    }
    const a = nodeById.get(nodeAId);
    const b = nodeById.get(nodeBId);
    if (!a || !b) throw new Error("Continuum force-balance reference cannot find an edge node.");
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 0) || !Number.isFinite(length)) {
      throw new Error("Continuum force-balance reference encountered an invalid edge length.");
    }
    referenceForce += Math.hypot(traction.tx, traction.ty) * length * material.thickness;
  }
  if (!Number.isFinite(referenceForce)) {
    throw new Error("Continuum force-balance reference overflowed to a non-finite value.");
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

/** Backward-compatible Q4-specific name; new code should use the planar continuum helper. */
export function computeQ4ForceBalanceMetrics(
  model: PlaneStressQ4Model,
  balance: { resultant: number }
): PlanarForceBalanceMetrics {
  return computePlanarContinuumForceBalanceMetrics(model, balance);
}


/** Scale-aware global force-balance metric for nodal-load-only 2D trusses. */
export function computeTrussForceBalanceMetrics(
  model: Truss2DModel,
  balance: { resultant: number }
): PlanarForceBalanceMetrics {
  if (!Number.isFinite(balance.resultant) || balance.resultant < 0) {
    throw new Error("Truss force balance residual must be finite and non-negative.");
  }
  let referenceForce = 0;
  for (const load of model.loads) {
    if (![load.fx, load.fy].every(Number.isFinite)) {
      throw new Error("Truss force-balance reference contains a non-finite nodal load.");
    }
    referenceForce += Math.hypot(load.fx, load.fy);
  }
  if (!Number.isFinite(referenceForce)) throw new Error("Truss force-balance reference overflowed to a non-finite value.");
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
