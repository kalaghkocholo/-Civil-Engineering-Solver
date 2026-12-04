import type { PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { assessQ4ResourceBudget } from "../q4-resource-budget";

export type Q4ResourceScalingRow = {
  divisions: number;
  mesh: "regular" | "distorted";
  nodes: number;
  elements: number;
  totalDofs: number;
  freeDofs: number;
  estimatedWorkingSetBytes: number;
  configuredMemoryBudgetBytes: number;
  elapsedMs: number;
  timingSamplesMs: number[];
  medianElapsedMs: number;
  p95ElapsedMs: number;
  iterations: number;
  relativeResidual: number;
  maximumDisplacement: number;
  processHeapUsedBeforeBytes: number | null;
  processHeapUsedAfterBytes: number | null;
  processRssBeforeBytes: number | null;
  processRssAfterBytes: number | null;
  processHeapDeltaBytes: number | null;
  processRssDeltaBytes: number | null;
  memoryMeasurementScope: "node-process-wide-delta-not-solver-isolated" | "unavailable";
};

type NodeMemorySnapshot = { heapUsed: number; rss: number };
type NodeGlobal = typeof globalThis & {
  process?: { memoryUsage?: () => NodeMemorySnapshot };
};

function readNodeMemory(): NodeMemorySnapshot | null {
  const processLike = (globalThis as NodeGlobal).process;
  if (typeof processLike?.memoryUsage !== "function") return null;
  const usage = processLike.memoryUsage();
  return Number.isFinite(usage.heapUsed) && Number.isFinite(usage.rss) ? usage : null;
}

function createCantilever(divisions: number, distorted: boolean): PlaneStressQ4Model {
  if (!Number.isSafeInteger(divisions) || divisions < 8 || divisions % 2 !== 0) {
    throw new Error("Q4 resource scaling divisions must be an even integer of at least 8.");
  }
  const material = { id: "q4-resource-scaling-steel", E: 200e9, nu: 0.3, thickness: 0.01 };
  const id = (i: number, j: number) => "N" + i + "_" + j;
  const nodes: PlaneStressQ4Model["nodes"] = [];
  for (let j = 0; j <= divisions; j++) {
    for (let i = 0; i <= divisions; i++) {
      const x = 2 * i / divisions;
      const y = j / divisions;
      const isBoundary = i === 0 || i === divisions || j === 0 || j === divisions;
      const amplitude = distorted && !isBoundary ? 0.12 / divisions : 0;
      nodes.push({
        id: id(i, j),
        x: x + amplitude * Math.sin(Math.PI * x / 2) * Math.sin(Math.PI * y),
        y: y + amplitude * Math.sin(Math.PI * x / 2) * Math.sin(2 * Math.PI * y)
      });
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
  const supports = nodes.filter(node => node.id.startsWith("N0_"))
    .map(node => ({ node: node.id, ux: 0, uy: 0 }));
  const edgeTractions = elements.filter(element => {
    const rightBottom = element.nodes[1] === id(divisions, Number(element.nodes[1].split("_")[1]));
    const rightTop = element.nodes[2] === id(divisions, Number(element.nodes[2].split("_")[1]));
    return rightBottom && rightTop;
  }).map(element => ({
    id: "right-load-" + element.id, element: element.id, edge: 1 as const, tx: 1e6, ty: 0
  }));
  return { nodes, elements, materials: [material], loads: [], supports, edgeTractions };
}

function measure(divisions: number, distorted: boolean): Q4ResourceScalingRow {
  const model = createCantilever(divisions, distorted);
  const assessment = assessQ4ResourceBudget(model, "sparse-pcg");
  if (assessment.status !== "within-budget") {
    throw new Error(
      "Q4 resource scaling benchmark mesh " + divisions + " was rejected by preflight: " + assessment.status
    );
  }
  const solve = () => solveQ4_2DSparse(model, "plane-stress", {
    linearSolver: "pcg", preconditioner: "ichol0", tolerance: 1e-10, maxIterations: 50_000
  });
  solve(); // warm-up to reduce one-time initialization effects
  const before = readNodeMemory();
  const timingSamplesMs: number[] = [];
  let result = solve();
  for (let sample = 0; sample < 5; sample++) {
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    result = solve();
    timingSamplesMs.push((typeof performance !== "undefined" ? performance.now() : Date.now()) - start);
  }
  const after = readNodeMemory();
  const sortedTimings = [...timingSamplesMs].sort((a, b) => a - b);
  const medianElapsedMs = sortedTimings[Math.floor(sortedTimings.length / 2)];
  const p95ElapsedMs = sortedTimings[Math.ceil(0.95 * sortedTimings.length) - 1];
  const elapsedMs = medianElapsedMs;
  if (result.solver.method !== "incomplete-cholesky-zero-fill-pcg"
    || !Number.isFinite(result.solver.relativeResidual)
    || result.solver.relativeResidual > 1e-8
    || result.solver.iterations < 1) {
    throw new Error("Q4 resource scaling benchmark did not produce a converged IC(0)-PCG solution.");
  }
  const freeDofs = assessment.freeDofUpperBound;
  return {
    divisions, mesh: distorted ? "distorted" : "regular",
    nodes: model.nodes.length, elements: model.elements.length,
    totalDofs: assessment.totalDofs, freeDofs,
    estimatedWorkingSetBytes: assessment.estimatedWorkingSetBytes,
    configuredMemoryBudgetBytes: assessment.configuredMemoryBudgetBytes,
    elapsedMs, timingSamplesMs, medianElapsedMs, p95ElapsedMs, iterations: result.solver.iterations,
    relativeResidual: result.solver.relativeResidual,
    maximumDisplacement: result.maxDisplacement,
    processHeapUsedBeforeBytes: before?.heapUsed ?? null,
    processHeapUsedAfterBytes: after?.heapUsed ?? null,
    processRssBeforeBytes: before?.rss ?? null,
    processRssAfterBytes: after?.rss ?? null,
    processHeapDeltaBytes: before && after ? after.heapUsed - before.heapUsed : null,
    processRssDeltaBytes: before && after ? after.rss - before.rss : null,
    memoryMeasurementScope: before && after
      ? "node-process-wide-delta-not-solver-isolated" : "unavailable"
  };
}

/**
 * Empirical scaling study for TypeScript Q4 IC(0)-PCG. Five timed solves follow
 * a warm-up; median and nearest-rank P95 are reported. Process memory deltas
 * are process-wide and must not be interpreted as isolated solver peak memory.
 */
export function runQ4ResourceScalingStudy(
  divisions: number[] = [16, 24, 32, 40, 48, 56, 64]
): Q4ResourceScalingRow[] {
  if (!divisions.length || divisions.some(value => !Number.isSafeInteger(value) || value < 8 || value % 2 !== 0)
    || new Set(divisions).size !== divisions.length) {
    throw new Error("Q4 resource scaling study requires unique even mesh divisions of at least 8.");
  }
  return divisions.flatMap(count => [
    measure(count, false),
    measure(count, true)
  ]);
}
