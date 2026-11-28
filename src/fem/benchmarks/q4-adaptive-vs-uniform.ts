import type { PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { MAX_SPARSE_Q4_DOF, solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { MAX_Q4_DENSE_DOF } from "../plane-stress-q4";
import type { PlaneStressQ4Result } from "../plane-stress-q4";
import { solveQ4Adaptive, solveQ4AdaptiveRefinementStep } from "../q4-adaptive-solve";
import { estimateQ4StressError } from "../q4-stress-error";
import { recoverQ4NodalStressSPR } from "../stress-recovery";
import { kirschPolarStress } from "./plate-hole";
import { generateQ4PlateWithCircularHole, type Q4KirschOptions } from "./q4-kirsch";

export type Q4AdaptiveVsUniformOptions = Omit<Q4KirschOptions,
  "circumferentialDivisions" | "radialDivisions" | "sampleCount"> & {
  baseCircumferentialDivisions?: number;
  baseRadialDivisions?: number;
  targetFraction?: number;
  sampleCount?: number;
  /** Selects the adaptive backend; dense remains the default for historical benchmark comparability. */
  adaptiveSolverBackend?: "dense" | "sparse";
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
  kirschReferenceEnergyError: number;
  sprRecoveryEnergyOnReferenceDomain: number;
  sprRecoveryEffectivityIndex: number;
  integratedGaussPointCount: number;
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
    adaptiveSolverBackend: "dense" | "sparse";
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

function q4ShapeDerivatives(xi: number, eta: number) {
  return [
    [-(1-eta)/4, -(1-xi)/4],
    [ (1-eta)/4, -(1+xi)/4],
    [ (1+eta)/4,  (1+xi)/4],
    [-(1+eta)/4,  (1-xi)/4]
  ] as const;
}

function locateInQ4(
  point: {x:number;y:number},
  vertices: {x:number;y:number}[]
): {xi:number;eta:number;shape:number[]}|null {
  let xi=0, eta=0;
  for(let iteration=0;iteration<30;iteration++) {
    const shape=q4ShapeFunctions(xi,eta), derivatives=q4ShapeDerivatives(xi,eta);
    const x=shape.reduce((sum,value,index)=>sum+value*vertices[index].x,0);
    const y=shape.reduce((sum,value,index)=>sum+value*vertices[index].y,0);
    const dxDxi=derivatives.reduce((sum,d,index)=>sum+d[0]*vertices[index].x,0);
    const dxDeta=derivatives.reduce((sum,d,index)=>sum+d[1]*vertices[index].x,0);
    const dyDxi=derivatives.reduce((sum,d,index)=>sum+d[0]*vertices[index].y,0);
    const dyDeta=derivatives.reduce((sum,d,index)=>sum+d[1]*vertices[index].y,0);
    const determinant=dxDxi*dyDeta-dxDeta*dyDxi;
    if(!Number.isFinite(determinant)||Math.abs(determinant)<1e-14) return null;
    const rx=x-point.x, ry=y-point.y;
    const dXi=(dyDeta*rx-dxDeta*ry)/determinant;
    const dEta=(-dyDxi*rx+dxDxi*ry)/determinant;
    xi-=dXi; eta-=dEta;
    if(Math.hypot(dXi,dEta)<1e-11) break;
  }
  const shape=q4ShapeFunctions(xi,eta);
  const x=shape.reduce((sum,value,index)=>sum+value*vertices[index].x,0);
  const y=shape.reduce((sum,value,index)=>sum+value*vertices[index].y,0);
  if(Math.hypot(x-point.x,y-point.y)>1e-8*Math.max(1,Math.hypot(point.x,point.y))
    || xi < -1-1e-8 || xi > 1+1e-8 || eta < -1-1e-8 || eta > 1+1e-8) return null;
  return {xi,eta,shape};
}

/**
 * Independent Kirsch-reference stress error integrated at the Q4 2x2 Gauss
 * points in the plane-stress compliance norm. The result has the same
 * sqrt(stress^2 * volume / E) units as the recovery indicator's energy norm.
 * The infinite-plate field is a diagnostic reference, not the exact solution
 * of the finite, faceted-hole boundary-value problem.
 */
function kirschReferenceEnergyError(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  definition: { radius: number; farFieldStress: number }
): { referenceErrorEnergy: number; sprRecoveryEnergy: number; integratedGaussPointCount: number } {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const recovered = recoverQ4NodalStressSPR(model, result, "plane-stress");
  const recoveredByElementNode = new Map(recovered.contributions.map(item => [
    item.elementId + "\\u0000" + item.nodeId, item.averagedState.stress
  ]));
  let referenceSquaredError = 0;
  let recoverySquaredError = 0;
  let integratedGaussPointCount = 0;
  for (const element of model.elements) {
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) throw new Error("Kirsch energy comparison encountered a missing Q4 node.");
    const points = vertices as { x: number; y: number }[];
    const material = model.materials.find(item => item.id === element.material);
    const state = result.elements[element.id];
    if (!material || !state || state.integrationPoints.length !== 4) {
      throw new Error("Kirsch energy comparison requires material and four solved Gauss states per Q4 element.");
    }
    for (const point of state.integrationPoints) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const x = shape.reduce((sum, value, index) => sum + value * points[index].x, 0);
      const y = shape.reduce((sum, value, index) => sum + value * points[index].y, 0);
      const radius = Math.hypot(x, y);
      // The straight-sided polygonal hole can place a small part of the first
      // Q4 ring inside the ideal circle. Exclude those points from BOTH norms
      // so the effectivity comparison uses exactly the same physical subset.
      if (radius < definition.radius * (1 - 1e-9)) continue;
      const angle = Math.atan2(y, x);
      const exact = kirschPolarStress(radius, angle, definition.radius, definition.farFieldStress);
      const sin = Math.sin(angle), cos = Math.cos(angle);
      const exactSx = exact.sigmaRR * cos * cos + exact.sigmaThetaTheta * sin * sin
        - 2 * exact.tauRTheta * sin * cos;
      const exactSy = exact.sigmaRR * sin * sin + exact.sigmaThetaTheta * cos * cos
        + 2 * exact.tauRTheta * sin * cos;
      const exactTxy = (exact.sigmaRR - exact.sigmaThetaTheta) * sin * cos
        + exact.tauRTheta * (cos * cos - sin * sin);
      const nodal = element.nodes.map(nodeId => recoveredByElementNode.get(element.id + "\\u0000" + nodeId));
      if (nodal.some(value => !value)) throw new Error("Kirsch effectivity comparison is missing SPR nodal stresses.");
      const recoveredSx = shape.reduce((sum, value, index) => sum + value * nodal[index]!.sx, 0);
      const recoveredSy = shape.reduce((sum, value, index) => sum + value * nodal[index]!.sy, 0);
      const recoveredTxy = shape.reduce((sum, value, index) => sum + value * nodal[index]!.txy, 0);
      const energyDensity = (sx: number, sy: number, txy: number) =>
        (sx * sx + sy * sy - 2 * material.nu * sx * sy
          + 2 * (1 + material.nu) * txy * txy) / material.E;
      const referenceDx = point.stress.sx - exactSx;
      const referenceDy = point.stress.sy - exactSy;
      const referenceDxy = point.stress.txy - exactTxy;
      const recoveryDx = recoveredSx - point.stress.sx;
      const recoveryDy = recoveredSy - point.stress.sy;
      const recoveryDxy = recoveredTxy - point.stress.txy;
      const referenceDensity = energyDensity(referenceDx, referenceDy, referenceDxy);
      const recoveryDensity = energyDensity(recoveryDx, recoveryDy, recoveryDxy);
      if (![referenceDensity, recoveryDensity].every(value => Number.isFinite(value) && value >= -1e-10)) {
        throw new Error("Kirsch reference/recovery energy density is invalid.");
      }
      if (!Number.isFinite(point.determinantJ) || point.determinantJ <= 0) {
        throw new Error("Kirsch reference energy comparison found an invalid Q4 Jacobian.");
      }
      const weight = point.determinantJ * material.thickness;
      referenceSquaredError += Math.max(0, referenceDensity) * weight;
      recoverySquaredError += Math.max(0, recoveryDensity) * weight;
      integratedGaussPointCount++;
    }
  }
  const referenceErrorEnergy = Math.sqrt(referenceSquaredError);
  const sprRecoveryEnergy = Math.sqrt(recoverySquaredError);
  if (![referenceErrorEnergy, sprRecoveryEnergy].every(Number.isFinite) || referenceErrorEnergy <= 0
    || integratedGaussPointCount === 0) {
    throw new Error("Kirsch reference/recovery energy comparison produced an invalid norm or empty physical domain.");
  }
  return { referenceErrorEnergy, sprRecoveryEnergy, integratedGaussPointCount };
}


function sampleRecoveredHoopStressRing(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  definition: { sampleRadius: number; sampleCount: number }
): { angle: number; hoop: number }[] {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const recovered = recoverQ4NodalStressSPR(model, result, "plane-stress");
  const recoveredByElementNode = new Map(recovered.contributions.map(item => [
    item.elementId + "|" + item.nodeId, item.averagedState.stress
  ]));
  return Array.from({ length: definition.sampleCount }, (_, index) => {
    const angle = 2 * Math.PI * (index + 0.371) / definition.sampleCount;
    const target = {
      x: definition.sampleRadius * Math.cos(angle),
      y: definition.sampleRadius * Math.sin(angle)
    };
    let sampled: { sx: number; sy: number; txy: number } | undefined;
    for (const element of model.elements) {
      const vertices = element.nodes.map(id => nodeById.get(id));
      if (vertices.some(node => !node)) {
        throw new Error("Finite-reference comparison encountered a Q4 element with a missing node.");
      }
      const located = locateInQ4(target, vertices as { x: number; y: number }[]);
      if (!located) continue;
      const nodal = element.nodes.map(id => recoveredByElementNode.get(element.id + "|" + id));
      if (nodal.some(value => !value)) {
        throw new Error("Finite-reference comparison is missing an SPR-recovered element-node stress.");
      }
      sampled = {
        sx: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.sx, 0),
        sy: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.sy, 0),
        txy: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.txy, 0)
      };
      break;
    }
    if (!sampled) {
      throw new Error("Finite-reference comparison target is not contained in the Q4 mesh.");
    }
    const sin = Math.sin(angle), cos = Math.cos(angle);
    return {
      angle,
      hoop: sampled.sx * sin * sin + sampled.sy * cos * cos - 2 * sampled.txy * sin * cos
    };
  });
}

