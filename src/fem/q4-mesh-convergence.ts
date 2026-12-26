import type { Node2D, PlaneStressQ4Model } from "../domain/model";
import { q4ShapeFunctionDerivatives, q4ShapeFunctions, evaluateQ4ElementStateAtNaturalPoint } from "./q4-element";
import { computeQ4EAS5ElementMatrices, evaluateQ4EAS5StateAtNaturalPoint } from "./q4-eas5";
import { computeQ4PianSumiharaElementMatrices, evaluateQ4PianSumiharaStateAtNaturalPoint } from "./q4-pian-sumihara";
import type { Q4ElementFormulation } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";
import type { CSTFormulation } from "./plane-stress-cst";
import { assessQ4ConvergenceIndex, assessQ4ObservedOrderStability, type Q4ConvergenceIndexResult, type Q4ObservedOrderStabilityResult } from "./q4-convergence-index";

export type Q4ConvergenceLevelInput = { label: string; model: PlaneStressQ4Model };
export type Q4ConvergenceOptions = {
  probe: { x: number; y: number };
  formulation?: CSTFormulation;
  /** Explicit element formulation used for every mesh level; defaults to standard Q4. */
  elementFormulation?: Q4ElementFormulation;
  tolerance?: number;
};
export type Q4ConvergenceRow = {
  label: string;
  nodes: number;
  elements: number;
  dofs: number;
  area: number;
  maximumDisplacement: number;
  probeVonMises: number;
  probeElementId: string;
  probeNaturalXi: number;
  probeNaturalEta: number;
  reactionResultant: number;
  relativeResidual: number;
  relativeForceBalance: number;
  poorQualityElementCount: number;
};
export type Q4ConvergenceChange = {
  from: string;
  to: string;
  maximumDisplacement: number;
  probeVonMises: number;
  reactionResultant: number;
};
export type Q4MeshConvergenceStudy = {
  probe: { x: number; y: number };
  formulation: CSTFormulation;
  elementFormulation: Q4ElementFormulation;
  rows: Q4ConvergenceRow[];
  changes: Q4ConvergenceChange[];
  orderStability: { maximumDisplacement: Q4ObservedOrderStabilityResult; probeVonMises: Q4ObservedOrderStabilityResult } | null;
  convergenceIndex: {
    characteristicSizes: number[];
    maximumDisplacement: Q4ConvergenceIndexResult;
    probeVonMises: Q4ConvergenceIndexResult;
  } | null;
  note: string;
};

