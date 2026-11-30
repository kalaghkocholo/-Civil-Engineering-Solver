/**
 * Dense linear-static solver for four-node bilinear quadrilateral continuum meshes.
 * SI units: m, Pa, m thickness, N nodal loads, N/m² edge traction, N/m³ body force.
 * Element stresses and strains are retained at the four 2x2 Gauss integration points.
 */
import type { Node2D, PlaneStressQ4Model, PlaneStressMaterial2D } from "../domain/model";
import { computePlanarMomentBalance } from "./equilibrium";
import { computeQ4ElementMatrices, q4ShapeFunctions, recoverQ4ElementState, type Q4ElementMatrices, type Q4ElementState } from "./q4-element";
import { computeQ4PianSumiharaElementMatrices, recoverQ4PianSumiharaElementState, type Q4PianSumiharaElementMatrices } from "./q4-pian-sumihara";
import { computeQ4EAS5ElementMatrices, recoverQ4EAS5ElementState, type Q4EAS5ElementMatrices } from "./q4-eas5";
import { evaluateQ4ElementQuality, summarizeQ4MeshQuality, type Q4ElementQuality, type Q4MeshQuality } from "./q4-mesh-quality";
import type { CSTFormulation } from "./plane-stress-cst";
import type { Q4HangingNodeConstraint } from "./q4-hanging-node";
import { assessQ4Formulation, type Q4FormulationBehavior, type Q4FormulationSelection } from "./q4-formulation-advisor";
import { assessQ4SolutionEquilibrium, type Q4EquilibriumDiagnostics } from "./q4-solution-diagnostics";

export const MAX_Q4_DENSE_DOF = 300;
export type Q4ElementFormulation = "standard" | "pian-sumihara" | "eas5";
type Matrix = number[][];

export type Q4DofAccounting = {
  /** Two displacement components for every mesh node, before constraints. */
  nodalDofs: number;
  /** Slave displacement components eliminated by the Q4 hanging-node MPC transformation. */
  mpcDependentDofs: number;
  /** Algebraically independent displacement components after MPC elimination. */
  independentDofs: number;
  /** Independent displacement components fixed by prescribed supports. */
  dirichletConstrainedDofs: number;
  /** Dimension of the final free reduced stiffness system actually solved. */
  solverDofs: number;
};

export type PlaneStressQ4Result = {
  dofAccounting: Q4DofAccounting;
  elementFormulation: Q4ElementFormulation;
  displacement: Record<string, { ux: number; uy: number }>;
  reactions: Record<string, { rx: number; ry: number }>;
  elements: Record<string, Q4ElementState>;
  maxDisplacement: number;
  freeDofResidual: number;
  forceBalance: { x: number; y: number; resultant: number };
  momentBalance: { appliedMoment: number; nodalResidualMoment: number; residual: number };
  meshQuality: Q4MeshQuality;
  formulationSelection?: Q4FormulationSelection;
  solutionDiagnostics: Q4EquilibriumDiagnostics;
};

function solveDense(matrix: Matrix, rhs: number[]): number[] {
  const n = rhs.length;
  if (n === 0) return [];
  if (matrix.length !== n || matrix.some(row => row.length !== n)) throw new Error("Reduced Q4 stiffness matrix must be square.");
  const a = matrix.map((row, i) => [...row, rhs[i]]);
  const scales = a.map(row => Math.max(...row.slice(0, n).map(Math.abs)));
  if (scales.some(value => !Number.isFinite(value) || value === 0)) throw new Error("Singular Q4 stiffness matrix: a free DOF has no stiffness.");
  for (let col = 0; col < n; col++) {
    let pivot = col, best = Math.abs(a[col][col]) / scales[col];
    for (let row = col + 1; row < n; row++) {
      const ratio = Math.abs(a[row][col]) / scales[row];
      if (ratio > best) { best = ratio; pivot = row; }
    }
    if (best <= 1e-12) throw new Error("Singular or ill-conditioned Q4 stiffness matrix; check supports, connectivity and mesh stability.");
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [scales[col], scales[pivot]] = [scales[pivot], scales[col]];
    const diagonal = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= diagonal;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) a[row][j] -= factor * a[col][j];
    }
  }
  const solution = a.map(row => row[n]);
  if (solution.some(value => !Number.isFinite(value))) throw new Error("Q4 linear system produced a non-finite solution.");
  return solution;
}