function sampleKirschError(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  definition: { radius: number; farFieldStress: number; sampleRadius: number; sampleCount: number }
) {
  const nodeById=new Map(model.nodes.map(node=>[node.id,node]));
  const recovered=recoverQ4NodalStressSPR(model,result,"plane-stress");
  const recoveredByElementNode=new Map(recovered.contributions.map(item=>[
    item.elementId+"\\u0000"+item.nodeId,item.averagedState.stress
  ]));
  const errors:number[]=[];
  for(let index=0;index<definition.sampleCount;index++) {
    const angle=2*Math.PI*(index+0.371)/definition.sampleCount;
    const target={x:definition.sampleRadius*Math.cos(angle),y:definition.sampleRadius*Math.sin(angle)};
    let sampled:{sx:number;sy:number;txy:number}|undefined;
    for(const element of model.elements) {
      const vertices=element.nodes.map(id=>nodeById.get(id));
      if(vertices.some(node=>!node)) throw new Error("Adaptive comparison encountered a Q4 element with a missing node.");
      const located=locateInQ4(target,vertices as {x:number;y:number}[]);
      if(!located) continue;
      const nodal=element.nodes.map(id=>recoveredByElementNode.get(element.id+"\\u0000"+id));
      if(nodal.some(value=>!value)) throw new Error("Adaptive comparison is missing an SPR-recovered element-node stress.");
      sampled={
        sx:located.shape.reduce((sum,value,i)=>sum+value*nodal[i]!.sx,0),
        sy:located.shape.reduce((sum,value,i)=>sum+value*nodal[i]!.sy,0),
        txy:located.shape.reduce((sum,value,i)=>sum+value*nodal[i]!.txy,0)
      };
      break;
    }
    if(!sampled) throw new Error("Adaptive comparison physical target is not contained in the Q4 mesh.");
    const sin=Math.sin(angle),cos=Math.cos(angle);
    const hoop=sampled.sx*sin*sin+sampled.sy*cos*cos-2*sampled.txy*sin*cos;
    const exact=kirschPolarStress(definition.sampleRadius,angle,definition.radius,definition.farFieldStress).sigmaThetaTheta;
    errors.push(Math.abs(hoop-exact)/Math.max(Math.abs(exact),1e-12*definition.farFieldStress));
  }
  return {
    rms:Math.sqrt(errors.reduce((sum,value)=>sum+value*value,0)/errors.length),
    maximum:Math.max(...errors),
    meanOffset:0,
    maximumOffset:0
  };
}

