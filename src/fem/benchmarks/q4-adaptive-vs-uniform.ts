import type { Node2D, PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import type { PlaneStressQ4Result } from "../plane-stress-q4";
import { solveQ4AdaptiveRefinementStep } from "../q4-adaptive-solve";
import { estimateQ4StressError } from "../q4-stress-error";
import { kirschPolarStress } from "./plate-hole";
import { generateQ4PlateWithCircularHole, type Q4KirschOptions } from "./q4-kirsch";

export type Q4AdaptiveVsUniformOptions = Omit<Q4KirschOptions,
  "circumferentialDivisions" | "radialDivisions" | "sampleCount"> & {
  baseCircumferentialDivisions?: number;
  baseRadialDivisions?: number;
  targetFraction?: number;
  sampleCount?: number;
};

export type Q4AdaptiveVsUniformRow = {
  strategy: "base" | "adaptive-one-cycle" | "uniform-2x";
  nodes: number;
  elements: number;
  dofs: number;
  refinedElementCount: number;
  maxDisplacement: number;
  rmsKirschHoopRelativeError: number;
  maximumKirschHoopRelativeError: number;
  meanGaussSamplingOffset: number;
  maximumGaussSamplingOffset: number;
  globalRecoveryErrorIndicator: number;
  freeDofResidual: number;
  forceBalanceRelative: number;
  elapsedMs: number;
  solver: "sparse-IC0-PCG" | "dense-direct";
};

export type Q4AdaptiveVsUniformStudy = {
  definition: {
    radius: number;
    halfWidth: number;
    sampleRadius: number;
    sampleCount: number;
    baseCircumferentialDivisions: number;
    baseRadialDivisions: number;
    uniformCircumferentialDivisions: number;
    uniformRadialDivisions: number;
    targetFraction: number;
    farFieldStress: number;
    youngsModulus: number;
    poissonRatio: number;
    thickness: number;
  };
  rows: Q4AdaptiveVsUniformRow[];
  adaptiveMarking: {
    requestedElementCount: number;
    selectedElementCount: number;
    selectedElementIds: string[];
    achievedIndicatorFraction: number;
  };
  note: string[];
};

type StressSample = {
  x: number; y: number; sx: number; sy: number; txy: number;
};

function sampleKirschError(
  model: PlaneStressQ4Model,
  result: { elements: Record<string, { integrationPoints: { xi: number; eta: number; stress: { sx: number; sy: number; txy: number } }[] }> },
  definition: { radius: number; farFieldStress: number; sampleRadius: number; sampleCount: number }
) {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const gauss: StressSample[] = [];
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (nodes.some(node => !node)) throw new Error("Adaptive comparison encountered a Q4 element with a missing node.");
    const vertices = nodes as [Node2D, Node2D, Node2D, Node2D];
    const state = result.elements[element.id];
    if (!state || state.integrationPoints.length !== 4) {
      throw new Error("Adaptive comparison requires four Gauss stress states for every Q4 element.");
    }
    for (const point of state.integrationPoints) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      gauss.push({
        x: shape.reduce((sum, value, index) => sum + value * vertices[index].x, 0),
        y: shape.reduce((sum, value, index) => sum + value * vertices[index].y, 0),
        sx: point.stress.sx, sy: point.stress.sy, txy: point.stress.txy
      });
    }
  }
  const errors: number[] = [];
  const offsets: number[] = [];
  for (let index = 0; index < definition.sampleCount; index++) {
    const angle = 2 * Math.PI * (index + 0.371) / definition.sampleCount;
    const tx = definition.sampleRadius * Math.cos(angle);
    const ty = definition.sampleRadius * Math.sin(angle);
    let nearest = gauss[0];
    let distance = Number.POSITIVE_INFINITY;
    for (const point of gauss) {
      const candidate = Math.hypot(point.x - tx, point.y - ty);
      if (candidate < distance) { nearest = point; distance = candidate; }
    }
    if (!nearest) throw new Error("Adaptive comparison produced no Gauss stress samples.");
    const radius = Math.hypot(nearest.x, nearest.y);
    const theta = Math.atan2(nearest.y, nearest.x);
    const sin = Math.sin(theta), cos = Math.cos(theta);
    const hoop = nearest.sx * sin * sin + nearest.sy * cos * cos - 2 * nearest.txy * sin * cos;
    const exact = kirschPolarStress(radius, theta, definition.radius, definition.farFieldStress).sigmaThetaTheta;
    errors.push(Math.abs(hoop - exact) / Math.max(Math.abs(exact), 1e-12 * definition.farFieldStress));
    offsets.push(distance);
  }
  const rms = Math.sqrt(errors.reduce((sum, value) => sum + value * value, 0) / errors.length);
  return {
    rms,
    maximum: Math.max(...errors),
    meanOffset: offsets.reduce((sum, value) => sum + value, 0) / offsets.length,
    maximumOffset: Math.max(...offsets)
  };
}

