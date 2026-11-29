import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

const material = { id: "benchmark-material", E: 200e9, nu: 0.3, thickness: 0.01 };

export type Q4SolverComparisonMetric = {
  elapsedMs: number;
  minElapsedMs: number;
  maxElapsedMs: number;
  timingSamples: number;
  iterations: number;
  relativeResidual: number;
  freeDofResidual: number;
  forceBalance: number;
  normalizedForceBalance: number;
  momentBalance: number;
  normalizedMomentBalance: number;
  maximumDisplacement: number;
  factorNonzeros: number | null;
  fillInNonzeros: number | null;
  preconditioner: string;
  preconditionerShift: number;
};

export type Q4SparseSolverComparisonRow = {
  scenario: "affine-patch" | "cantilever";
  divisions: number;
  nodes: number;
  elements: number;
  totalDofs: number;
  freeDofs: number;
  pcg: Q4SolverComparisonMetric;
  sparseDirect: Q4SolverComparisonMetric;
  maximumDisplacementDifference: number;
  maximumReactionDifference: number;
  qoiPcg: number;
  qoiSparseDirect: number;
  qoiRelativeDifference: number;
};

function createModel(divisions: number, scenario: Q4SparseSolverComparisonRow["scenario"]): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 2 || divisions % 2 !== 0) {
    throw new Error("Q4 solver comparison divisions must be an even integer of at least 2.");
  }
  const nodes: PlaneStressQ4Model["nodes"] = [];
  const id = (i: number, j: number) => "N" + i + "_" + j;
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      nodes.push({ id: id(i, j), x: 2 * i / divisions, y: j / divisions });
    }
  }
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) for (let i = 0; i < divisions; i++) {
    elements.push({
      id: "Q" + (elements.length + 1),
      nodes: [id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)],
      material: material.id
    });
  }
  if (scenario === "affine-patch") {
    const supports = nodes.filter(node => node.x === 0 || node.x === 2 || node.y === 0 || node.y === 1)
      .map(node => ({ node: node.id, ux: 1e-4 * node.x + 1.5e-4 * node.y, uy: -2e-4 * node.y + 1.5e-4 * node.x }));
    return { nodes, elements, materials: [material], loads: [], supports };
  }
  const supports = nodes.filter(node => node.x === 0).map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeElements = elements.filter(element =>
    element.nodes[1] === id(divisions, Number(element.nodes[1].split("_")[1]))
    && element.nodes[2] === id(divisions, Number(element.nodes[2].split("_")[1]))
  );
  return {
    nodes, elements, materials: [material], loads: [], supports,
    edgeTractions: edgeElements.map(element => ({
      id: "right-traction-" + element.id, element: element.id, edge: 1, tx: 1e6, ty: 0
    }))
  };
}

