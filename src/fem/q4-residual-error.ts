import type { PlaneStressQ4Model, PlaneStressQ4EdgeTraction2D } from "../domain/model";
import type { PlaneStressQ4Result } from "./plane-stress-q4";
import { q4ShapeFunctionDerivatives } from "./q4-element";
import type { CSTFormulation } from "./plane-stress-cst";

export type Q4ResidualElementContribution = {
  elementId: string;
  elementEquilibriumEnergy: number;
  interiorJumpEnergy: number;
  materialInterfaceJumpEnergy: number;
  boundaryTractionEnergy: number;
};

export type Q4ResidualEstimate = {
  elements: Q4ResidualElementContribution[];
  totalElementEquilibriumEnergy: number;
  totalInteriorJumpEnergy: number;
  totalMaterialInterfaceJumpEnergy: number;
  totalBoundaryTractionEnergy: number;
};

type EdgeOwner = { elementId: string; edge: 0 | 1 | 2 | 3 };
type EdgeRecord = { nodeA: string; nodeB: string; owners: EdgeOwner[] };
type Stress = { sx: number; sy: number; txy: number };

const EDGE_NODES: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 0]];
const GAUSS = 1 / Math.sqrt(3);

function edgeNatural(edge: 0 | 1 | 2 | 3, s: number): [number, number] {
  switch (edge) {
    case 0: return [s, -1];
    case 1: return [1, s];
    case 2: return [-s, 1];
    case 3: return [-1, -s];
  }
}

function edgeOutwardNormal(dx: number, dy: number): [number, number] {
  const length = Math.hypot(dx, dy);
  if (!(length > 0) || !Number.isFinite(length)) throw new Error("Q4 residual estimator found a degenerate edge.");
  // Q4 connectivity is counter-clockwise; rotate the tangent clockwise.
  return [dy / length, -dx / length];
}

function interpolateGaussStress(
  points: PlaneStressQ4Result["elements"][string]["integrationPoints"],
  xi: number,
  eta: number
): { stress: Stress; dXi: Stress; dEta: Stress } {
  if (points.length !== 4) throw new Error("Q4 residual estimator requires four Gauss-point stresses per element.");
  const ordered = ([-GAUSS, GAUSS] as const).flatMap(gx => ([-GAUSS, GAUSS] as const).map(gy => {
    const point = points.find(item => Math.abs(item.xi - gx) <= 1e-10 && Math.abs(item.eta - gy) <= 1e-10);
    if (!point) throw new Error("Q4 residual estimator requires the standard 2x2 Gauss-point locations.");
    return point;
  }));
  const weights = [
    [(GAUSS - xi) / (2 * GAUSS) * (GAUSS - eta) / (2 * GAUSS),
      (GAUSS - xi) / (2 * GAUSS) * (GAUSS + eta) / (2 * GAUSS)],
    [(GAUSS + xi) / (2 * GAUSS) * (GAUSS - eta) / (2 * GAUSS),
      (GAUSS + xi) / (2 * GAUSS) * (GAUSS + eta) / (2 * GAUSS)]
  ];
  const dXiWeights = [
    [-1 / (2 * GAUSS) * (GAUSS - eta) / (2 * GAUSS),
      -1 / (2 * GAUSS) * (GAUSS + eta) / (2 * GAUSS)],
    [1 / (2 * GAUSS) * (GAUSS - eta) / (2 * GAUSS),
      1 / (2 * GAUSS) * (GAUSS + eta) / (2 * GAUSS)]
  ];
  const dEtaWeights = [
    [(GAUSS - xi) / (2 * GAUSS) * -1 / (2 * GAUSS),
      (GAUSS - xi) / (2 * GAUSS) * 1 / (2 * GAUSS)],
    [(GAUSS + xi) / (2 * GAUSS) * -1 / (2 * GAUSS),
      (GAUSS + xi) / (2 * GAUSS) * 1 / (2 * GAUSS)]
  ];
  const components: (keyof Stress)[] = ["sx", "sy", "txy"];
  const evaluate = (component: keyof Stress, coefficients: number[][]) => {
    let value = 0;
    for (let ix = 0; ix < 2; ix++) for (let iy = 0; iy < 2; iy++) {
      const pointIndex = ix * 2 + iy;
      value += coefficients[ix][iy] * ordered[pointIndex].stress[component];
    }
    return value;
  };
  const stress = {} as Stress, dXi = {} as Stress, dEta = {} as Stress;
  for (const component of components) {
    stress[component] = evaluate(component, weights);
    dXi[component] = evaluate(component, dXiWeights);
    dEta[component] = evaluate(component, dEtaWeights);
  }
  return { stress, dXi, dEta };
}

