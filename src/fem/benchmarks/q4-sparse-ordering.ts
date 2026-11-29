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
  scenario: "affine-patch" | "cantilever";
  divisions: number;
  nodes: number;
  elements: number;
  totalDofs: number;
  freeDofs: number;
  natural: {
    elapsedMs: number;
    minElapsedMs: number;
    maxElapsedMs: number;
    timingSamples: number;
    factorNonzeros: number;
    fillInNonzeros: number;
    relativeResidual: number;
    freeDofResidual: number;
    forceBalance: number;
    maximumDisplacement: number;
  };
  rcm: Q4OrderingBenchmarkRow["natural"];
  minimumDegree: Q4OrderingBenchmarkRow["natural"];
  maximumDisplacementDifference: number;
  maximumReactionDifference: number;
};

function createStructuredMesh(divisions: number): Pick<PlaneStressQ4Model, "nodes" | "elements" | "materials"> {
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
  return { nodes, elements, materials: [{ id: "benchmark-material", E, nu, thickness }] };
}

function createBenchmarkModel(
  divisions: number,
  scenario: Q4OrderingBenchmarkRow["scenario"]
): PlaneStressQ4Model {
  const mesh = createStructuredMesh(divisions);
  if (scenario === "affine-patch") {
    const boundary = mesh.nodes.filter(node =>
      node.x === 0 || node.x === 2 || node.y === 0 || node.y === 1
    );
    return {
      ...mesh,
      loads: [],
      supports: boundary.map(node => ({ node: node.id, ...affine(node.x, node.y) }))
    };
  }

  const leftBoundary = mesh.nodes.filter(node => node.x === 0);
  const rightElements = mesh.elements.filter(element =>
    element.nodes[1].startsWith(`N${divisions}_`)
    && element.nodes[2].startsWith(`N${divisions}_`)
  );
  return {
    ...mesh,
    loads: [],
    supports: leftBoundary.map(node => ({ node: node.id, ux: 0, uy: 0 })),
    edgeTractions: rightElements.map(element => ({
      id: `right-traction-${element.id}`,
      element: element.id,
      edge: 1,
      tx: 1e6,
      ty: 0
    }))
  };
}

function elapsedSolve(
  model: PlaneStressQ4Model,
  ordering: "natural" | "rcm" | "minimum-degree",
  repetitions: number
) {
  const elapsed: number[] = [];
  let result: ReturnType<typeof solveQ4_2DSparse> | undefined;
  const solve = () => solveQ4_2DSparse(model, "plane-stress", { linearSolver: "sparse-direct", ordering });
  // Warm up the code path once; exclude this run from the reported samples.
  result = solve();
  for (let sample = 0; sample < repetitions; sample++) {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    result = solve();
    elapsed.push((typeof performance !== "undefined" ? performance.now() : Date.now()) - started);
  }
  if (!result || result.solver.method !== "sparse-direct-cholesky"
    || result.solver.ordering !== ordering
    || result.solver.factorNonzeros === undefined
    || result.solver.fillInNonzeros === undefined) {
    throw new Error("Q4 ordering benchmark did not receive complete sparse-direct diagnostics.");
  }
  const sorted = [...elapsed].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const medianElapsedMs = sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
  return {
    result,
    metrics: {
      elapsedMs: medianElapsedMs,
      minElapsedMs: sorted[0],
      maxElapsedMs: sorted[sorted.length - 1],
      timingSamples: repetitions,
      factorNonzeros: result.solver.factorNonzeros,
      fillInNonzeros: result.solver.fillInNonzeros,
      relativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance.resultant,
      maximumDisplacement: result.maxDisplacement
    }
  };
}

export function runQ4SparseOrderingBenchmark(
  divisions: number[] = [12, 16, 20],
  options: { repetitions?: number } = {}
): Q4OrderingBenchmarkRow[] {
  const repetitions = options.repetitions ?? 5;
  if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 20) {
    throw new Error("Q4 ordering benchmark repetitions must be an integer from 1 to 20.");
  }
  if (!divisions.length || divisions.some(value => !Number.isSafeInteger(value) || value < 2)
    || new Set(divisions).size !== divisions.length) {
    throw new Error("Q4 ordering benchmark requires unique integer mesh divisions of at least 2.");
  }
  return divisions.flatMap(count => (["affine-patch", "cantilever"] as const).map(scenario => {
    const model = createBenchmarkModel(count, scenario);
    const natural = elapsedSolve(model, "natural", repetitions);
    const rcm = elapsedSolve(model, "rcm", repetitions);
    const minimumDegree = elapsedSolve(model, "minimum-degree", repetitions);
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
      scenario,
      divisions: count,
      nodes: model.nodes.length,
      elements: model.elements.length,
      totalDofs: model.nodes.length * 2,
      freeDofs: model.nodes.length * 2 - model.supports.length * 2,
      natural: natural.metrics,
      rcm: rcm.metrics,
      minimumDegree: minimumDegree.metrics,
      maximumDisplacementDifference,
      maximumReactionDifference
    };
  }));
}