/**
 * One reproducible local-adaptivity experiment against the same Kirsch field.
 * Base and uniform meshes use sparse IC(0)-PCG. The adaptive backend can be
 * selected as dense (default) or sparse; selecting sparse makes all three
 * strategies use the same PCG backend. Stress is compared at identical physical
 * coordinates using inverse-isoparametric location and SPR-recovered Q4 nodal fields.
 */
export function runQ4AdaptiveVsUniformStudy(
  options: Q4AdaptiveVsUniformOptions = {}
): Q4AdaptiveVsUniformStudy {
  const baseCircumferentialDivisions = options.baseCircumferentialDivisions ?? 8;
  const baseRadialDivisions = options.baseRadialDivisions ?? 2;
  const targetFraction = options.targetFraction ?? 0.5;
  const sampleCount = options.sampleCount ?? 16;
  const adaptiveSolverBackend = options.adaptiveSolverBackend ?? "dense";
  const adaptiveDofLimit = adaptiveSolverBackend === "sparse" ? MAX_SPARSE_Q4_DOF : MAX_Q4_DENSE_DOF;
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
  const adaptive = solveQ4AdaptiveRefinementStep(
    baseModel, baseEstimate, targetFraction, {}, "plane-stress", adaptiveSolverBackend,
    { tolerance: 1e-9, preconditioner: "ichol0" }
  );
  const adaptiveElapsed = performance.now() - adaptiveStarted;
  const adaptiveDofs = adaptive.refinedModel.nodes.length * 2;
  if (adaptiveDofs > adaptiveDofLimit) {
    throw new Error(`Adaptive comparison exceeds the selected ${adaptiveSolverBackend} backend limit of ${adaptiveDofLimit} DOFs.`);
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
    const referenceEnergy = kirschReferenceEnergyError(mesh, solve, definition);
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
      kirschReferenceEnergyError: referenceEnergy.referenceErrorEnergy,
      sprRecoveryEnergyOnReferenceDomain: referenceEnergy.sprRecoveryEnergy,
      sprRecoveryEffectivityIndex: referenceEnergy.sprRecoveryEnergy / referenceEnergy.referenceErrorEnergy,
      integratedGaussPointCount: referenceEnergy.integratedGaussPointCount,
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
    adaptive.plan.closure.selectedElementIds.length,
    adaptiveSolverBackend === "sparse" ? "sparse-IC0-PCG" : "dense-direct");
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
      adaptiveSolverBackend,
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
      adaptiveSolverBackend === "sparse"
        ? "All three strategies use sparse IC(0)-PCG with the same requested tolerance; mesh topology and refinement strategy remain the comparison variables."
        : "The adaptive workflow uses dense direct solving capped at 300 DOFs, while base and uniform cases use sparse IC(0)-PCG. Runtime is not a like-for-like solver-speed comparison.",
      "Stress error is evaluated at the exact fixed physical target coordinates: inverse-isoparametric Q4 point location followed by interpolation of first-order SPR-recovered nodal tensor components. No nearest-Gauss-point offset is introduced.",
      "SPR recovery effectivity is calculated from the SPR-versus-raw stress energy discrepancy divided by the independent Kirsch-reference stress-error energy norm, using the same valid Q4 Gauss-point subset and plane-stress compliance weighting.",
      "Gauss points lying inside the ideal circle but outside the polygonal-hole boundary are excluded from both norms. The hybrid edge-jump indicator remains separately reported and is not misrepresented as having this effectivity ratio.",
      "The Kirsch energy reference is the infinite-plate analytical field, not the exact finite square/faceted-hole boundary-value solution; this effectivity ratio is a diagnostic calibration, not a certified estimator bound.",
      "The ZZ-style global recovery indicator is heuristic and is not the same as the independent pointwise Kirsch hoop-stress error.",
      "One mesh pair and one adaptive cycle do not establish general superiority, convergence rate, or engineering certification."
    ]
  };
}