function close(a: number, b: number, tolerance = 1e-8): boolean {
  return Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b));
}
function modelBounds(model: PlaneStressQ4Model) {
  return {
    minX: Math.min(...model.nodes.map(node => node.x)),
    maxX: Math.max(...model.nodes.map(node => node.x)),
    minY: Math.min(...model.nodes.map(node => node.y)),
    maxY: Math.max(...model.nodes.map(node => node.y))
  };
}
function supportSignature(model: PlaneStressQ4Model) {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const points = model.supports.map(support => {
    const node = nodes.get(support.node);
    if (!node) throw new Error(`Convergence model has support on missing node ${support.node}.`);
    return { x: node.x, y: node.y, ux: support.ux, uy: support.uy };
  });
  if (!points.length) throw new Error("Every Q4 convergence level must define supports.");
  const dofSignature = (dof: "ux" | "uy") => {
    const constrained = points.flatMap(point => point[dof] === null ? [] : [{
      x: point.x, y: point.y, value: point[dof] as number
    }]);
    const used = new Set<string>();
    const signatures: string[] = [];
    const key = (point: {x:number;y:number;value:number}) =>
      point.x + "|" + point.y + "|" + String(point.value);
    const vertical = new Map<string, typeof constrained>();
    const horizontal = new Map<string, typeof constrained>();
    for (const point of constrained) {
      const vk = point.x + "|" + String(point.value);
      const vg = vertical.get(vk) ?? [];
      vg.push(point); vertical.set(vk, vg);
      const hk = point.y + "|" + String(point.value);
      const hg = horizontal.get(hk) ?? [];
      hg.push(point); horizontal.set(hk, hg);
    }
    for (const [line, group] of vertical) {
      const unique = [...new Map(group.map(point => [point.y, point])).values()].sort((a,b)=>a.y-b.y);
      if (unique.length < 2) continue;
      signatures.push("V|" + line + "|" + unique[0].y + "|" + unique[unique.length-1].y);
      for (const point of unique) used.add(key(point));
    }
    for (const [line, group] of horizontal) {
      const unique = [...new Map(group.map(point => [point.x, point])).values()].sort((a,b)=>a.x-b.x);
      if (unique.length < 2) continue;
      signatures.push("H|" + line + "|" + unique[0].x + "|" + unique[unique.length-1].x);
      for (const point of unique) used.add(key(point));
    }
    for (const point of constrained) {
      if (!used.has(key(point))) signatures.push("P|" + point.x + "|" + point.y + "|" + String(point.value));
    }
    return signatures.sort();
  };
  return { ux: dofSignature("ux"), uy: dofSignature("uy") };
}
function appliedResultant(model: PlaneStressQ4Model) {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const elements = new Map(model.elements.map(element => [element.id, element]));
  const materials = new Map(model.materials.map(material => [material.id, material]));
  let x = model.loads.reduce((sum, load) => sum + load.fx, 0);
  let y = model.loads.reduce((sum, load) => sum + load.fy, 0);
  let moment = model.loads.reduce((sum, load) => {
    const node = nodes.get(load.node);
    if (!node) throw new Error(`Convergence nodal load references missing node ${load.node}.`);
    return sum + node.x * load.fy - node.y * load.fx;
  }, 0);
  for (const traction of model.edgeTractions ?? []) {
    const element = elements.get(traction.element);
    if (!element) throw new Error(`Convergence load ${traction.id} references a missing element.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`Convergence element ${element.id} references a missing material.`);
    const edge = [[0, 1], [1, 2], [2, 3], [3, 0]][traction.edge];
    if (!edge) throw new Error(`Convergence load ${traction.id} has an invalid edge index.`);
    const a = nodes.get(element.nodes[edge[0]]), b = nodes.get(element.nodes[edge[1]]);
    if (!a || !b) throw new Error("Convergence edge traction references a missing node.");
    const scale = Math.hypot(b.x - a.x, b.y - a.y) * material.thickness;
    const fx = scale * traction.tx, fy = scale * traction.ty;
    x += fx; y += fy;
    moment += ((a.x + b.x) / 2) * fy - ((a.y + b.y) / 2) * fx;
  }
  for (const force of model.bodyForces ?? []) {
    const element = elements.get(force.element);
    if (!element) throw new Error(`Convergence body force ${force.id} references a missing element.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`Convergence element ${element.id} references a missing material.`);
    const points = element.nodes.map(id => nodes.get(id));
    if (points.some(point => !point)) throw new Error("Convergence body force references a missing node.");
    const p = points as NonNullable<typeof points[number]>[];
    let twiceArea = 0, centroidNumeratorX = 0, centroidNumeratorY = 0;
    for (let index = 0; index < 4; index++) {
      const current = p[index], next = p[(index + 1) % 4];
      const cross = current.x * next.y - next.x * current.y;
      twiceArea += cross;
      centroidNumeratorX += (current.x + next.x) * cross;
      centroidNumeratorY += (current.y + next.y) * cross;
    }
    const area = Math.abs(twiceArea) / 2;
    if (Math.abs(twiceArea) <= Number.EPSILON) throw new Error(`Convergence element ${element.id} has zero polygon area.`);
    const centroidX = centroidNumeratorX / (3 * twiceArea);
    const centroidY = centroidNumeratorY / (3 * twiceArea);
    const fx = area * material.thickness * force.bx, fy = area * material.thickness * force.by;
    x += fx; y += fy;
    moment += centroidX * fy - centroidY * fx;
  }
  return { x, y, moment, magnitude: Math.hypot(x, y) };
}
function sampleProbe(
  model: PlaneStressQ4Model,
  result: ReturnType<typeof solveQ4_2DSparse>,
  probe: {x:number;y:number},
  formulation: CSTFormulation,
  elementFormulation: Q4ElementFormulation
) {
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const materials = new Map(model.materials.map(material => [material.id, material]));
  const coordinateScale = Math.max(1, ...model.nodes.flatMap(node => [Math.abs(node.x), Math.abs(node.y)]));
  const physicalTolerance = 1e-10 * coordinateScale;
  const candidates: { elementId: string; xi: number; eta: number; vonMises: number }[] = [];
  for (const element of model.elements) {
    const corners = element.nodes.map(id => nodes.get(id));
    if (corners.some(node => !node)) throw new Error(`Convergence element ${element.id} references a missing node.`);
    const points = corners as [Node2D, Node2D, Node2D, Node2D];
    const material = materials.get(element.material);
    if (!material) throw new Error(`Convergence element ${element.id} references missing material ${element.material}.`);
    let xi = 0, eta = 0, converged = false;
    for (let iteration = 0; iteration < 30; iteration++) {
      const shape = q4ShapeFunctions(xi, eta);
      const x = shape.reduce((sum, value, index) => sum + value * points[index].x, 0);
      const y = shape.reduce((sum, value, index) => sum + value * points[index].y, 0);
      const rx = x - probe.x, ry = y - probe.y;
      if (Math.hypot(rx, ry) <= physicalTolerance) { converged = true; break; }
      const derivatives = q4ShapeFunctionDerivatives(xi, eta);
      let j00=0,j01=0,j10=0,j11=0;
      for(let i=0;i<4;i++){
        j00+=derivatives.dXi[i]*points[i].x; j01+=derivatives.dEta[i]*points[i].x;
        j10+=derivatives.dXi[i]*points[i].y; j11+=derivatives.dEta[i]*points[i].y;
      }
      const determinant=j00*j11-j01*j10;
      if(!Number.isFinite(determinant)||Math.abs(determinant)<=Number.EPSILON*coordinateScale*coordinateScale) break;
      const dXi=(j11*rx-j01*ry)/determinant;
      const dEta=(-j10*rx+j00*ry)/determinant;
      xi-=dXi; eta-=dEta;
      if(!Number.isFinite(xi)||!Number.isFinite(eta)||Math.abs(xi)>1e6||Math.abs(eta)>1e6) break;
    }
    if(!converged){
      const shape=q4ShapeFunctions(xi,eta);
      const x=shape.reduce((sum,value,index)=>sum+value*points[index].x,0);
      const y=shape.reduce((sum,value,index)=>sum+value*points[index].y,0);
      converged=Math.hypot(x-probe.x,y-probe.y)<=physicalTolerance;
    }
    if(!converged||xi < -1-1e-9||xi > 1+1e-9||eta < -1-1e-9||eta > 1+1e-9) continue;
    const dofs=element.nodes.flatMap(id=>[result.displacement[id].ux,result.displacement[id].uy]) as [number,number,number,number,number,number,number,number];
    const localXi=Math.max(-1,Math.min(1,xi)), localEta=Math.max(-1,Math.min(1,eta));
    const state = elementFormulation === "eas5"
      ? evaluateQ4EAS5StateAtNaturalPoint(
        points, computeQ4EAS5ElementMatrices(points, material, formulation), dofs, material,
        localXi, localEta, formulation
      )
      : elementFormulation === "pian-sumihara"
        ? evaluateQ4PianSumiharaStateAtNaturalPoint(
          points, computeQ4PianSumiharaElementMatrices(points, material, formulation), dofs, material,
          localXi, localEta, formulation
        )
        : evaluateQ4ElementStateAtNaturalPoint(points,material,dofs,localXi,localEta,formulation);
    candidates.push({elementId:element.id,xi:localXi,eta:localEta,vonMises:state.vonMises});
  }
  if(!candidates.length) throw new Error("Q4 stress probe is not contained in any element; check for mesh gaps or an invalid probe coordinate.");
  if(candidates.length>1) throw new Error("Q4 stress probe lies on a shared element boundary and has discontinuous element stress. Move the probe into one element or request an explicit averaging/recovery method.");
  return candidates[0];
}