function measure(
  model: PlaneStressQ4Model,
  mode: "pcg" | "sparse-direct",
  repetitions: number
) {
  const solve = () => mode === "pcg"
    ? solveQ4_2DSparse(model, "plane-stress", {
      linearSolver: "pcg", preconditioner: "ichol0", tolerance: 1e-11, maxIterations: 50000
    })
    : solveQ4_2DSparse(model, "plane-stress", { linearSolver: "sparse-direct", ordering: "rcm" });
  let result = solve(); // warm-up
  const times: number[] = [];
  for (let i = 0; i < repetitions; i++) {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    result = solve();
    times.push((typeof performance !== "undefined" ? performance.now() : Date.now()) - start);
  }
  const sorted = [...times].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const elapsedMs = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  if (mode === "pcg" && result.solver.method !== "incomplete-cholesky-zero-fill-pcg") {
    throw new Error("PCG comparison did not use the requested IC(0) preconditioner.");
  }
  if (mode === "sparse-direct" && result.solver.method !== "sparse-direct-cholesky") {
    throw new Error("Sparse-direct comparison did not use Cholesky.");
  }
  const reactionScale = Object.values(result.reactions).reduce((sum, reaction) =>
    sum + Math.abs(reaction.rx) + Math.abs(reaction.ry), 0);
  const appliedNodalScale = (model.loads ?? []).reduce((sum, load) =>
    sum + Math.abs(load.fx) + Math.abs(load.fy), 0);
  const edgePairs = [[0, 1], [1, 2], [2, 3], [3, 0]] as const;
  const materialById = new Map(model.materials.map(value => [value.id, value]));
  const elementById = new Map(model.elements.map(value => [value.id, value]));
  const appliedTractionScale = (model.edgeTractions ?? []).reduce((sum, traction) => {
    const element = elementById.get(traction.element);
    if (!element) return sum;
    const [aLocal, bLocal] = edgePairs[traction.edge];
    const a = model.nodes.find(node => node.id === element.nodes[aLocal])!;
    const b = model.nodes.find(node => node.id === element.nodes[bLocal])!;
    const thickness = materialById.get(element.material)!.thickness;
    return sum + Math.hypot(traction.tx, traction.ty) * Math.hypot(b.x - a.x, b.y - a.y) * thickness;
  }, 0);
  const forceScale = Math.max(1, reactionScale + appliedNodalScale + appliedTractionScale);
  const appliedNodalMomentScale = (model.loads ?? []).reduce((sum, load) => {
    const node = model.nodes.find(value => value.id === load.node)!;
    return sum + Math.abs(node.x * load.fy - node.y * load.fx);
  }, 0);
  const appliedTractionMomentScale = (model.edgeTractions ?? []).reduce((sum, traction) => {
    const element = elementById.get(traction.element);
    if (!element) return sum;
    const [aLocal, bLocal] = edgePairs[traction.edge];
    const a = model.nodes.find(node => node.id === element.nodes[aLocal])!;
    const b = model.nodes.find(node => node.id === element.nodes[bLocal])!;
    const thickness = materialById.get(element.material)!.thickness;
    const halfLengthThickness = Math.hypot(b.x - a.x, b.y - a.y) * thickness / 2;
    const fx = traction.tx * halfLengthThickness, fy = traction.ty * halfLengthThickness;
    return sum + Math.abs(a.x * fy - a.y * fx) + Math.abs(b.x * fy - b.y * fx);
  }, 0);
  const reactionMomentScale = model.nodes.reduce((sum, node) => {
    const reaction = result.reactions[node.id];
    return sum + Math.abs(node.x * reaction.ry - node.y * reaction.rx);
  }, 0);
  // Normalize by the sum of absolute moment contributions, not the signed
  // resultant, which can be close to zero because large terms cancel.
  const momentScale = Math.max(1, appliedNodalMomentScale + appliedTractionMomentScale + reactionMomentScale);
  return {
    result,
    metric: {
      elapsedMs,
      minElapsedMs: sorted[0],
      maxElapsedMs: sorted[sorted.length - 1],
      timingSamples: repetitions,
      iterations: result.solver.iterations,
      relativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance.resultant,
      normalizedForceBalance: result.forceBalance.resultant / forceScale,
      momentBalance: Math.abs(result.momentBalance.residual),
      normalizedMomentBalance: Math.abs(result.momentBalance.residual) / momentScale,
      maximumDisplacement: result.maxDisplacement,
      factorNonzeros: result.solver.factorNonzeros ?? null,
      fillInNonzeros: result.solver.fillInNonzeros ?? null,
      preconditioner: result.solver.method,
      preconditionerShift: result.solver.preconditionerShift
    } satisfies Q4SolverComparisonMetric
  };
}

export function runQ4SparseSolverComparison(
  divisions: number[] = [12, 16, 20, 24, 28],
  options: { repetitions?: number } = {}
): Q4SparseSolverComparisonRow[] {
  const repetitions = options.repetitions ?? 5;
  if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 20) {
    throw new Error("Q4 solver comparison repetitions must be an integer from 1 to 20.");
  }
  if (!divisions.length || divisions.some(value => !Number.isSafeInteger(value) || value < 2 || value % 2 !== 0)
    || new Set(divisions).size !== divisions.length) {
    throw new Error("Q4 solver comparison requires unique even integer mesh divisions of at least 2.");
  }
  return divisions.flatMap(count => (["affine-patch", "cantilever"] as const).map(scenario => {
    const model = createModel(count, scenario);
    const pcg = measure(model, "pcg", repetitions);
    const sparseDirect = measure(model, "sparse-direct", repetitions);
    let maximumDisplacementDifference = 0, maximumReactionDifference = 0;
    for (const node of model.nodes) {
      maximumDisplacementDifference = Math.max(maximumDisplacementDifference,
        Math.abs(pcg.result.displacement[node.id].ux - sparseDirect.result.displacement[node.id].ux),
        Math.abs(pcg.result.displacement[node.id].uy - sparseDirect.result.displacement[node.id].uy));
      maximumReactionDifference = Math.max(maximumReactionDifference,
        Math.abs(pcg.result.reactions[node.id].rx - sparseDirect.result.reactions[node.id].rx),
        Math.abs(pcg.result.reactions[node.id].ry - sparseDirect.result.reactions[node.id].ry));
    }
    const qoiNode = scenario === "cantilever" ? "N" + count + "_" + (count / 2) : undefined;
    const qoiPcg = qoiNode ? pcg.result.displacement[qoiNode].ux : pcg.result.maxDisplacement;
    const qoiSparseDirect = qoiNode ? sparseDirect.result.displacement[qoiNode].ux : sparseDirect.result.maxDisplacement;
    const qoiRelativeDifference = Math.abs(qoiPcg - qoiSparseDirect) / Math.max(1e-14, Math.abs(qoiSparseDirect));
    return {
      scenario, divisions: count, nodes: model.nodes.length, elements: model.elements.length,
      totalDofs: model.nodes.length * 2,
      freeDofs: model.nodes.length * 2 - model.supports.reduce((sum, support) =>
        sum + Number(support.ux !== null) + Number(support.uy !== null), 0),
      pcg: pcg.metric, sparseDirect: sparseDirect.metric,
      maximumDisplacementDifference, maximumReactionDifference,
      qoiPcg, qoiSparseDirect, qoiRelativeDifference
    };
  }));
}