export type Q4AdaptiveMultiCycleRow = {
  cycle: number;
  nodes: number;
  elements: number;
  dofs: number;
  globalRecoveryErrorIndicator: number;
  rmsKirschHoopRelativeError: number;
  maximumKirschHoopRelativeError: number;
  forceBalanceRelative: number;
  freeDofResidual: number;
  stopReason: string;
  solverMethod: "dense-direct" | "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg";
  solverIterations: number | null;
  solverRelativeResidual: number | null;
  solverFallbackReason: string | null;
  kirschReferenceEnergyError: number;
  sprRecoveryEnergyOnReferenceDomain: number;
  sprRecoveryEffectivityIndex: number;
  integratedGaussPointCount: number;
};

export type Q4AdaptiveMultiCycleStudy = {
  definition: {
    baseCircumferentialDivisions: number;
    baseRadialDivisions: number;
    sampleCount: number;
    targetFraction: number;
    maximumRequestedCycles: number;
    adaptiveSolverBackend: "dense" | "sparse";
  };
  rows: Q4AdaptiveMultiCycleRow[];
  note: string[];
};

/**
 * Runs the multi-cycle adaptive workflow repeatedly with increasing cycle
 * budgets so each solved cycle can be compared against the independent
 * Kirsch field at identical physical sample coordinates. The adaptive backend
 * can be dense (default) or sparse; sparse mode uses the same PCG backend as
 * the base and uniform comparison meshes.
 */
export function runQ4AdaptiveMultiCycleStudy(
  options: Q4AdaptiveVsUniformOptions & { maxCycles?: number } = {}
): Q4AdaptiveMultiCycleStudy {
  const baseCircumferentialDivisions = options.baseCircumferentialDivisions ?? 8;
  const baseRadialDivisions = options.baseRadialDivisions ?? 2;
  const targetFraction = options.targetFraction ?? 0.5;
  const sampleCount = options.sampleCount ?? 16;
  const maxCycles = options.maxCycles ?? 2;
  const adaptiveSolverBackend = options.adaptiveSolverBackend ?? "dense";
  const adaptiveDofLimit = adaptiveSolverBackend === "sparse" ? MAX_SPARSE_Q4_DOF : MAX_Q4_DENSE_DOF;
  if (!Number.isSafeInteger(maxCycles) || maxCycles < 1 || maxCycles > 3) {
    throw new Error("Multi-cycle Kirsch study supports one to three requested adaptive cycles.");
  }
  const generated = generateQ4PlateWithCircularHole({
    ...options,
    circumferentialDivisions: baseCircumferentialDivisions,
    radialDivisions: baseRadialDivisions,
    sampleCount
  });
  const { model: baseModel, definition } = generated;
  const rows: Q4AdaptiveMultiCycleRow[] = [];
  for (let cycleBudget = 0; cycleBudget <= maxCycles; cycleBudget++) {
    const result = solveQ4Adaptive(baseModel, {
      maxCycles: cycleBudget,
      targetGlobalRelativeIndicator: 0,
      maxDegreesOfFreedom: adaptiveDofLimit,
      minRelativeIndicatorReduction: 0,
      stagnationWindow: maxCycles + 1,
      markingFraction: targetFraction,
      formulation: "plane-stress",
      solverBackend: adaptiveSolverBackend,
      sparseSolverOptions: { tolerance: 1e-9, preconditioner: "ichol0" }
    });
    const actualCycle = result.cyclesCompleted;
    if (actualCycle !== cycleBudget) break;
    const error = sampleKirschError(result.model, result.solve, definition);
    const referenceEnergy = kirschReferenceEnergyError(result.model, result.solve, definition);
    const forceScale = 2 * definition.halfWidth * definition.thickness * definition.farFieldStress;
    const cycleDiagnostics = result.history[actualCycle].solverDiagnostics;
    rows.push({
      cycle: actualCycle,
      nodes: result.model.nodes.length,
      elements: result.model.elements.length,
      dofs: result.model.nodes.length * 2,
      globalRecoveryErrorIndicator: result.errorEstimate.globalRelativeError,
      rmsKirschHoopRelativeError: error.rms,
      maximumKirschHoopRelativeError: error.maximum,
      forceBalanceRelative: result.solve.forceBalance.resultant / forceScale,
      freeDofResidual: result.solve.freeDofResidual,
      stopReason: result.stopReason,
      solverMethod: cycleDiagnostics.method,
      solverIterations: cycleDiagnostics.iterations,
      solverRelativeResidual: cycleDiagnostics.relativeResidual,
      solverFallbackReason: cycleDiagnostics.fallbackReason,
      kirschReferenceEnergyError: referenceEnergy.referenceErrorEnergy,
      sprRecoveryEnergyOnReferenceDomain: referenceEnergy.sprRecoveryEnergy,
      sprRecoveryEffectivityIndex: referenceEnergy.sprRecoveryEnergy / referenceEnergy.referenceErrorEnergy,
      integratedGaussPointCount: referenceEnergy.integratedGaussPointCount
    });
  }
  if (rows.length < 2) {
    throw new Error("Multi-cycle Kirsch study could not complete even one adaptive cycle within the selected solver DOF limit.");
  }
  return {
    definition: {
      baseCircumferentialDivisions,
      baseRadialDivisions,
      sampleCount,
      targetFraction,
      maximumRequestedCycles: maxCycles,
      adaptiveSolverBackend
    },
    rows,
    note: [
      "Each row is produced by rerunning the same base model with a cycle budget equal to the row's cycle number; this makes the mesh and solution at each recorded cycle independently reproducible.",
      "Stress is sampled at identical fixed physical coordinates using inverse-isoparametric Q4 location and SPR-recovered nodal stress interpolation, then compared with the infinite-plate Kirsch field.",
      adaptiveSolverBackend === "sparse"
        ? "All adaptive cycles use sparse IC(0)-PCG with a 10,000-DOF ceiling; if a later requested cycle exceeds the cap, the study returns the last completed cycle."
        : "The adaptive solve uses dense direct solving with a 300-DOF ceiling; if a later requested cycle exceeds the cap, the study returns the last completed cycle.",
      "Each cycle reports a dimensionally matched SPR recovery effectivity ratio on the common set of Q4 Gauss points outside the ideal circular hole; points inside that circle but in the faceted mesh sliver are excluded from both norms.",
      "The hybrid edge-jump indicator remains separately reported; this ratio calibrates only its SPR recovery component, not the complete hybrid indicator.",
      "The reference remains the infinite-plate analytical field, not the exact finite square/faceted-hole solution. The effectivity ratio is diagnostic and is not expected to be one or to bound the true finite-model error.",
      "The SPR-plus-interior-edge-traction-jump indicator is heuristic. Neither a decreasing indicator nor a decreasing Kirsch error is assumed; finite-boundary and polygonal-hole effects remain in the independent comparison.",
      "This is a numerical diagnostic, not a proof of convergence, a design-code check, or qualification against a commercial finite-element package."
    ]
  };
}