function physicalStressDivergence(
  model: PlaneStressQ4Model,
  element: PlaneStressQ4Model["elements"][number],
  result: PlaneStressQ4Result,
  xi: number,
  eta: number
): [number, number] {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const nodes = element.nodes.map(id => {
    const node = nodeById.get(id);
    if (!node) throw new Error(`Q4 residual estimator cannot find node ${id}.`);
    return node;
  });
  const derivatives = q4ShapeFunctionDerivatives(xi, eta);
  let dxDxi = 0, dxDeta = 0, dyDxi = 0, dyDeta = 0;
  for (let i = 0; i < 4; i++) {
    dxDxi += derivatives.dXi[i] * nodes[i].x;
    dxDeta += derivatives.dEta[i] * nodes[i].x;
    dyDxi += derivatives.dXi[i] * nodes[i].y;
    dyDeta += derivatives.dEta[i] * nodes[i].y;
  }
  const determinant = dxDxi * dyDeta - dxDeta * dyDxi;
  if (!(determinant > 0) || !Number.isFinite(determinant)) throw new Error("Q4 residual estimator encountered an invalid Jacobian.");
  const point = interpolateGaussStress(result.elements[element.id].integrationPoints, xi, eta);
  const dSxDx = (dyDeta * point.dXi.sx - dyDxi * point.dEta.sx) / determinant;
  const dTxyDy = (-dxDeta * point.dXi.txy + dxDxi * point.dEta.txy) / determinant;
  const dTxyDx = (dyDeta * point.dXi.txy - dyDxi * point.dEta.txy) / determinant;
  const dSyDy = (-dxDeta * point.dXi.sy + dxDxi * point.dEta.sy) / determinant;
  return [dSxDx + dTxyDy, dTxyDx + dSyDy];
}