/**
 * One reproducible local-adaptivity experiment against the same Kirsch field.
 * Base and uniform meshes use sparse IC(0)-PCG; the current adaptive workflow
 * uses its dense direct backend and is therefore kept below its 300-DOF limit.
 * Stress is compared at the nearest Gauss point to identical physical targets.
 */
export function runQ4AdaptiveVsUniformStudy(
  options: Q4AdaptiveVsUniformOptions = {}
): Q4AdaptiveVsUniformStudy {
  const baseCircumferentialDivisions = options.baseCircumferentialDivisions ?? 8;
  const baseRadialDivisions = options.baseRadialDivisions ?? 2;
  const targetFraction = options.targetFraction ?? 0.5;
  const sampleCount = options.sampleCount ?? 16;
  if (!Number.isSafeInteger(baseCircumferentialDivisions) || baseCircumferentialDivisions < 8
    || baseCircumferentialDivisions % 8 !== 0
    || !Number.isSafeInteger(baseRadialDivisions) || baseRadialDivisions < 2
    || !Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1
    || !Number.isSafeInteger(sampleCount) || sampleCount < 8) {
    throw new Error("Adaptive-vs-uniform study requires valid base mesh divisions, target fraction and sample count.");
  }
  const baseGenerated = generateQ4PlateWithCircularHole({
    ...options,
    circumferentialDivisions: baseCircumferentialDivisions,
    radialDivisions: baseRadialDivisions,
    sampleCount
  });
  const { model: baseModel, definition } = baseGenerated;
  const baseStarted = performance.now();
  const baseSolve = solveQ4_2DSparse(baseModel, "plane-stress", { tolerance: 1e-9, preconditioner: "ichol0" });
  const baseElapsed = performance.now() - baseStarted;
  const baseEstimate = estimateQ4StressError(baseModel, baseSolve, "plane-stress");

  const adaptiveStarted = performance.now();
  const adaptive = solveQ4AdaptiveRefinementStep(baseModel, baseEstimate, targetFraction);
  const adaptiveElapsed = performance.now() - adaptiveStarted;
  const adaptiveDofs = adaptive.refinedModel.nodes.length * 2;
  if (adaptiveDofs > 300) {
    throw new Error("Adaptive comparison exceeds the current dense adaptive-solver limit of 300 DOFs; use a coarser base mesh or a lower marking fraction.");
  }

  const uniformGenerated = generateQ4PlateWithCircularHole({
    ...options,
    circumferentialDivisions: baseCircumferentialDivisions * 2,
    radialDivisions: baseRadialDivisions * 2,
    sampleCount
  });
  const uniformStarted = performance.now();
  const uniformSolve = solveQ4_2DSparse(uniformGenerated.model, "plane-stress", {
    tolerance: 1e-9, preconditioner: "ichol0"
  });
  const uniformElapsed = performance.now() - uniformStarted;

  const forceScale = 2 * definition.halfWidth * definition.thickness * definition.farFieldStress;
  const metric = (
    strategy: Q4AdaptiveVsUniformRow["strategy"],
    mesh: PlaneStressQ4Model,
    solve: PlaneStressQ4Result,
    elapsedMs: number,
    indicator: number,
    refinedElementCount: number,
    solver: Q4AdaptiveVsUniformRow["solver"]
  ): Q4AdaptiveVsUniformRow => {
    const error = sampleKirschError(mesh, solve, definition);
    return {
      strategy,
      nodes: mesh.nodes.length,
      elements: mesh.elements.length,
      dofs: mesh.nodes.length * 2,
      refinedElementCount,
      maxDisplacement: solve.maxDisplacement,
      rmsKirschHoopRelativeError: error.rms,
      maximumKirschHoopRelativeError: error.maximum,
      meanGaussSamplingOffset: error.meanOffset,
      maximumGaussSamplingOffset: error.maximumOffset,
      globalRecoveryErrorIndicator: indicator,
      freeDofResidual: solve.freeDofResidual,
      forceBalanceRelative: solve.forceBalance.resultant / forceScale,
      elapsedMs,
      solver
    };
  };

  const baseRow = metric("base", baseModel, baseSolve, baseElapsed,
    baseEstimate.globalRelativeError, 0, "sparse-IC0-PCG");
  const adaptiveRow = metric("adaptive-one-cycle", adaptive.refinedModel, adaptive.solve,
    adaptiveElapsed, adaptive.nextErrorEstimate.globalRelativeError,
    adaptive.plan.closure.selectedElementIds.length, "dense-direct");
  const uniformEstimate = estimateQ4StressError(uniformGenerated.model, uniformSolve, "plane-stress");
  const uniformRow = metric("uniform-2x", uniformGenerated.model, uniformSolve, uniformElapsed,
    uniformEstimate.globalRelativeError, baseModel.elements.length, "sparse-IC0-PCG");

  return {
    definition: {
      radius: definition.radius,
      halfWidth: definition.halfWidth,
      sampleRadius: definition.sampleRadius,
      sampleCount: definition.sampleCount,
      baseCircumferentialDivisions,
      baseRadialDivisions,
      uniformCircumferentialDivisions: baseCircumferentialDivisions * 2,
      uniformRadialDivisions: baseRadialDivisions * 2,
      targetFraction,
      farFieldStress: definition.farFieldStress,
      youngsModulus: definition.E,
      poissonRatio: definition.nu,
      thickness: definition.thickness
    },
    rows: [baseRow, adaptiveRow, uniformRow],
    adaptiveMarking: {
      requestedElementCount: adaptive.plan.marking.selectedElementIds.length,
      selectedElementCount: adaptive.plan.closure.selectedElementIds.length,
      selectedElementIds: adaptive.plan.closure.selectedElementIds,
      achievedIndicatorFraction: adaptive.plan.marking.achievedFraction
    },
    note: [
      "The circular-hole Kirsch problem, material, remote affine boundary displacement and physical sampling ring are shared by all strategies.",
      "Uniform refinement doubles both circumferential and radial divisions; adaptive refinement performs one Dörfler-marked red-refinement cycle with 2:1 closure and MPC enforcement.",
      "The adaptive workflow currently uses a dense direct solver capped at 300 DOFs; base and uniform cases use sparse IC(0)-PCG. Runtime is therefore not a like-for-like solver-speed comparison.",
      "Stress error uses the nearest 2×2 Gauss point to each fixed physical target; sampling offsets are reported and can differ by mesh.",
      "The ZZ-style global recovery indicator is heuristic and is not the same as the independent Kirsch stress error.",
      "One mesh pair and one adaptive cycle do not establish general superiority, convergence rate, or engineering certification."
    ]
  };
}
