import type { PlaneStressQ4Model } from "../domain/model";

export type Q4AppliedLoadResultant = {
  fx: number;
  fy: number;
  mz: number;
};

export type Q4RefinementTransferAudit = {
  original: Q4AppliedLoadResultant;
  refined: Q4AppliedLoadResultant;
  difference: Q4AppliedLoadResultant;
  relativeTolerance: number;
  preservedOriginalSupports: number;
  note: string;
};

const edgeNodes = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;

/** Integrates the global force and moment of all Q4 nodal, edge and body loads. */
export function computeQ4AppliedLoadResultant(model: PlaneStressQ4Model): Q4AppliedLoadResultant {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const elements = new Map(model.elements.map(element => [element.id, element]));
  const materials = new Map(model.materials.map(material => [material.id, material]));
  if (nodes.size !== model.nodes.length || elements.size !== model.elements.length || materials.size !== model.materials.length) {
    throw new Error("Q4 load-resultant audit requires unique node, element and material identifiers.");
  }
  let fx = 0, fy = 0, mz = 0;
  for (const load of model.loads) {
    const node = nodes.get(load.node);
    if (!node || !Number.isFinite(load.fx) || !Number.isFinite(load.fy)) {
      throw new Error("Q4 load-resultant audit found an invalid nodal load.");
    }
    fx += load.fx;
    fy += load.fy;
    mz += node.x * load.fy - node.y * load.fx;
  }
  for (const load of model.edgeTractions ?? []) {
    const element = elements.get(load.element);
    const material = element && materials.get(element.material);
    if (!element || !material || !Number.isInteger(load.edge) || load.edge < 0 || load.edge > 3
      || !Number.isFinite(load.tx) || !Number.isFinite(load.ty) || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error("Q4 load-resultant audit found an invalid edge traction or material.");
    }
    const [ia, ib] = edgeNodes[load.edge];
    const a = nodes.get(element.nodes[ia]), b = nodes.get(element.nodes[ib]);
    if (!a || !b) throw new Error("Q4 edge traction references a missing node.");
    const scale = Math.hypot(b.x - a.x, b.y - a.y) * material.thickness;
    const px = scale * load.tx, py = scale * load.ty;
    fx += px;
    fy += py;
    mz += ((a.x + b.x) / 2) * py - ((a.y + b.y) / 2) * px;
  }
  for (const load of model.bodyForces ?? []) {
    const element = elements.get(load.element);
    const material = element && materials.get(element.material);
    if (!element || !material || !Number.isFinite(load.bx) || !Number.isFinite(load.by)
      || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error("Q4 load-resultant audit found an invalid body force or material.");
    }
    const polygon = element.nodes.map(id => nodes.get(id));
    if (polygon.some(node => !node)) throw new Error("Q4 body force references a missing node.");
    let twiceArea = 0, cx = 0, cy = 0;
    for (let i = 0; i < 4; i++) {
      const a = polygon[i]!, b = polygon[(i + 1) % 4]!;
      const cross = a.x * b.y - b.x * a.y;
      twiceArea += cross;
      cx += (a.x + b.x) * cross;
      cy += (a.y + b.y) * cross;
    }
    if (!Number.isFinite(twiceArea) || Math.abs(twiceArea) <= Number.EPSILON) {
      throw new Error("Q4 body-force audit encountered a degenerate element.");
    }
    const area = Math.abs(twiceArea) / 2;
    const x = cx / (3 * twiceArea), y = cy / (3 * twiceArea);
    const px = area * material.thickness * load.bx;
    const py = area * material.thickness * load.by;
    fx += px;
    fy += py;
    mz += x * py - y * px;
  }
  if (![fx, fy, mz].every(Number.isFinite)) throw new Error("Q4 load-resultant audit produced a non-finite resultant.");
  return { fx, fy, mz };
}

/**
 * Checks global applied-load conservation and exact preservation of every original
 * prescribed nodal displacement at its geometric location. Additional refined
 * supports are allowed; this audit does not certify their physical boundary coverage.
 */
export function auditQ4RefinementTransfer(
  original: PlaneStressQ4Model,
  refined: PlaneStressQ4Model,
  relativeTolerance = 1e-9
): Q4RefinementTransferAudit {
  if (!Number.isFinite(relativeTolerance) || relativeTolerance < 0) {
    throw new Error("Q4 refinement audit tolerance must be finite and non-negative.");
  }
  const before = computeQ4AppliedLoadResultant(original);
  const after = computeQ4AppliedLoadResultant(refined);
  const difference = { fx: after.fx - before.fx, fy: after.fy - before.fy, mz: after.mz - before.mz };
  for (const key of ["fx", "fy", "mz"] as const) {
    const scale = Math.max(1, Math.abs(before[key]), Math.abs(after[key]));
    if (Math.abs(difference[key]) > relativeTolerance * scale) {
      throw new Error("Q4 refinement transfer does not conserve applied " + key + ".");
    }
  }

  const coordinateScale = Math.max(1, ...original.nodes.flatMap(node => [Math.abs(node.x), Math.abs(node.y)]));
  const coordinateTolerance = relativeTolerance * coordinateScale;
  const refinedNodes = refined.nodes;
  const refinedSupports = new Map(refined.supports.map(support => [support.node, support]));
  if (refinedSupports.size !== refined.supports.length) throw new Error("Refined Q4 mesh contains duplicate support definitions.");
  const originalSupportNodes = new Map(original.nodes.map(node => [node.id, node]));
  const originalSupports = new Set<string>();
  for (const support of original.supports) {
    if (originalSupports.has(support.node)) throw new Error("Original Q4 mesh contains duplicate support definitions.");
    originalSupports.add(support.node);
    const node = originalSupportNodes.get(support.node);
    if (!node) throw new Error("Original Q4 support references a missing node.");
    const match = refinedNodes.find(candidate =>
      Math.abs(candidate.x - node.x) <= coordinateTolerance && Math.abs(candidate.y - node.y) <= coordinateTolerance
    );
    const transferred = match && refinedSupports.get(match.id);
    if (!transferred || transferred.ux !== support.ux || transferred.uy !== support.uy) {
      throw new Error("Q4 refinement transfer changed or lost an original prescribed support at node " + support.node + ".");
    }
  }
  return {
    original: before,
    refined: after,
    difference,
    relativeTolerance,
    preservedOriginalSupports: original.supports.length,
    note: "Applied force and moment resultants are conserved within tolerance, and original prescribed nodal values are retained at coincident refined nodes. This audit does not prove complete boundary-condition coverage, local traction-field equivalence, or solution convergence."
  };
}
