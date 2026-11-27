import type { PlaneStressCSTModel } from "../domain/model";
import { solveCST2D } from "./plane-stress-cst";
import { solveCST2DSparse } from "./plane-stress-cst-sparse";
import { runKirschConvergenceStudy, generatePlateWithCircularHole, evaluateKirschBenchmark, type PlateHoleBenchmarkOptions } from "./benchmarks/plate-hole";

type SolverMethod = "dense" | "sparse";
type Formulation = "plane-stress" | "plane-strain";
type WorkerTask =
  | { task: "solve"; model: PlaneStressCSTModel; method: SolverMethod; formulation: Formulation }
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
        ? solveCST2D(request.model, request.formulation)
        : solveCST2DSparse(request.model, request.formulation);
    } else if (request.task === "kirsch-study") {
      data = runKirschConvergenceStudy();
    } else {
      const generated = generatePlateWithCircularHole(request.options);
      const result = request.method === "dense"
        ? solveCST2D(generated.model, "plane-stress")
        : solveCST2DSparse(generated.model, "plane-stress");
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
