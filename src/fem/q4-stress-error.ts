import type { PlaneStressQ4Model } from "../domain/model";
import type { PlaneStressQ4Result } from "./plane-stress-q4";
import { q4ShapeFunctions } from "./q4-element";
import { getCSTConstitutiveMatrix, type CSTFormulation } from "./plane-stress-cst";
import { recoverQ4NodalStressSPR, type StressRecoveryResult } from "./stress-recovery";

export type Q4StressErrorElement = {
  elementId: string;
  /** Combined recovery-plus-interior-traction-jump energy indicator. */
  errorEnergy: number;
  /** ZZ/SPR recovery component before adding the edge-jump term. */
  recoveryErrorEnergy?: number;
  /** Interior-edge traction-jump contribution, apportioned to this element. */
  equilibriumJumpEnergy?: number;
  recoveredEnergy: number;
  relativeError: number;
};
export type Q4StressErrorEstimate = {
  estimatorId: "q4-zz-spr-interior-jump-v1";
  evidenceStatus: "heuristic-not-certified";
  guaranteedUpperBound: false;
  omittedContributions: Array<
    "boundary-traction-residual" | "material-interface-traction-jump" |
    "body-force-equilibrium-residual" | "singularity-and-data-oscillation"
  >;
  elements: Q4StressErrorElement[];
  elementCentroids?: Record<string, { x: number; y: number }>;
  totalErrorEnergy: number;
  totalRecoveredEnergy: number;
  globalRelativeError: number;
  recoveryMethod: StressRecoveryResult["method"];
  note: string;
};

function solve3(matrix: number[][], rhs: number[]): number[] {
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let column = 0; column < 3; column++) {
    let pivot = column;
    for (let row = column + 1; row < 3; row++) {
      if (Math.abs(a[row][column]) > Math.abs(a[pivot][column])) pivot = row;
    }
    if (!Number.isFinite(a[pivot][column]) || Math.abs(a[pivot][column]) <= Number.MIN_VALUE) {
      throw new Error("Q4 stress-error constitutive matrix is singular.");
    }
    [a[column], a[pivot]] = [a[pivot], a[column]];
    const diagonal = a[column][column];
    for (let j = column; j <= 3; j++) a[column][j] /= diagonal;
    for (let row = 0; row < 3; row++) {
      if (row === column) continue;
      const factor = a[row][column];
      for (let j = column; j <= 3; j++) a[row][j] -= factor * a[column][j];
    }
  }
  return a.map(row => row[3]);
}

function inverse3(matrix: number[][]): number[][] {
  const columns = [0, 1, 2].map(column => solve3(matrix, [0, 1, 2].map(row => row === column ? 1 : 0)));
  return [0, 1, 2].map(row => columns.map(column => column[row]));
}

function energyDensity(vector: [number, number, number], inverseD: number[][]): number {
  const product = inverseD.map(row => row.reduce((sum, value, index) => sum + value * vector[index], 0));
  const value = vector.reduce((sum, component, index) => sum + component * product[index], 0);
  if (!Number.isFinite(value) || value < -1e-10 * Math.max(1, ...vector.map(v => v * v))) {
    throw new Error("Q4 stress-error energy density is invalid; check material and stress data.");
  }
  return Math.max(0, value);
}

type Q4EdgeOwner = { elementId: string; edge: number };