/**
 * Compares caller-supplied Q4 meshes of one unchanged physical problem.
 * Mesh generation/refinement is deliberately external: this avoids silently
 * changing user loads or boundary conditions when arbitrary topology is refined.
 */
export function runQ4MeshConvergenceStudy(
  levels: Q4ConvergenceLevelInput[],
  options: Q4ConvergenceOptions
): Q4MeshConvergenceStudy {
  if (!Array.isArray(levels) || levels.length < 2 || levels.length > 5) {
    throw new Error("Q4 convergence study requires between two and five mesh levels.");
  }
  if (!options || !Number.isFinite(options.probe?.x) || !Number.isFinite(options.probe?.y)) {
    throw new Error("Q4 convergence study requires a finite physical stress-probe coordinate.");
  }
  const formulation = options.formulation ?? "plane-stress";
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 convergence formulation.");
  const elementFormulation = options.elementFormulation ?? "standard";
  if (elementFormulation !== "standard" && elementFormulation !== "pian-sumihara" && elementFormulation !== "eas5") {
    throw new Error("Unsupported Q4 convergence element formulation.");
  }
  const tolerance = options.tolerance ?? 1e-9;
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance >= 1) throw new Error("Q4 convergence solver tolerance must be between zero and one.");
  const labels = new Set<string>();
  let reference: {
    bounds: ReturnType<typeof modelBounds>;
    area: number;
    materials: string;
    supports: ReturnType<typeof supportSignature>;
    applied: ReturnType<typeof appliedResultant>;
  } | null = null;
  const rows: Q4ConvergenceRow[] = [];
  for (let index = 0; index < levels.length; index++) {
    const { label, model } = levels[index];
    if (!label?.trim() || labels.has(label)) throw new Error("Q4 convergence level labels must be non-empty and unique.");
    labels.add(label);
    if (!model || !model.nodes.length || !model.elements.length) throw new Error(`Q4 convergence level ${label} has an empty model.`);
    const bounds = modelBounds(model);
    const probeTolerance = 1e-10 * Math.max(1, Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minY), Math.abs(bounds.maxY));
    if (options.probe.x < bounds.minX - probeTolerance || options.probe.x > bounds.maxX + probeTolerance
      || options.probe.y < bounds.minY - probeTolerance || options.probe.y > bounds.maxY + probeTolerance) {
      throw new Error("Q4 stress probe must lie within the model's global geometry bounds.");
    }
    const materials = JSON.stringify([...model.materials].sort((a,b)=>a.id.localeCompare(b.id)));
    const supports = supportSignature(model);
    const applied = appliedResultant(model);
    const result = solveQ4_2DSparse(model, formulation, { tolerance, elementFormulation });
    const area = Object.values(result.elements).reduce((sum, element) => sum + element.area, 0);
    if (reference) {
      if (!Object.keys(bounds).every(key => close(bounds[key as keyof typeof bounds], reference!.bounds[key as keyof typeof bounds]))) {
        throw new Error("Q4 convergence levels must preserve the same global geometry bounds.");
      }
      if (!close(area, reference.area)) throw new Error("Q4 convergence levels must preserve the same total element area.");
      if (materials !== reference.materials) throw new Error("Q4 convergence levels must preserve identical material definitions.");
      if (JSON.stringify(supports) !== JSON.stringify(reference.supports)) {
        throw new Error("Q4 convergence levels must preserve the same support-line locations and prescribed displacement values.");
      }
      if (!close(applied.x, reference.applied.x) || !close(applied.y, reference.applied.y)
        || !close(applied.moment, reference.applied.moment)) {
        throw new Error("Q4 convergence levels must preserve the same resultant applied force and moment.");
      }
      if (model.elements.length <= levels[index - 1].model.elements.length
        || model.nodes.length <= levels[index - 1].model.nodes.length) {
        throw new Error("Q4 convergence levels must increase both node and element counts.");
      }
    }
    const probe = sampleProbe(model, result, options.probe, formulation, elementFormulation);
    const reactionX = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.rx, 0);
    const reactionY = Object.values(result.reactions).reduce((sum, reaction) => sum + reaction.ry, 0);
    const reactionResultant = Math.hypot(reactionX, reactionY);
    rows.push({
      label, nodes: model.nodes.length, elements: model.elements.length, dofs: model.nodes.length * 2,
      area, maximumDisplacement: result.maxDisplacement, probeVonMises: probe.vonMises,
      probeElementId: probe.elementId, probeNaturalXi: probe.xi, probeNaturalEta: probe.eta, reactionResultant,
      relativeResidual: result.solver.relativeResidual,
      relativeForceBalance: result.forceBalance.resultant / Math.max(applied.magnitude, 1e-30),
      poorQualityElementCount: result.meshQuality.warningCount
    });
    if (!reference) reference = { bounds, area, materials, supports, applied };
  }
  const relative = (a: number, b: number) => Math.abs(b - a) / Math.max(Math.abs(a), Math.abs(b), 1e-30);
  const changes = rows.slice(1).map((row, index): Q4ConvergenceChange => ({
    from: rows[index].label, to: row.label,
    maximumDisplacement: relative(rows[index].maximumDisplacement, row.maximumDisplacement),
    probeVonMises: relative(rows[index].probeVonMises, row.probeVonMises),
    reactionResultant: relative(rows[index].reactionResultant, row.reactionResultant)
  }));
  const characteristicSizes = rows.map(row => Math.sqrt(row.area / row.elements));
  const lastThree = rows.slice(-3);
  const lastThreeSizes = characteristicSizes.slice(-3);
  const convergenceIndex = rows.length >= 3 ? {
    characteristicSizes,
    maximumDisplacement: assessQ4ConvergenceIndex(lastThree.map((row, index) => ({
      h: lastThreeSizes[index], value: row.maximumDisplacement,
      dofCount: row.dofs, elementCount: row.elements
    }))),
    probeVonMises: assessQ4ConvergenceIndex(lastThree.map((row, index) => ({
      h: lastThreeSizes[index], value: row.probeVonMises,
      dofCount: row.dofs, elementCount: row.elements
    })))
  } : null;
  const lastFour = rows.slice(-4);
  const lastFourSizes = characteristicSizes.slice(-4);
  const orderStability = rows.length >= 4 ? {
    maximumDisplacement: assessQ4ObservedOrderStability(
      lastFour.map((row, index) => ({
        h: lastFourSizes[index], value: row.maximumDisplacement,
        dofCount: row.dofs, elementCount: row.elements
      })) as [ {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number} ],
      { labels: lastFour.map(row => row.label) as [string,string,string,string] }
    ),
    probeVonMises: assessQ4ObservedOrderStability(
      lastFour.map((row, index) => ({
        h: lastFourSizes[index], value: row.probeVonMises,
        dofCount: row.dofs, elementCount: row.elements
      })) as [ {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number}, {h:number;value:number;dofCount:number;elementCount:number} ],
      { labels: lastFour.map(row => row.label) as [string,string,string,string] }
    )
  } : null;
  return {
    probe: { ...options.probe }, formulation, elementFormulation, rows, changes, convergenceIndex, orderStability,
    note: `Element formulation: ${elementFormulation}. Only caller-supplied mesh levels are compared. Geometry bounds, total area, material definitions, support-line locations/prescribed values and resultant applied force are checked. Equal resultants do not prove identical load distributions or topology. Probe stress is evaluated directly at the requested physical coordinate by inverse isoparametric mapping. Points on shared element boundaries are rejected because Q4 element stresses are generally discontinuous there; no unrequested nodal averaging is applied. Relative changes are diagnostics, not proof of convergence, and need not decrease monotonically. For three or more levels, GCI-style indices use the finest three levels and h = sqrt(total area / element count), a global mean element-size proxy; they are withheld for nonuniform refinement ratios or non-monotonic responses. Four or more levels additionally compare observed order on the two finest overlapping three-level windows. This is a stability diagnostic, not proof of an asymptotic regime. All indices are conditional indicators, not guaranteed error bounds, and do not establish physical validity. The automatic structured refinement helper extends supports only on complete outer edges with uniform prescribed values; partial/interior supports remain nodal and varying values are not interpolated.`
  };
}