export type Q4AdaptiveConvergenceGeometry = { id: string; radius: number; halfWidth: number };
export type Q4AdaptiveConvergenceResolution = { circumferentialDivisions: number; radialDivisions: number };
export type Q4AdaptiveConvergenceRow = {
  geometryId: string; radius: number; halfWidth: number; domainToHoleRatio: number;
  circumferentialDivisions: number; radialDivisions: number;
  strategy: Q4AdaptiveVsUniformRow["strategy"];
  nodes: number; elements: number; dofs: number; refinedElementCount: number; hProxy: number;
  rmsKirschHoopRelativeError: number; maximumKirschHoopRelativeError: number;
  globalRecoveryErrorIndicator: number; kirschReferenceEnergyError: number;
  sprRecoveryEffectivityIndex: number; forceBalanceRelative: number; freeDofResidual: number;
  observedStressErrorOrder: number | null;
};
export type Q4AdaptiveConvergenceStudy = {
  definition: {
    sampleCount: number; sampleRadiusFactor: number; targetFraction: number;
    adaptiveSolverBackend: "dense" | "sparse";
    geometries: Q4AdaptiveConvergenceGeometry[];
    resolutions: Q4AdaptiveConvergenceResolution[];
  };
  rows: Q4AdaptiveConvergenceRow[];
  note: string[];
};