function add(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

function harmonic(a: number, b: number): number {
  return 2 * a * b / (a + b);
}

/**
 * Residual-based Q4 indicator. Uses a bilinear interpolation of the four
 * Gauss-point stresses, element equilibrium residuals, interior traction jumps
 * (including material interfaces), and natural-boundary traction residuals.
 * Scaling is practical/heuristic; this is not an equilibrated-stress proof or
 * a guaranteed upper bound.
 */
export function estimateQ4ResidualContributions(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  _formulation: CSTFormulation = "plane-stress"
): Q4ResidualEstimate {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const materialById = new Map(model.materials.map(material => [material.id, material]));
  const elementById = new Map(model.elements.map(element => [element.id, element]));
  const supports = new Map(model.supports.map(support => [support.node, support]));
  const elementEquilibriumSquared = new Map<string, number>();
  const interiorJumpSquared = new Map<string, number>();
  const materialJumpSquared = new Map<string, number>();
  const boundaryTractionSquared = new Map<string, number>();
  const edgeOwners = new Map<string, EdgeRecord>();

  for (const force of model.bodyForces ?? []) {
    if (!elementById.has(force.element) || !Number.isFinite(force.bx) || !Number.isFinite(force.by)) {
      throw new Error("Q4 residual estimator found an invalid body-force record.");
    }
  }
  for (const element of model.elements) {
    const state = result.elements[element.id];
    const material = materialById.get(element.material);
    if (!state || state.integrationPoints.length !== 4) throw new Error(`Q4 residual estimator requires four Gauss-point results for ${element.id}.`);
    if (!material || !Number.isFinite(material.E) || !(material.E > 0) || !Number.isFinite(material.thickness) || !(material.thickness > 0)) throw new Error(`Q4 residual estimator has invalid material data for ${element.id}.`);
    if (!(state.area > 0) || !Number.isFinite(state.area)) throw new Error(`Q4 residual estimator requires positive area for ${element.id}.`);
    let diameter = 0;
    for (const [a, b] of EDGE_NODES) {
      const na = nodeById.get(element.nodes[a]), nb = nodeById.get(element.nodes[b]);
      if (!na || !nb) throw new Error(`Q4 residual estimator cannot find an edge node for ${element.id}.`);
      diameter = Math.max(diameter, Math.hypot(nb.x - na.x, nb.y - na.y));
      const key = [element.nodes[a], element.nodes[b]].sort().join("\u0000");
      const record = edgeOwners.get(key) ?? { nodeA: element.nodes[a], nodeB: element.nodes[b], owners: [] };
      record.owners.push({ elementId: element.id, edge: a as 0 | 1 | 2 | 3 });
      edgeOwners.set(key, record);
    }
    if (!(diameter > 0) || !Number.isFinite(diameter)) throw new Error(`Q4 residual estimator found invalid element diameter for ${element.id}.`);
    const body = (model.bodyForces ?? []).filter(force => force.element === element.id);
    if (body.some(force => !Number.isFinite(force.bx) || !Number.isFinite(force.by))) throw new Error(`Q4 residual estimator found non-finite body force on ${element.id}.`);
    const bx = body.reduce((sum, force) => sum + force.bx, 0);
    const by = body.reduce((sum, force) => sum + force.by, 0);
    let residualSquared = 0;
    for (const point of state.integrationPoints) {
      if (!Number.isFinite(point.determinantJ) || point.determinantJ <= 0) throw new Error(`Q4 residual estimator found an invalid Gauss Jacobian for ${element.id}.`);
      const divergence = physicalStressDivergence(model, element, result, point.xi, point.eta);
      const rx = divergence[0] + bx, ry = divergence[1] + by;
      residualSquared += (rx * rx + ry * ry) * point.determinantJ * material.thickness / material.E;
    }
    add(elementEquilibriumSquared, element.id, diameter * diameter * residualSquared);
  }

  const tractionByElementEdge = new Map<string, PlaneStressQ4EdgeTraction2D[]>();
  for (const traction of model.edgeTractions ?? []) {
    if (!elementById.has(traction.element) || !Number.isInteger(traction.edge) || traction.edge < 0 || traction.edge > 3\n      || !Number.isFinite(traction.tx) || !Number.isFinite(traction.ty)) {
      throw new Error("Q4 residual estimator found an invalid edge traction record.");
    }
    const key = `${traction.element}:${traction.edge}`;
    const list = tractionByElementEdge.get(key) ?? [];
    list.push(traction);
    tractionByElementEdge.set(key, list);
  }

  for (const traction of model.edgeTractions ?? []) {
    const element = elementById.get(traction.element)!;
    const [a, b] = EDGE_NODES[traction.edge];
    const key = [element.nodes[a], element.nodes[b]].sort().join("\u0000");
    if (edgeOwners.get(key)?.owners.length !== 1) {
      throw new Error("Q4 residual estimator edge traction must reference an exterior boundary edge.");
    }
  }

  for (const edge of edgeOwners.values()) {
    if (edge.owners.length > 2) throw new Error("Q4 residual estimator found a non-manifold edge.");
    const [nodeA, nodeB] = [nodeById.get(edge.nodeA), nodeById.get(edge.nodeB)];
    if (!nodeA || !nodeB) throw new Error("Q4 residual estimator found a missing edge node.");
    const dx = nodeB.x - nodeA.x, dy = nodeB.y - nodeA.y;
    const length = Math.hypot(dx, dy);
    if (!(length > 0) || !Number.isFinite(length)) throw new Error("Q4 residual estimator found a degenerate edge.");
    if (edge.owners.length === 2) {
      const [ownerA, ownerB] = edge.owners;
      const elementA = elementById.get(ownerA.elementId)!, elementB = elementById.get(ownerB.elementId)!;
      const materialA = materialById.get(elementA.material)!, materialB = materialById.get(elementB.material)!;
      const normal = edgeOutwardNormal(dx, dy);
      const pointsA = result.elements[ownerA.elementId].integrationPoints;
      const pointsB = result.elements[ownerB.elementId].integrationPoints;
      let integral = 0;
      for (const s of [-GAUSS, GAUSS]) {
        const [xiA, etaA] = edgeNatural(ownerA.edge, s);
        const [xiB, etaB] = edgeNatural(ownerB.edge, s);
        const stressA = interpolateGaussStress(pointsA, xiA, etaA).stress;
        const stressB = interpolateGaussStress(pointsB, xiB, etaB).stress;
        const ta: [number, number] = [stressA.sx * normal[0] + stressA.txy * normal[1], stressA.txy * normal[0] + stressA.sy * normal[1]];
        const tb: [number, number] = [stressB.sx * normal[0] + stressB.txy * normal[1], stressB.txy * normal[0] + stressB.sy * normal[1]];
        integral += ((ta[0] - tb[0]) ** 2 + (ta[1] - tb[1]) ** 2) * length / 2;
      }
      const h = Math.min(Math.sqrt(result.elements[ownerA.elementId].area), Math.sqrt(result.elements[ownerB.elementId].area));
      const effectiveE = harmonic(materialA.E, materialB.E);
      const effectiveThickness = harmonic(materialA.thickness, materialB.thickness);
      const contribution = h * effectiveThickness / effectiveE * integral;
      const target = elementA.material === elementB.material ? interiorJumpSquared : materialJumpSquared;
      add(target, ownerA.elementId, contribution / 2);
      add(target, ownerB.elementId, contribution / 2);
    } else if (edge.owners.length === 1) {
      const owner = edge.owners[0];
      const element = elementById.get(owner.elementId)!;
      const material = materialById.get(element.material)!;
      const normal = edgeOutwardNormal(dx, dy);
      const applied = (tractionByElementEdge.get(`${owner.elementId}:${owner.edge}`) ?? [])
        .reduce((sum, item) => [sum[0] + item.tx, sum[1] + item.ty] as [number, number], [0, 0] as [number, number]);
      const supportA = supports.get(edge.nodeA), supportB = supports.get(edge.nodeB);
      const evaluateX = !(supportA?.ux != null && supportB?.ux != null);
      const evaluateY = !(supportA?.uy != null && supportB?.uy != null);
      let integral = 0;
      for (const s of [-GAUSS, GAUSS]) {
        const [xi, eta] = edgeNatural(owner.edge, s);
        const stress = interpolateGaussStress(result.elements[owner.elementId].integrationPoints, xi, eta).stress;
        const internal: [number, number] = [
          stress.sx * normal[0] + stress.txy * normal[1],
          stress.txy * normal[0] + stress.sy * normal[1]
        ];
        const rx = evaluateX ? applied[0] - internal[0] : 0;
        const ry = evaluateY ? applied[1] - internal[1] : 0;
        integral += (rx * rx + ry * ry) * length / 2;
      }
      const h = Math.sqrt(result.elements[owner.elementId].area);
      add(boundaryTractionSquared, owner.elementId, h * material.thickness / material.E * integral);
    }
  }

  const elements = model.elements.map(element => ({
    elementId: element.id,
    elementEquilibriumEnergy: Math.sqrt(elementEquilibriumSquared.get(element.id) ?? 0),
    interiorJumpEnergy: Math.sqrt(interiorJumpSquared.get(element.id) ?? 0),
    materialInterfaceJumpEnergy: Math.sqrt(materialJumpSquared.get(element.id) ?? 0),
    boundaryTractionEnergy: Math.sqrt(boundaryTractionSquared.get(element.id) ?? 0)
  }));
  const total = (key: keyof Omit<typeof elements[number], "elementId">) =>
    Math.sqrt(elements.reduce((sum, row) => sum + row[key] ** 2, 0));
  return {
    elements,
    totalElementEquilibriumEnergy: total("elementEquilibriumEnergy"),
    totalInteriorJumpEnergy: total("interiorJumpEnergy"),
    totalMaterialInterfaceJumpEnergy: total("materialInterfaceJumpEnergy"),
    totalBoundaryTractionEnergy: total("boundaryTractionEnergy")
  };
}