function q4EdgeJumpEnergySquared(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  recovered: StressRecoveryResult,
  materialById: Map<string, PlaneStressQ4Model["materials"][number]>
): Map<string, number> {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const contributionByElementNode = new Map(recovered.contributions.map(item => [
    item.elementId + "\u0000" + item.nodeId, item.elementState.stress
  ]));
  const edgeOwners = new Map<string, { nodeA: string; nodeB: string; owners: Q4EdgeOwner[] }>();
  const edgePairs: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0]];
  for (const element of model.elements) {
    for (let edge = 0; edge < 4; edge++) {
      const [a, b] = edgePairs[edge];
      const nodeA = element.nodes[a], nodeB = element.nodes[b];
      const key = [nodeA, nodeB].sort().join("\u0000");
      const entry = edgeOwners.get(key) ?? { nodeA, nodeB, owners: [] };
      entry.owners.push({ elementId: element.id, edge });
      edgeOwners.set(key, entry);
    }
  }
  const jumpSquaredByElement = new Map(model.elements.map(element => [element.id, 0]));
  for (const edge of edgeOwners.values()) {
    if (edge.owners.length > 2) throw new Error("Q4 stress-error estimator found a non-manifold edge.");
    if (edge.owners.length !== 2) continue;
    const [ownerA, ownerB] = edge.owners;
    const elementA = model.elements.find(item => item.id === ownerA.elementId)!;
    const elementB = model.elements.find(item => item.id === ownerB.elementId)!;
    if (elementA.material !== elementB.material) continue;
    const material = materialById.get(elementA.material);
    if (!material) throw new Error("Q4 edge-jump estimator references a missing material.");
    const pointA = nodeById.get(edge.nodeA), pointB = nodeById.get(edge.nodeB);
    if (!pointA || !pointB) throw new Error("Q4 edge-jump estimator references a missing node.");
    const dx = pointB.x - pointA.x, dy = pointB.y - pointA.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 0) || !Number.isFinite(length)) throw new Error("Q4 edge-jump estimator found a degenerate edge.");
    const normalX = -dy / length, normalY = dx / length;
    const naturalMidpoints: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const traction = (owner: Q4EdgeOwner): [number, number] => {
      const element = model.elements.find(item => item.id === owner.elementId)!;
      const natural = naturalMidpoints[owner.edge];
      const shape = q4ShapeFunctions(natural[0], natural[1]);
      const nodal = element.nodes.map(nodeId => contributionByElementNode.get(element.id + "\u0000" + nodeId));
      if (nodal.some(value => !value)) throw new Error("Q4 edge-jump estimator is missing extrapolated element-node stress.");
      const sx = shape.reduce((sum, value, index) => sum + value * nodal[index]!.sx, 0);
      const sy = shape.reduce((sum, value, index) => sum + value * nodal[index]!.sy, 0);
      const txy = shape.reduce((sum, value, index) => sum + value * nodal[index]!.txy, 0);
      return [sx * normalX + txy * normalY, txy * normalX + sy * normalY];
    };
    const ta = traction(ownerA), tb = traction(ownerB);
    const jumpSquared = (ta[0] - tb[0]) ** 2 + (ta[1] - tb[1]) ** 2;
    const areaA = result.elements[ownerA.elementId]?.area;
    const areaB = result.elements[ownerB.elementId]?.area;
    if (!(areaA > 0) || !(areaB > 0) || !Number.isFinite(areaA) || !Number.isFinite(areaB)) {
      throw new Error("Q4 edge-jump estimator requires positive finite element areas.");
    }
    // Residual-type scaling: h * edgeLength * thickness * |[sigma.n]|^2 / E.
    // Half of each interior-edge contribution is assigned to each adjacent element.
    const h = Math.min(Math.sqrt(areaA), Math.sqrt(areaB));
    const edgeEnergySquared = h * length * material.thickness * jumpSquared / material.E;
    jumpSquaredByElement.set(ownerA.elementId, jumpSquaredByElement.get(ownerA.elementId)! + edgeEnergySquared / 2);
    jumpSquaredByElement.set(ownerB.elementId, jumpSquaredByElement.get(ownerB.elementId)! + edgeEnergySquared / 2);
  }
  return jumpSquaredByElement;
}

/**
 * Zienkiewicz–Zhu-style recovery indicator for linear-elastic Q4 elements.
 * The SPR-recovered field is interpolated from element-corner values and compared
 * with the raw Gauss-point stress in the material compliance norm. It is an
 * indicator, not a guaranteed upper bound or a certified error estimate.
 */