export function solveQ4_2D(
  model: PlaneStressQ4Model,
  formulation: CSTFormulation = "plane-stress",
  hangingNodeConstraints: Q4HangingNodeConstraint[] = [],
  options: { elementFormulation?: Q4ElementFormulation | "auto"; formulationBehavior?: Q4FormulationBehavior } = {}
): PlaneStressQ4Result {
  if (formulation !== "plane-stress" && formulation !== "plane-strain") throw new Error("Unsupported Q4 formulation.");
  const requestedFormulation = options.elementFormulation ?? "standard";
  if (requestedFormulation !== "standard" && requestedFormulation !== "pian-sumihara"
    && requestedFormulation !== "eas5" && requestedFormulation !== "auto") {
    throw new Error("Unsupported Q4 element formulation.");
  }
  const formulationSelection = requestedFormulation === "auto"
    ? assessQ4Formulation(model, formulation, { behavior: options.formulationBehavior })
    : undefined;
  const elementFormulation = formulationSelection?.selectedFormulation ?? requestedFormulation as Q4ElementFormulation;
  if (!model.nodes.length || !model.elements.length) throw new Error("Q4 model requires at least one node and one element.");
  const dofCount = 2 * model.nodes.length;
  if (dofCount > MAX_Q4_DENSE_DOF) throw new Error(`Dense Q4 solver limit exceeded: ${dofCount} DOFs supplied; maximum is ${MAX_Q4_DENSE_DOF}. A sparse solver is required for larger models.`);

  const nodeDof = new Map<string, number>();
  model.nodes.forEach((node, index) => {
    if (!node.id.trim() || nodeDof.has(node.id)) throw new Error("Q4 node IDs must be non-empty and unique.");
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) throw new Error(`Node ${node.id} has non-finite coordinates.`);
    nodeDof.set(node.id, 2 * index);
  });
  const materials = new Map<string, PlaneStressMaterial2D>();
  for (const material of model.materials) {
    if (!material.id.trim() || materials.has(material.id)) throw new Error("Q4 material IDs must be non-empty and unique.");
    if (!Number.isFinite(material.E) || material.E <= 0 || !Number.isFinite(material.nu)
      || material.nu <= -1 || material.nu >= 0.5 || !Number.isFinite(material.thickness) || material.thickness <= 0) {
      throw new Error(`Material ${material.id} requires E > 0, thickness > 0 and -1 < nu < 0.5.`);
    }
    materials.set(material.id, material);
  }

  const K = Array.from({ length: dofCount }, () => Array(dofCount).fill(0) as number[]);
  const F = Array(dofCount).fill(0) as number[];
  const elementData = new Map<string, { dofs: number[]; matrices: Q4ElementMatrices | Q4PianSumiharaElementMatrices | Q4EAS5ElementMatrices; nodes: [Node2D, Node2D, Node2D, Node2D]; material: PlaneStressMaterial2D }>();
  const elementById = new Map<string, PlaneStressQ4Model["elements"][number]>();
  const qualityRecords: Q4ElementQuality[] = [];
  for (const element of model.elements) {
    if (!element.id.trim() || elementById.has(element.id)) throw new Error("Q4 element IDs must be non-empty and unique.");
    if (new Set(element.nodes).size !== 4) throw new Error(`Q4 element ${element.id} must reference four distinct nodes.`);
    const material = materials.get(element.material);
    if (!material) throw new Error(`Q4 element ${element.id} references missing material ${element.material}.`);
    const dofs = element.nodes.flatMap(id => {
      const start = nodeDof.get(id);
      if (start === undefined) throw new Error(`Q4 element ${element.id} references missing node ${id}.`);
      return [start, start + 1];
    });
    const nodes = element.nodes.map(id => model.nodes[nodeDof.get(id)! / 2]) as [Node2D, Node2D, Node2D, Node2D];
    qualityRecords.push(evaluateQ4ElementQuality(element.id, nodes));
    const matrices = elementFormulation === "pian-sumihara"
      ? computeQ4PianSumiharaElementMatrices(nodes, material, formulation)
      : elementFormulation === "eas5"
        ? computeQ4EAS5ElementMatrices(nodes, material, formulation)
        : computeQ4ElementMatrices(nodes, material, formulation);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      K[dofs[i]][dofs[j]] += matrices.stiffness[i][j];
      if (!Number.isFinite(K[dofs[i]][dofs[j]])) throw new Error("Assembled Q4 stiffness matrix contains non-finite values.");
    }
    elementData.set(element.id, { dofs, matrices, nodes, material });
    elementById.set(element.id, element);
  }

  let tractionX = 0, tractionY = 0, bodyX = 0, bodyY = 0;
  const tractionIds = new Set<string>();
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
  for (const traction of model.edgeTractions ?? []) {
    if (!traction.id.trim() || tractionIds.has(traction.id)) throw new Error("Q4 edge-traction IDs must be non-empty and unique.");
    tractionIds.add(traction.id);
    if (!Number.isInteger(traction.edge) || traction.edge < 0 || traction.edge > 3
      || !Number.isFinite(traction.tx) || !Number.isFinite(traction.ty)) throw new Error(`Edge traction ${traction.id} has invalid data.`);
    const element = elementById.get(traction.element);
    if (!element) throw new Error(`Edge traction ${traction.id} references missing element ${traction.element}.`);
    const [ia, ib] = edgePairs[traction.edge];
    const a = model.nodes[nodeDof.get(element.nodes[ia])! / 2], b = model.nodes[nodeDof.get(element.nodes[ib])! / 2];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 0) || !Number.isFinite(length)) throw new Error(`Edge traction ${traction.id} is applied to a zero-length edge.`);
    const scale = length * materials.get(element.material)!.thickness / 2;
    const da = nodeDof.get(a.id)!, db = nodeDof.get(b.id)!;
    F[da] += scale * traction.tx; F[da + 1] += scale * traction.ty;
    F[db] += scale * traction.tx; F[db + 1] += scale * traction.ty;
    tractionX += length * materials.get(element.material)!.thickness * traction.tx;
    tractionY += length * materials.get(element.material)!.thickness * traction.ty;
  }

  const bodyIds = new Set<string>();
  for (const force of model.bodyForces ?? []) {
    if (!force.id.trim() || bodyIds.has(force.id)) throw new Error("Q4 body-force IDs must be non-empty and unique.");
    bodyIds.add(force.id);
    if (!Number.isFinite(force.bx) || !Number.isFinite(force.by)) throw new Error(`Body force ${force.id} has non-finite density components.`);
    const element = elementById.get(force.element);
    if (!element) throw new Error(`Body force ${force.id} references missing element ${force.element}.`);
    const data = elementData.get(element.id)!;
    for (const point of data.matrices.integrationPoints) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const scale = point.determinantJ * data.material.thickness;
      for (let i = 0; i < 4; i++) {
        const dof = nodeDof.get(element.nodes[i])!;
        F[dof] += shape[i] * force.bx * scale;
        F[dof + 1] += shape[i] * force.by * scale;
      }
    }
    bodyX += data.matrices.area * data.material.thickness * force.bx;
    bodyY += data.matrices.area * data.material.thickness * force.by;
  }

  for (const load of model.loads) {
    const dof = nodeDof.get(load.node);
    if (dof === undefined) throw new Error(`Load references missing node ${load.node}.`);
    if (!Number.isFinite(load.fx) || !Number.isFinite(load.fy)) throw new Error("Nodal loads must be finite.");
    F[dof] += load.fx; F[dof + 1] += load.fy;
  }
  if (F.some(value => !Number.isFinite(value))) throw new Error("Assembled Q4 load vector contains non-finite values.");
  const prescribed = new Map<number, number>(), supportNodes = new Set<string>();
  for (const support of model.supports) {
    const dof = nodeDof.get(support.node);
    if (dof === undefined) throw new Error(`Support references missing node ${support.node}.`);
    if (supportNodes.has(support.node)) throw new Error(`Duplicate support definition for node ${support.node}.`);
    supportNodes.add(support.node);
    for (const [offset, value] of [[0, support.ux], [1, support.uy]] as const) {
      if (value !== null) {
        if (!Number.isFinite(value)) throw new Error("Prescribed support displacements must be finite or null.");
        prescribed.set(dof + offset, value);
      }
    }
  }
  // Eliminate hanging-node slave DOFs through an exact linear transformation.
  // Slave components are recursively expanded to independent coarse-edge DOFs.
  const slaveExpressions = new Map<number, { masterDofs: [number, number]; weights: [number, number]; offset: number }>();
  for (const constraint of hangingNodeConstraints) {
    if (constraint.offsets !== undefined && (!Array.isArray(constraint.offsets) || constraint.offsets.length !== 2
      || constraint.offsets.some(value => !Number.isFinite(value)))) {
      throw new Error("Q4 hanging-node MPC offsets must be a finite [ux, uy] pair.");
    }
    if (!constraint.slaveNodeId || !Array.isArray(constraint.masterNodeIds) || constraint.masterNodeIds.length !== 2
      || constraint.masterNodeIds[0] === constraint.masterNodeIds[1]
      || !Array.isArray(constraint.weights) || constraint.weights.length !== 2
      || constraint.weights.some(weight => !Number.isFinite(weight) || weight <= 0 || weight >= 1)
      || !Number.isFinite(constraint.x) || !Number.isFinite(constraint.y)
      || (constraint.offsets !== undefined && (!Array.isArray(constraint.offsets) || constraint.offsets.length !== 2))
      || Math.abs(constraint.weights[0] + constraint.weights[1] - 1) > 1e-12
      || !Array.isArray(constraint.dofs) || constraint.dofs.length !== 2
      || constraint.dofs[0] !== "ux" || constraint.dofs[1] !== "uy") {
      throw new Error("Q4 hanging-node MPC contains invalid interpolation data.");
    }
    const slaveStart = nodeDof.get(constraint.slaveNodeId);
    const masterA = nodeDof.get(constraint.masterNodeIds[0]);
    const masterB = nodeDof.get(constraint.masterNodeIds[1]);
    if (slaveStart === undefined || masterA === undefined || masterB === undefined) {
      throw new Error("Q4 hanging-node MPC references a missing slave or master node.");
    }
    if (constraint.masterNodeIds.includes(constraint.slaveNodeId)) {
      throw new Error("Q4 hanging-node MPC contains a self-reference.");
    }
    const slaveNode = model.nodes[slaveStart / 2];
    const masterNodeA = model.nodes[masterA / 2];
    const masterNodeB = model.nodes[masterB / 2];
    const [weightA, weightB] = constraint.weights;
    const expectedX = weightA * masterNodeA.x + weightB * masterNodeB.x;
    const expectedY = weightA * masterNodeA.y + weightB * masterNodeB.y;
    const edgeLength = Math.hypot(masterNodeB.x - masterNodeA.x, masterNodeB.y - masterNodeA.y);
    const geometryTolerance = Math.max(1, edgeLength) * 1e-9;
    if (!(edgeLength > 0) || !Number.isFinite(edgeLength)
      || Math.hypot(slaveNode.x - constraint.x, slaveNode.y - constraint.y) > geometryTolerance
      || Math.hypot(slaveNode.x - expectedX, slaveNode.y - expectedY) > geometryTolerance) {
      throw new Error("Q4 hanging-node MPC interpolation does not match the slave and master node geometry.");
    }
    for (let offsetIndex = 0; offsetIndex < 2; offsetIndex++) {
      const slaveDof = slaveStart + offsetIndex;
      const masterDofs: [number, number] = [masterA + offsetIndex, masterB + offsetIndex];
      if (masterDofs.includes(slaveDof) || slaveExpressions.has(slaveDof)) {
        throw new Error("Q4 hanging-node MPC contains a self-reference or duplicate slave DOF.");
      }
      const offset = constraint.offsets?.[offsetIndex];
      if (offset !== undefined && !Number.isFinite(offset)) throw new Error("Q4 hanging-node MPC offsets must be finite.");
      slaveExpressions.set(slaveDof, { masterDofs, weights: [...constraint.weights], offset: offset ?? 0 });
    }
  }
  const independentDofs = Array.from({ length: dofCount }, (_, i) => i).filter(i => !slaveExpressions.has(i));
  const independentIndex = new Map(independentDofs.map((dof, index) => [dof, index]));
  type TransformTerm = { index: number; weight: number };
  const expansionCache = new Map<number, { terms: TransformTerm[]; offset: number }>();
  const resolving = new Set<number>();
  const expandToIndependent = (dof: number): { terms: TransformTerm[]; offset: number } => {
    const cached = expansionCache.get(dof);
    if (cached) return cached;
    const expression = slaveExpressions.get(dof);
    if (!expression) {
      const index = independentIndex.get(dof);
      if (index === undefined) throw new Error("Q4 MPC expansion could not map a master DOF to the independent system.");
      const result = { terms: [{ index, weight: 1 }], offset: 0 };
      expansionCache.set(dof, result);
      return result;
    }
    if (resolving.has(dof)) {
      throw new Error("Cyclic Q4 hanging-node MPC constraints are invalid.");
    }
    resolving.add(dof);
    const combined = new Map<number, number>();
    let affineOffset = expression.offset;
    for (let master = 0; master < 2; master++) {
      const expandedMaster = expandToIndependent(expression.masterDofs[master]);
      affineOffset += expression.weights[master] * expandedMaster.offset;
      for (const term of expandedMaster.terms) {
        combined.set(term.index, (combined.get(term.index) ?? 0) + expression.weights[master] * term.weight);
      }
    }
    resolving.delete(dof);
    const terms = [...combined]
      .filter(([, weight]) => Math.abs(weight) > 1e-15)
      .map(([index, weight]) => ({ index, weight }));
    if (terms.length === 0 || terms.some(term => !Number.isFinite(term.weight)) || !Number.isFinite(affineOffset)) {
      throw new Error("Q4 hanging-node MPC expansion produced invalid independent weights.");
    }
    const result = { terms, offset: affineOffset };
    expansionCache.set(dof, result);
    return result;
  };
  const expandedTransformation = Array.from({ length: dofCount }, (_, dof) => expandToIndependent(dof));
  const transformation = expandedTransformation.map(entry => entry.terms);
  const affineOffset = expandedTransformation.map(entry => entry.offset);

  // A prescribed slave is admissible only if every independent master in its
  // recursively expanded expression is prescribed and the value is consistent.
  for (const [slaveDof, actual] of [...prescribed]) {
    if (!slaveExpressions.has(slaveDof)) continue;
    const terms = transformation[slaveDof];
    const masterValues = terms.map(term => prescribed.get(independentDofs[term.index]));
    if (masterValues.some(value => value === undefined)) {
      throw new Error("A prescribed hanging-node displacement requires all independent master DOFs to be prescribed consistently.");
    }
    const expected = affineOffset[slaveDof] + terms.reduce((sum, term, index) => sum + term.weight * masterValues[index]!, 0);
    if (Math.abs(actual - expected) > 1e-10 * Math.max(1, Math.abs(actual), Math.abs(expected))) {
      throw new Error("Prescribed hanging-node displacement conflicts with its MPC interpolation.");
    }
    prescribed.delete(slaveDof);
  }
  const reducedSize = independentDofs.length;
  const transformedK = Array.from({ length: reducedSize }, () => Array(reducedSize).fill(0) as number[]);
  const transformedF = Array(reducedSize).fill(0) as number[];
  const effectiveForce = F.map((value, row) => value - K[row].reduce((sum, coefficient, column) => sum + coefficient * affineOffset[column], 0));
  for (let row = 0; row < dofCount; row++) {
    for (const rowTerm of transformation[row]) {
      transformedF[rowTerm.index] += rowTerm.weight * effectiveForce[row];
      for (let col = 0; col < dofCount; col++) {
        const stiffness = K[row][col];
        if (stiffness === 0) continue;
        for (const colTerm of transformation[col]) {
          transformedK[rowTerm.index][colTerm.index] += rowTerm.weight * stiffness * colTerm.weight;
        }
      }
    }
  }
  const fixedIndependent = new Map<number, number>();
  for (const [dof, value] of prescribed) {
    const index = independentIndex.get(dof);
    if (index === undefined) throw new Error("Q4 prescribed DOF could not be mapped to an independent degree of freedom.");
    fixedIndependent.set(index, value);
  }
  const freeIndependent = Array.from({ length: reducedSize }, (_, index) => index).filter(index => !fixedIndependent.has(index));
  const fixedIndices = [...fixedIndependent.keys()];
  const rhs = freeIndependent.map(row => transformedF[row]
    - fixedIndices.reduce((sum, col) => sum + transformedK[row][col] * fixedIndependent.get(col)!, 0));
  const reduced = freeIndependent.map(row => freeIndependent.map(col => transformedK[row][col]));
  const freeU = solveDense(reduced, rhs);
  const independentU = Array(reducedSize).fill(0) as number[];
  fixedIndependent.forEach((value, index) => { independentU[index] = value; });
  freeIndependent.forEach((index, position) => { independentU[index] = freeU[position]; });
  const displacement = transformation.map((terms, dof) => affineOffset[dof] + terms.reduce((sum, term) => sum + term.weight * independentU[term.index], 0));
  const internal = K.map(row => row.reduce((sum, value, col) => sum + value * displacement[col], 0));
  const residual = internal.map((value, index) => value - F[index]);
  if (residual.some(value => !Number.isFinite(value))) throw new Error("Q4 equilibrium residual contains non-finite values.");
  const projectedResidual = Array(reducedSize).fill(0) as number[];
  for (let dof = 0; dof < dofCount; dof++) {
    for (const term of transformation[dof]) projectedResidual[term.index] += term.weight * residual[dof];
  }
  const displacementByNode: PlaneStressQ4Result["displacement"] = {};
  const reactions: PlaneStressQ4Result["reactions"] = {};
  model.nodes.forEach((node, index) => {
    const dof = 2 * index;
    displacementByNode[node.id] = { ux: displacement[dof], uy: displacement[dof + 1] };
    // With MPCs, slave residuals contribute to generalized reactions at
    // prescribed independent masters through T^T r, not raw nodal residuals.
    const xIndependent = prescribed.has(dof) ? independentIndex.get(dof) : undefined;
    const yIndependent = prescribed.has(dof + 1) ? independentIndex.get(dof + 1) : undefined;
    if ((prescribed.has(dof) && xIndependent === undefined)
      || (prescribed.has(dof + 1) && yIndependent === undefined)) {
      throw new Error("Q4 prescribed reaction DOF could not be mapped to the independent system.");
    }
    reactions[node.id] = {
      rx: xIndependent === undefined ? 0 : projectedResidual[xIndependent],
      ry: yIndependent === undefined ? 0 : projectedResidual[yIndependent]
    };
  });
  const elements: PlaneStressQ4Result["elements"] = {};
  for (const element of model.elements) {
    const data = elementData.get(element.id)!;
    const ue = data.dofs.map(dof => displacement[dof]) as [number, number, number, number, number, number, number, number];
    elements[element.id] = "assumedStress" in data.matrices
      ? { area: data.matrices.area, integrationPoints: recoverQ4PianSumiharaElementState(data.matrices, ue, data.material, formulation) }
      : "internalH" in data.matrices
        ? recoverQ4EAS5ElementState(data.matrices, ue, data.material, formulation)
        : recoverQ4ElementState(data.matrices, ue, data.material, formulation);
  }
  const appliedX = model.loads.reduce((sum, load) => sum + load.fx, 0) + tractionX + bodyX;
  const appliedY = model.loads.reduce((sum, load) => sum + load.fy, 0) + tractionY + bodyY;
  const reactionX = Object.values(reactions).reduce((sum, value) => sum + value.rx, 0);
  const reactionY = Object.values(reactions).reduce((sum, value) => sum + value.ry, 0);
  const balanceX = reactionX + appliedX, balanceY = reactionY + appliedY;
  const momentBalance = computePlanarMomentBalance(model.nodes, F, residual);
  const result = {
    elementFormulation,
    dofAccounting: {
      nodalDofs: dofCount,
      mpcDependentDofs: dofCount - independentDofs.length,
      independentDofs: independentDofs.length,
      dirichletConstrainedDofs: fixedIndependent.size,
      solverDofs: freeIndependent.length
    },
    displacement: displacementByNode, reactions, elements,
    maxDisplacement: Math.max(0, ...Object.values(displacementByNode).map(value => Math.hypot(value.ux, value.uy))),
    freeDofResidual: Math.hypot(...freeIndependent.map(index => projectedResidual[index])),
    forceBalance: { x: balanceX, y: balanceY, resultant: Math.hypot(balanceX, balanceY) },
    momentBalance,
    meshQuality: summarizeQ4MeshQuality(qualityRecords),
    ...(formulationSelection ? { formulationSelection } : {})
  };
  return { ...result, solutionDiagnostics: assessQ4SolutionEquilibrium(model, result) };
}

export const solvePlaneStressQ4 = (model: PlaneStressQ4Model) => solveQ4_2D(model, "plane-stress");
export const solvePlaneStrainQ4 = (model: PlaneStressQ4Model) => solveQ4_2D(model, "plane-strain");