export function runQ4AdaptiveConvergenceStudy(options: {
  geometries?: Q4AdaptiveConvergenceGeometry[];
  resolutions?: Q4AdaptiveConvergenceResolution[];
  sampleCount?: number;
  sampleRadiusFactor?: number;
  targetFraction?: number;
  adaptiveSolverBackend?: "dense" | "sparse";
} = {}): Q4AdaptiveConvergenceStudy {
  const geometries = options.geometries ?? [
    { id: "compact-domain", radius: 1, halfWidth: 4 },
    { id: "wide-domain", radius: 1, halfWidth: 8 }
  ];
  const resolutions = options.resolutions ?? [
    { circumferentialDivisions: 8, radialDivisions: 2 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 }
  ];
  const sampleCount = options.sampleCount ?? 12;
  const sampleRadiusFactor = options.sampleRadiusFactor ?? 1.5;
  const targetFraction = options.targetFraction ?? 0.5;
  const adaptiveSolverBackend = options.adaptiveSolverBackend ?? "sparse";
  if (geometries.length < 2 || new Set(geometries.map(item => item.id)).size !== geometries.length
    || geometries.some(item => !item.id.trim() || !Number.isFinite(item.radius)
      || !Number.isFinite(item.halfWidth) || item.radius <= 0
      || item.halfWidth <= item.radius * sampleRadiusFactor)
    || !Number.isSafeInteger(sampleCount) || sampleCount < 8
    || !Number.isFinite(sampleRadiusFactor) || sampleRadiusFactor <= 1
    || !Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1
    || (adaptiveSolverBackend !== "dense" && adaptiveSolverBackend !== "sparse")) {
    throw new Error("Adaptive convergence study requires at least two valid geometries and valid sampling/marking/backend options.");
  }
  if (resolutions.length < 2) throw new Error("Adaptive convergence study requires at least two mesh resolutions.");
  for (let index = 0; index < resolutions.length; index++) {
    const current = resolutions[index];
    if (!Number.isSafeInteger(current.circumferentialDivisions)
      || !Number.isSafeInteger(current.radialDivisions)
      || current.circumferentialDivisions < 8 || current.circumferentialDivisions % 8 !== 0
      || current.radialDivisions < 2
      || (index > 0 && (current.circumferentialDivisions <= resolutions[index - 1].circumferentialDivisions
        || current.radialDivisions <= resolutions[index - 1].radialDivisions))) {
      throw new Error("Adaptive convergence resolutions must strictly refine both valid mesh directions.");
    }
  }
  const rows: Q4AdaptiveConvergenceRow[] = [];
  for (const geometry of geometries) {
    const previousByStrategy = new Map<Q4AdaptiveVsUniformRow["strategy"], { h: number; error: number }>();
    for (const resolution of resolutions) {
      const study = runQ4AdaptiveVsUniformStudy({
        radius: geometry.radius, halfWidth: geometry.halfWidth,
        sampleRadius: geometry.radius * sampleRadiusFactor, sampleCount,
        baseCircumferentialDivisions: resolution.circumferentialDivisions,
        baseRadialDivisions: resolution.radialDivisions,
        targetFraction, adaptiveSolverBackend
      });
      const physicalArea = 4 * geometry.halfWidth * geometry.halfWidth - Math.PI * geometry.radius * geometry.radius;
      for (const result of study.rows) {
        const hProxy = Math.sqrt(physicalArea / result.elements);
        const previous = previousByStrategy.get(result.strategy);
        const observedStressErrorOrder = previous
          ? Math.log(previous.error / result.rmsKirschHoopRelativeError) / Math.log(previous.h / hProxy)
          : null;
        rows.push({
          geometryId: geometry.id, radius: geometry.radius, halfWidth: geometry.halfWidth,
          domainToHoleRatio: geometry.halfWidth / geometry.radius,
          circumferentialDivisions: resolution.circumferentialDivisions,
          radialDivisions: resolution.radialDivisions, strategy: result.strategy,
          nodes: result.nodes, elements: result.elements, dofs: result.dofs,
          refinedElementCount: result.refinedElementCount, hProxy,
          rmsKirschHoopRelativeError: result.rmsKirschHoopRelativeError,
          maximumKirschHoopRelativeError: result.maximumKirschHoopRelativeError,
          globalRecoveryErrorIndicator: result.globalRecoveryErrorIndicator,
          kirschReferenceEnergyError: result.kirschReferenceEnergyError,
          sprRecoveryEffectivityIndex: result.sprRecoveryEffectivityIndex,
          forceBalanceRelative: result.forceBalanceRelative, freeDofResidual: result.freeDofResidual,
          observedStressErrorOrder: observedStressErrorOrder !== null && Number.isFinite(observedStressErrorOrder)
            ? observedStressErrorOrder : null
        });
        previousByStrategy.set(result.strategy, { h: hProxy, error: result.rmsKirschHoopRelativeError });
      }
    }
  }
  return {
    definition: { sampleCount, sampleRadiusFactor, targetFraction, adaptiveSolverBackend, geometries, resolutions },
    rows,
    note: [
      "Multiple plate-to-hole domain ratios and strictly refined mesh resolutions are evaluated at identical physical angular sample coordinates within each geometry.",
      "Base, one-cycle Dörfler adaptive, and uniform 2x strategies are reported separately. Sparse IC(0)-PCG is the default for all strategies.",
      "hProxy = sqrt((4*halfWidth^2 - pi*radius^2)/elementCount) is an average-area proxy, not a local mesh-size field, and is approximate for adaptive meshes.",
      "Observed stress-error orders are descriptive pairwise slopes from the fixed-point SPR hoop-stress RMS metric. They may be negative or non-monotonic.",
      "Kirsch is the infinite-plate reference, not the exact finite square/faceted-hole solution. Effectivity is SPR-only and is not a certified bound for the hybrid estimator.",
      "This numerical comparison is not proof of convergence, mesh independence, estimator reliability, or qualification against a commercial solver."
    ]
  };
}


export type Q4AdaptiveFiniteReferenceGeometry = Q4AdaptiveConvergenceGeometry;
export type Q4AdaptiveFiniteReferenceResolution = Q4AdaptiveConvergenceResolution;
export type Q4AdaptiveFiniteReferenceRow = {
  geometryId: string;
  radius: number;
  halfWidth: number;
  baseCircumferentialDivisions: number;
  baseRadialDivisions: number;
  strategy: Q4AdaptiveVsUniformRow["strategy"];
  nodes: number;
  elements: number;
  dofs: number;
  refinedElementCount: number;
  referenceCircumferentialDivisions: number;
  referenceRadialDivisions: number;
  referenceNodes: number;
  referenceDofs: number;
  referenceStressRms: number;
  rmsStressErrorRelativeToFiniteReference: number;
  maximumStressErrorNormalizedByReferenceRms: number;
  referenceKirschRmsRelativeError: number;
  referenceMeshRelativeChange: number;
  forceBalanceRelative: number;
  referenceForceBalanceRelative: number;
  freeDofResidual: number;
};
export type Q4AdaptiveFiniteReferenceStudy = {
  definition: {
    geometries: Q4AdaptiveFiniteReferenceGeometry[];
    resolutions: Q4AdaptiveFiniteReferenceResolution[];
    referenceCircumferentialDivisions: number;
    referenceRadialDivisions: number;
    verificationReferenceCircumferentialDivisions: number;
    verificationReferenceRadialDivisions: number;
    sampleCount: number;
    sampleRadiusFactor: number;
    targetFraction: number;
    solver: "sparse-IC0-PCG";
  };
  rows: Q4AdaptiveFiniteReferenceRow[];
  note: string[];
};

/**
 * Compares base/adaptive/uniform Q4 solutions with a finer numerical reference
 * and also measures the reference change against a coarser reference mesh.
 * Both references use the same finite square, polygonal hole, material and
 * affine boundary conditions. Neither is an exact or independent formulation.
 */