export function estimateQ4StressError(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  formulation: CSTFormulation = "plane-stress",
  recovery?: StressRecoveryResult
): Q4StressErrorEstimate {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") {
    throw new Error("Unsupported Q4 stress-error formulation.");
  }
  const recovered = recovery ?? recoverQ4NodalStressSPR(model, result, formulation);
  const nodeContributions = new Map<string, typeof recovered.contributions>();
  for (const contribution of recovered.contributions) {
    const key = contribution.elementId + "\u0000" + contribution.nodeId;
    nodeContributions.set(key, [contribution]);
  }
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  const complianceByMaterial = new Map<string, number[][]>();
  const recoveryErrorSquaredByElement = new Map<string, number>();
  const recoveredSquaredByElement = new Map<string, number>();
  for (const element of model.elements) {
    const elementResult = result.elements[element.id];
    if (!elementResult || elementResult.integrationPoints.length !== 4) {
      throw new Error(`Q4 stress-error estimate requires four Gauss-point results for element ${element.id}.`);
    }
    const material = materialById.get(element.material);
    if (!material) throw new Error(`Q4 stress-error element ${element.id} references missing material.`);
    let inverseD = complianceByMaterial.get(material.id);
    if (!inverseD) {
      inverseD = inverse3(getCSTConstitutiveMatrix(material, formulation));
      complianceByMaterial.set(material.id, inverseD);
    }
    const nodal = element.nodes.map(nodeId => {
      const contribution = nodeContributions.get(element.id + "\u0000" + nodeId)?.[0];
      if (!contribution) throw new Error(`Q4 stress recovery is missing element-node value for ${element.id}/${nodeId}.`);
      return contribution.averagedState.stress;
    });
    let errorSquared = 0;
    let recoveredSquared = 0;
    for (const point of elementResult.integrationPoints) {
      if (!Number.isFinite(point.determinantJ) || point.determinantJ <= 0) {
        throw new Error(`Q4 stress-error element ${element.id} has an invalid Gauss-point Jacobian.`);
      }
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const recoveredStress: [number, number, number] = [
        shape.reduce((sum, value, index) => sum + value * nodal[index].sx, 0),
        shape.reduce((sum, value, index) => sum + value * nodal[index].sy, 0),
        shape.reduce((sum, value, index) => sum + value * nodal[index].txy, 0)
      ];
      const rawStress: [number, number, number] = [point.stress.sx, point.stress.sy, point.stress.txy];
      const difference: [number, number, number] = [
        recoveredStress[0] - rawStress[0],
        recoveredStress[1] - rawStress[1],
        recoveredStress[2] - rawStress[2]
      ];
      const weight = point.determinantJ * material.thickness;
      errorSquared += energyDensity(difference, inverseD) * weight;
      recoveredSquared += energyDensity(recoveredStress, inverseD) * weight;
    }
    recoveryErrorSquaredByElement.set(element.id, errorSquared);
    recoveredSquaredByElement.set(element.id, recoveredSquared);
  }
  const jumpSquaredByElement = q4EdgeJumpEnergySquared(model, result, recovered, materialById);
  const rows: Q4StressErrorElement[] = model.elements.map(element => {
    const recoveryErrorEnergy = Math.sqrt(recoveryErrorSquaredByElement.get(element.id)!);
    const equilibriumJumpEnergy = Math.sqrt(jumpSquaredByElement.get(element.id) ?? 0);
    const errorEnergy = Math.hypot(recoveryErrorEnergy, equilibriumJumpEnergy);
    const recoveredEnergy = Math.sqrt(recoveredSquaredByElement.get(element.id)!);
    return {
      elementId: element.id,
      errorEnergy,
      recoveryErrorEnergy,
      equilibriumJumpEnergy,
      recoveredEnergy,
      relativeError: recoveredEnergy > 0 ? errorEnergy / recoveredEnergy : errorEnergy === 0 ? 0 : Number.POSITIVE_INFINITY
    };
  });
  const totalErrorEnergy = Math.sqrt(rows.reduce((sum, row) => sum + row.errorEnergy ** 2, 0));
  const totalRecoveredEnergy = Math.sqrt(rows.reduce((sum, row) => sum + row.recoveredEnergy ** 2, 0));
  const globalRelativeError = totalRecoveredEnergy > 0
    ? totalErrorEnergy / totalRecoveredEnergy
    : totalErrorEnergy === 0 ? 0 : Number.POSITIVE_INFINITY;
  if (![totalErrorEnergy, totalRecoveredEnergy, globalRelativeError].every(Number.isFinite)) {
    throw new Error("Q4 stress-error estimate produced non-finite energy norms.");
  }
  return {
    estimatorId: "q4-zz-spr-interior-jump-v1",
    evidenceStatus: "heuristic-not-certified",
    guaranteedUpperBound: false,
    omittedContributions: [
      "boundary-traction-residual",
      "material-interface-traction-jump",
      "body-force-equilibrium-residual",
      "singularity-and-data-oscillation"
    ],
    elements: rows,
    elementCentroids: Object.fromEntries(model.elements.map(element => {
      const points = element.nodes.map(id => model.nodes.find(node => node.id === id)!);
      return [element.id, { x: points.reduce((sum, point) => sum + point.x, 0) / 4, y: points.reduce((sum, point) => sum + point.y, 0) / 4 }];
    })),
    totalErrorEnergy,
    totalRecoveredEnergy,
    globalRelativeError,
    recoveryMethod: recovered.method,
    note: "Estimator q4-zz-spr-interior-jump-v1 is a heuristic marking indicator only. It combines ZZ/SPR recovered-versus-raw Gauss-point energy with an interior-edge traction-jump term. It omits Neumann boundary residuals, material-interface jumps, element equilibrium/body-force residuals, singularity/data-oscillation treatment and a computable reliability constant. It is not a guaranteed upper bound, a certified error estimate, or evidence that a target engineering quantity is accurate. Use mesh-convergence and independent-reference studies for the quantity of interest."
  };
}
