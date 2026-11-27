import type { PlaneStressCSTModel } from "../domain/model";
import { solvePlaneStressCST } from "./plane-stress-cst";
import { solvePlaneStressCSTSparse } from "./plane-stress-cst-sparse";
import { runKirschConvergenceStudy, generatePlateWithCircularHole, evaluateKirschBenchmark, type PlateHoleBenchmarkOptions } from "./benchmarks/plate-hole";

type SolverMethod = "dense" | "sparse";
type WorkerTask =
  | { task: "solve"; model: PlaneStressCSTModel; method: SolverMethod }
  | { task: "kirsch-study" }
  | { task: "kirsch-benchmark"; method: SolverMethod; options?: PlateHoleBenchmarkOptions };
type WorkerRequest = WorkerTask & { id: number };
type WorkerResponse = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    let data: unknown;
    if (request.task === "solve") {
      data = request.method === "dense"
        ? solvePlaneStressCST(request.model)
        : solvePlaneStressCSTSparse(request.model);
    } else if (request.task === "kirsch-study") {
      data = runKirschConvergenceStudy();
    } else {
      const generated = generatePlateWithCircularHole(request.options);
      const result = request.method === "dense"
        ? solvePlaneStressCST(generated.model)
        : solvePlaneStressCSTSparse(generated.model);
      const evaluation = evaluateKirschBenchmark(generated.model, result, generated.definition);
      data = { ...generated, result, evaluation };
    }
    workerScope.postMessage({ id: request.id, ok: true, data });
  } catch (cause) {
    workerScope.postMessage({
      id: request.id,
      ok: false,
      error: cause instanceof Error ? cause.message : "FEM worker failed."
    });
  }
};

export {};