export function runQ4AdaptiveFiniteReferenceStudy(options: {
  geometries?: Q4AdaptiveFiniteReferenceGeometry[];
  resolutions?: Q4AdaptiveFiniteReferenceResolution[];
  referenceCircumferentialDivisions?: number;
  referenceRadialDivisions?: number;
  verificationReferenceCircumferentialDivisions?: number;
  verificationReferenceRadialDivisions?: number;
  sampleCount?: number;
  sampleRadiusFactor?: number;
  targetFraction?: number;
} = {}): Q4AdaptiveFiniteReferenceStudy {
  const geometries = options.geometries ?? [
    { id: "compact-domain", radius: 1, halfWidth: 4 },
    { id: "wide-domain", radius: 1, halfWidth: 8 }
  ];
  const resolutions = options.resolutions ?? [
    { circumferentialDivisions: 8, radialDivisions: 2 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 }
  ];
  const referenceCircumferentialDivisions = options.referenceCircumferentialDivisions ?? 64;
  const referenceRadialDivisions = options.referenceRadialDivisions ?? 16;
  const verificationReferenceCircumferentialDivisions = options.verificationReferenceCircumferentialDivisions ?? 96;
  const verificationReferenceRadialDivisions = options.verificationReferenceRadialDivisions ?? 24;
  const sampleCount = options.sampleCount ?? 12;
  const sampleRadiusFactor = options.sampleRadiusFactor ?? 1.5;
  const targetFraction = options.targetFraction ?? 0.5;
  if (geometries.length < 1 || new Set(geometries.map(item => item.id)).size !== geometries.length
    || geometries.some(item => !item.id.trim() || !Number.isFinite(item.radius)
      || !Number.isFinite(item.halfWidth) || item.radius <= 0
      || item.halfWidth <= item.radius * sampleRadiusFactor)
    || !Number.isSafeInteger(sampleCount) || sampleCount < 8
    || !Number.isFinite(sampleRadiusFactor) || sampleRadiusFactor <= 1
    || !Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1
    || !Number.isSafeInteger(referenceCircumferentialDivisions)
    || referenceCircumferentialDivisions < 8 || referenceCircumferentialDivisions % 8 !== 0
    || !Number.isSafeInteger(referenceRadialDivisions) || referenceRadialDivisions < 2
    || !Number.isSafeInteger(verificationReferenceCircumferentialDivisions)
    || verificationReferenceCircumferentialDivisions < 8
    || verificationReferenceCircumferentialDivisions % 8 !== 0
    || !Number.isSafeInteger(verificationReferenceRadialDivisions)
    || verificationReferenceRadialDivisions < 2
    || verificationReferenceCircumferentialDivisions <= referenceCircumferentialDivisions
    || verificationReferenceRadialDivisions <= referenceRadialDivisions) {
    throw new Error("Finite-reference study requires valid geometries, nested reference meshes, sampling and marking options.");
  }
  if (resolutions.length < 1) throw new Error("Finite-reference study requires at least one candidate resolution.");
  for (let index = 0; index < resolutions.length; index++) {
    const current = resolutions[index];
    if (!Number.isSafeInteger(current.circumferentialDivisions)
      || !Number.isSafeInteger(current.radialDivisions)
      || current.circumferentialDivisions < 8 || current.circumferentialDivisions % 8 !== 0
      || current.radialDivisions < 2
      || (index > 0 && (current.circumferentialDivisions <= resolutions[index - 1].circumferentialDivisions
        || current.radialDivisions <= resolutions[index - 1].radialDivisions))) {
      throw new Error("Finite-reference candidate resolutions must strictly refine both mesh directions.");
    }
    if (referenceCircumferentialDivisions <= current.circumferentialDivisions * 2
      || referenceRadialDivisions <= current.radialDivisions * 2) {
      throw new Error("Coarse reference mesh must be finer in both directions than every uniform-2x candidate mesh.");
    }
  }
  const rows: Q4AdaptiveFiniteReferenceRow[] = [];
  for (const geometry of geometries) {
    const common = {
      radius: geometry.radius,
      halfWidth: geometry.halfWidth,
      sampleRadius: geometry.radius * sampleRadiusFactor,
      sampleCount
    };
    const coarseReferenceGenerated = generateQ4PlateWithCircularHole({
      ...common,
      circumferentialDivisions: referenceCircumferentialDivisions,
      radialDivisions: referenceRadialDivisions
    });
    const coarseReferenceSolve = solveQ4_2DSparse(coarseReferenceGenerated.model, "plane-stress", {
      tolerance: 1e-9, preconditioner: "ichol0"
    });
    const coarseReferenceSamples = sampleRecoveredHoopStressRing(
      coarseReferenceGenerated.model, coarseReferenceSolve, coarseReferenceGenerated.definition
    );

    const referenceGenerated = generateQ4PlateWithCircularHole({
      ...common,
      circumferentialDivisions: verificationReferenceCircumferentialDivisions,
      radialDivisions: verificationReferenceRadialDivisions
    });
    const referenceSolve = solveQ4_2DSparse(referenceGenerated.model, "plane-stress", {
      tolerance: 1e-9, preconditioner: "ichol0"
    });
    const referenceSamples = sampleRecoveredHoopStressRing(
      referenceGenerated.model, referenceSolve, referenceGenerated.definition
    );
    const referenceStressRms = Math.sqrt(
      referenceSamples.reduce((sum, sample) => sum + sample.hoop * sample.hoop, 0) / sampleCount
    );
    if (!Number.isFinite(referenceStressRms)
      || referenceStressRms <= 1e-12 * referenceGenerated.definition.farFieldStress) {
      throw new Error("Finite-reference mesh produced an invalid or near-zero sampled stress norm.");
    }
    const referenceChange = Math.sqrt(referenceSamples.reduce((sum, sample, index) =>
      sum + (sample.hoop - coarseReferenceSamples[index].hoop) ** 2, 0) / sampleCount) / referenceStressRms;
    const referenceKirschRmsRelativeError = sampleKirschError(
      referenceGenerated.model, referenceSolve, referenceGenerated.definition
    ).rms;
    const forceScale = 2 * geometry.halfWidth
      * referenceGenerated.definition.thickness * referenceGenerated.definition.farFieldStress;
    const referenceForceBalanceRelative = referenceSolve.forceBalance.resultant / forceScale;

    for (const resolution of resolutions) {
      const baseGenerated = generateQ4PlateWithCircularHole({
        ...common,
        circumferentialDivisions: resolution.circumferentialDivisions,
        radialDivisions: resolution.radialDivisions
      });
      const baseSolve = solveQ4_2DSparse(baseGenerated.model, "plane-stress", {
        tolerance: 1e-9, preconditioner: "ichol0"
      });
      const baseEstimate = estimateQ4StressError(baseGenerated.model, baseSolve, "plane-stress");
      const adaptive = solveQ4AdaptiveRefinementStep(
        baseGenerated.model, baseEstimate, targetFraction, {}, "plane-stress", "sparse",
        { tolerance: 1e-9, preconditioner: "ichol0" }
      );
      const uniformGenerated = generateQ4PlateWithCircularHole({
        ...common,
        circumferentialDivisions: resolution.circumferentialDivisions * 2,
        radialDivisions: resolution.radialDivisions * 2
      });
      const uniformSolve = solveQ4_2DSparse(uniformGenerated.model, "plane-stress", {
        tolerance: 1e-9, preconditioner: "ichol0"
      });
      const candidates = [
        {
          strategy: "base" as const, model: baseGenerated.model, solve: baseSolve,
          refinedElementCount: 0
        },
        {
          strategy: "adaptive-one-cycle" as const, model: adaptive.refinedModel, solve: adaptive.solve,
          refinedElementCount: adaptive.plan.closure.selectedElementIds.length
        },
        {
          strategy: "uniform-2x" as const, model: uniformGenerated.model, solve: uniformSolve,
          refinedElementCount: baseGenerated.model.elements.length
        }
      ];
      for (const candidate of candidates) {
        const candidateSamples = sampleRecoveredHoopStressRing(
          candidate.model, candidate.solve, baseGenerated.definition
        );
        const differences = candidateSamples.map((sample, sampleIndex) =>
          sample.hoop - referenceSamples[sampleIndex].hoop
        );
        const rmsAbsoluteDifference = Math.sqrt(
          differences.reduce((sum, value) => sum + value * value, 0) / sampleCount
        );
        rows.push({
          geometryId: geometry.id,
          radius: geometry.radius,
          halfWidth: geometry.halfWidth,
          baseCircumferentialDivisions: resolution.circumferentialDivisions,
          baseRadialDivisions: resolution.radialDivisions,
          strategy: candidate.strategy,
          nodes: candidate.model.nodes.length,
          elements: candidate.model.elements.length,
          dofs: candidate.model.nodes.length * 2,
          refinedElementCount: candidate.refinedElementCount,
          referenceCircumferentialDivisions: verificationReferenceCircumferentialDivisions,
          referenceRadialDivisions: verificationReferenceRadialDivisions,
          referenceNodes: referenceGenerated.model.nodes.length,
          referenceDofs: referenceGenerated.model.nodes.length * 2,
          referenceStressRms,
          rmsStressErrorRelativeToFiniteReference: rmsAbsoluteDifference / referenceStressRms,
          maximumStressErrorNormalizedByReferenceRms: Math.max(...differences.map(Math.abs)) / referenceStressRms,
          referenceKirschRmsRelativeError,
          referenceMeshRelativeChange: referenceChange,
          forceBalanceRelative: candidate.solve.forceBalance.resultant / forceScale,
          referenceForceBalanceRelative,
          freeDofResidual: candidate.solve.freeDofResidual
        });
      }
    }
  }
  return {
    definition: {
      geometries, resolutions, referenceCircumferentialDivisions, referenceRadialDivisions,
      verificationReferenceCircumferentialDivisions, verificationReferenceRadialDivisions,
      sampleCount, sampleRadiusFactor, targetFraction, solver: "sparse-IC0-PCG"
    },
    rows,
    note: [
      "Candidates are compared with the finer verification Q4 solution of the same finite square, faceted hole, material and affine outer displacement conditions.",
      "The 64x16 reference is compared with the 96x24 verification reference at the same fixed physical points; referenceMeshRelativeChange reports this relative stress-field change.",
      "The reported candidate RMS stress difference is normalized by the RMS hoop-stress magnitude of the verification reference, avoiding division by near-zero local hoop stress.",
      "Both reference solutions use the same Q4 element family and solver, so they are numerical mesh references, not exact solutions or independent formulations. Small referenceMeshRelativeChange is necessary but not sufficient evidence of reference accuracy.",
      "Kirsch remains a secondary infinite-plate diagnostic; its discrepancy from the fine finite-domain reference includes finite-boundary and polygonal-hole effects.",
      "All candidate and reference solutions use sparse IC(0)-PCG with the same requested tolerance. This comparison does not certify solver accuracy or engineering design."
    ]
  };
}
