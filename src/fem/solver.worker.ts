import type { PlaneStressCSTModel, PlaneStressQ4Model, PlaneStressMaterial2D } from "../domain/model";
import { solveCST2D, type CSTFormulation } from "./plane-stress-cst";
import { solveCST2DSparse } from "./plane-stress-cst-sparse";
import { solveQ4_2D, type Q4ElementFormulation } from "./plane-stress-q4";
import { solveQ4_2DSparse } from "./plane-stress-q4-sparse";
import { runKirschConvergenceStudy, generatePlateWithCircularHole, evaluateKirschBenchmark, type PlateHoleBenchmarkOptions } from "./benchmarks/plate-hole";
import { runQ4CantileverStudy } from "./benchmarks/q4-cantilever";
import { runQ8CantileverStudy } from "./benchmarks/q8-cantilever";
import { runQ4KirschConvergenceStudy, runQ4KirschStressRecoveryStudy, type Q4KirschOptions } from "./benchmarks/q4-kirsch";
import { runQ4MeshConvergenceStudy, type Q4ConvergenceLevelInput, type Q4ConvergenceOptions } from "./q4-mesh-convergence";
import { runKirschStressRecoveryStudy } from "./benchmarks/plate-hole";
import { createCivilSolverRegistry, executeSolverRequest } from "./solver-orchestrator";
import { assessSolverModelScope } from "./solver-contract";
import type { SolverRequest } from "./solver-contract";
import type { SolverEngineSelectionOptions } from "./solver-registry";
import { calibrateS235SpatialHoldout } from "./datasets/s235-calibration";
import type { S235DICImport } from "./datasets/s235-dic";
import { compareS235RawDIC } from "./datasets/s235-raw-validation";

type SolverMethod = "dense" | "sparse";
type Q4SolverMethod = SolverMethod | "sparse-direct";
type Q4SparseOrdering = "natural" | "rcm" | "minimum-degree";
type WorkerTask =
  | { task: "solve"; model: PlaneStressCSTModel; method: SolverMethod; formulation: CSTFormulation }
  | { task: "solve-q4"; model: PlaneStressQ4Model; method: Q4SolverMethod; formulation: CSTFormulation; ordering?: Q4SparseOrdering; elementFormulation?: Q4ElementFormulation }
  | { task: "solve-contract"; request: SolverRequest; options?: SolverEngineSelectionOptions }
  | { task: "assess-solver-scope"; model: unknown }
  | { task: "s235-spatial-calibration"; data: S235DICImport }
  | { task: "s235-raw-dic-comparison"; data: S235DICImport; displacement: Record<string, { ux: number; uy: number }>; material: PlaneStressMaterial2D; formulation: CSTFormulation }
  | { task: "kirsch-study" }
  | { task: "kirsch-benchmark"; method: SolverMethod; options?: PlateHoleBenchmarkOptions }
  | { task: "q4-cantilever-study" }
  | { task: "q8-cantilever-study" }
  | { task: "q4-kirsch-study"; options?: Omit<Q4KirschOptions, "circumferentialDivisions" | "radialDivisions"> }
  | { task: "cst-recovery-study" }
  | { task: "q4-recovery-study" }
  | { task: "q4-mesh-convergence-study"; levels: Q4ConvergenceLevelInput[]; options: Q4ConvergenceOptions };
type WorkerRequest = WorkerTask & { id: number };
type WorkerResponse = { id: number; ok: true; data: unknown } | { id: number; ok: false; error: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse) => void;
};

workerScope.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    let data: unknown;
    if (request.task === "s235-spatial-calibration") {
      data = calibrateS235SpatialHoldout(request.data);
    } else if (request.task === "s235-raw-dic-comparison") {
      data = compareS235RawDIC({
        nodes: request.data.nodes,
        elements: request.data.elements,
        material: request.material,
        displacement: request.displacement,
        points: request.data.rawMeasuredRegion,
        formulation: request.formulation
      });
    } else if (request.task === "assess-solver-scope") {
      data = assessSolverModelScope(request.model);
    } else if (request.task === "solve") {
      data = request.method === "dense"
        ? solveCST2D(request.model, request.formulation)
        : solveCST2DSparse(request.model, request.formulation);
    } else if (request.task === "solve-q4") {
      data = request.method === "dense"
        ? solveQ4_2D(request.model, request.formulation, [], { elementFormulation: request.elementFormulation ?? "standard" })
        : request.method === "sparse-direct"
          ? solveQ4_2DSparse(request.model, request.formulation, { linearSolver: "sparse-direct", ordering: request.ordering ?? "rcm", elementFormulation: request.elementFormulation ?? "standard" })
          : solveQ4_2DSparse(request.model, request.formulation, { elementFormulation: request.elementFormulation ?? "standard" });
    } else if (request.task === "kirsch-study") {
      data = runKirschConvergenceStudy();
    } else if (request.task === "kirsch-benchmark") {
      const generated = generatePlateWithCircularHole(request.options);
      const result = request.method === "dense"
        ? solveCST2D(generated.model, "plane-stress")
        : solveCST2DSparse(generated.model, "plane-stress");
      const evaluation = evaluateKirschBenchmark(generated.model, result, generated.definition);
      data = { ...generated, result, evaluation };
    } else if (request.task === "q4-cantilever-study") {
      data = runQ4CantileverStudy();
    } else if (request.task === "q8-cantilever-study") {
      data = runQ8CantileverStudy();
    } else if (request.task === "solve-contract") {
      data = await executeSolverRequest(
        createCivilSolverRegistry(),
        request.request,
        request.options
      );
    } else if (request.task === "q4-kirsch-study") {
      data = runQ4KirschConvergenceStudy(undefined, request.options);
    } else if (request.task === "q4-mesh-convergence-study") {
      data = runQ4MeshConvergenceStudy(request.levels, request.options);
    } else if (request.task === "cst-recovery-study") {
      data = runKirschStressRecoveryStudy();
    } else {
      data = runQ4KirschStressRecoveryStudy();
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
