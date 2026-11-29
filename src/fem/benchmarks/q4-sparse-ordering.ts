import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

const E = 200e9;
const nu = 0.3;
const thickness = 0.01;
const affine = (x: number, y: number) => ({
  ux: 1e-4 * x + 1.5e-4 * y,
  uy: -2e-4 * y + 1.5e-4 * x
});

export type Q4OrderingBenchmarkRow = {
  divisions: number;
  nodes: number;
  elements: number;
  totalDofs: number;
  freeDofs: number;
  natural: {
    elapsedMs: number;
    factorNonzeros: number;
    fillInNonzeros: number;
    relativeResidual: number;
    freeDofResidual: number;
    forceBalance: number;
  };
  rcm: Q4OrderingBenchmarkRow["natural"];
  minimumDegree: Q4OrderingBenchmarkRow["natural"];
  maximumDisplacementDifference: number;
  maximumReactionDifference: number;
};

function createAffinePatch(divisions: number): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 2) {
    throw new Error("Q4 ordering benchmark divisions must be an integer of at least 2.");
  }
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      nodes.push({ id: `N${i}_${j}`, x: 2 * i / divisions, y: j / divisions });
    }
  }
  const nodeId = (i: number, j: number) => `N${i}_${j}`;
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let j = 0; j < divisions; j++) {
    for (let i = 0; i < divisions; i++) {
      elements.push({
        id: `Q${elements.length + 1}`,
        nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)],
        material: "benchmark-material"
      });
    }
  }
  const boundary = nodes.filter(node =>
    node.x === 0 || node.x === 2 || node.y === 0 || node.y === 1
  );
  return {
    nodes,
    elements,
    materials: [{ id: "benchmark-material", E, nu, thickness }],
    loads: [],
    supports: boundary.map(node => ({ node: node.id, ...affine(node.x, node.y) }))
  };
}

function elapsedSolve(model: PlaneStressQ4Model, ordering: "natural" | "rcm" | "minimum-degree") {
  const started = Date.now();
  const result = solveQ4_2DSparse(model, "plane-stress", {
    linearSolver: "sparse-direct",
    ordering
  });
  const elapsedMs = Date.now() - started;
  if (result.solver.method !== "sparse-direct-cholesky"
    || result.solver.ordering !== ordering
    || result.solver.factorNonzeros === undefined
    || result.solver.fillInNonzeros === undefined) {
    throw new Error("Q4 ordering benchmark did not receive complete sparse-direct diagnostics.");
  }
  return {
    result,
    metrics: {
      elapsedMs,
      factorNonzeros: result.solver.factorNonzeros,
      fillInNonzeros: result.solver.fillInNonzeros,
      relativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance.resultant
    }
  };
}

export function runQ4SparseOrderingBenchmark(
  divisions: number[] = [12, 16, 20]
): Q4OrderingBenchmarkRow[] {
  if (!divisions.length || divisions.some(value => !Number.isSafeInteger(value) || value < 2)
    || new Set(divisions).size !== divisions.length) {
    throw new Error("Q4 ordering benchmark requires unique integer mesh divisions of at least 2.");
  }
  return divisions.map(count => {
    const model = createAffinePatch(count);
    const natural = elapsedSolve(model, "natural");
    const rcm = elapsedSolve(model, "rcm");
    const minimumDegree = elapsedSolve(model, "minimum-degree");
    let maximumDisplacementDifference = 0;
    let maximumReactionDifference = 0;
    for (const node of model.nodes) {
      for (const candidate of [rcm, minimumDegree]) {
        maximumDisplacementDifference = Math.max(maximumDisplacementDifference,
          Math.abs(natural.result.displacement[node.id].ux - candidate.result.displacement[node.id].ux),
          Math.abs(natural.result.displacement[node.id].uy - candidate.result.displacement[node.id].uy));
        maximumReactionDifference = Math.max(maximumReactionDifference,
          Math.abs(natural.result.reactions[node.id].rx - candidate.result.reactions[node.id].rx),
          Math.abs(natural.result.reactions[node.id].ry - candidate.result.reactions[node.id].ry));
      }
    }
    return {
      divisions: count,
      nodes: model.nodes.length,
      elements: model.elements.length,
      totalDofs: model.nodes.length * 2,
      freeDofs: natural.result.solver.factorNonzeros === undefined
        ? 0
        : model.nodes.length * 2 - model.supports.length * 2,
      natural: natural.metrics,
      rcm: rcm.metrics,
      minimumDegree: minimumDegree.metrics,
      maximumDisplacementDifference,
      maximumReactionDifference
    };
  });
}
