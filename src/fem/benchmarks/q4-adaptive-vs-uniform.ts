import type { PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { MAX_SPARSE_Q4_DOF, solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { MAX_Q4_DENSE_DOF } from "../plane-stress-q4";
import type { PlaneStressQ4Result } from "../plane-stress-q4";
import { solveQ4Adaptive, solveQ4AdaptiveRefinementStep } from "../q4-adaptive-solve";
import type { Q4CriticalZone } from "../q4-adaptive-refinement";
import { createQ4AdaptiveMeshRefinementPlan } from "../q4-adaptive-topology";
import { estimateQ4StressError } from "../q4-stress-error";
import { recoverQ4NodalStress, recoverQ4NodalStressSPR } from "../stress-recovery";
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
  /** Optional user-defined QoI/critical-region priority; heuristic ranking only. */
  criticalZones?: Q4CriticalZone[];
};

export type Q4AdaptiveVsUniformRow = {
  strategy: "base" | "adaptive-one-cycle" | "adaptive-critical-zone-one-cycle" | "uniform-2x";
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
    markingStrategy: "global-dorfler" | "critical-zone-weighted";
    criticalZoneSelectedCount: number;
    selectedRawIndicatorFraction: number;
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
    { tolerance: 1e-9, preconditioner: "ichol0" },
    options.criticalZones ?? []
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
  const adaptiveStrategy: Q4AdaptiveVsUniformRow["strategy"] = options.criticalZones?.length
    ? "adaptive-critical-zone-one-cycle" : "adaptive-one-cycle";
  const adaptiveRow = metric(adaptiveStrategy, adaptive.refinedModel, adaptive.solve,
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
      markingStrategy: adaptive.plan.marking.markingStrategy,
      criticalZoneSelectedCount: adaptive.plan.marking.criticalZoneSelectedCount,
      selectedRawIndicatorFraction: adaptive.plan.marking.selectedRawIndicatorFraction,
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
      ...(options.criticalZones?.length ? ["Critical-zone weighted marking applies an explicit user-supplied spatial priority; it is not an automatically derived goal-oriented estimator and does not guarantee lower QoI error."] : []),
      "One mesh pair and one adaptive cycle do not establish general superiority, convergence rate, or engineering certification."
    ]
  };
}


export type Q4AdaptiveMultiCycleRow = {
  markingStrategy: "global-dorfler" | "critical-zone-weighted";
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
  solverMethod: "dense-direct" | "jacobi-preconditioned-conjugate-gradient" | "incomplete-cholesky-zero-fill-pcg" | "sparse-direct-cholesky";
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
    markingStrategy: "global-dorfler" | "critical-zone-weighted";
    criticalZones: Q4CriticalZone[];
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
  options: Q4AdaptiveVsUniformOptions & { maxCycles?: number; criticalZones?: Q4CriticalZone[] } = {}
): Q4AdaptiveMultiCycleStudy {
  const criticalZones = options.criticalZones ?? [];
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
      sparseSolverOptions: { tolerance: 1e-9, preconditioner: "ichol0" },
      criticalZones
    });
    const actualCycle = result.cyclesCompleted;
    if (actualCycle !== cycleBudget) break;
    const error = sampleKirschError(result.model, result.solve, definition);
    const referenceEnergy = kirschReferenceEnergyError(result.model, result.solve, definition);
    const forceScale = 2 * definition.halfWidth * definition.thickness * definition.farFieldStress;
    const cycleDiagnostics = result.history[actualCycle].solverDiagnostics;
    rows.push({
      markingStrategy: criticalZones.length ? "critical-zone-weighted" : "global-dorfler",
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
      adaptiveSolverBackend,
      markingStrategy: criticalZones.length ? "critical-zone-weighted" : "global-dorfler",
      criticalZones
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


export type Q4AdaptiveMultiCycleMatchedPair = {
  globalCycle: number;
  criticalZoneCycle: number;
  globalDofs: number;
  criticalZoneDofs: number;
  dofGapFraction: number;
  globalRmsKirschError: number;
  criticalZoneRmsKirschError: number;
  relativeErrorChangeFromGlobal: number;
  lowerErrorStrategy: "global-dorfler" | "critical-zone-weighted" | "tie";
};

export type Q4AdaptiveMultiCycleComparison = {
  globalDorfler: Q4AdaptiveMultiCycleStudy;
  criticalZoneWeighted: Q4AdaptiveMultiCycleStudy;
  matchedDofPairs: Q4AdaptiveMultiCycleMatchedPair[];
  interpretation: string[];
};

/**
 * Paired multi-cycle comparison. Global-Dörfler and critical-zone runs start
 * from the identical base model and are matched post hoc by closest total DOF.
 * The matching is approximate and does not imply equal solve cost or identical
 * refinement history.
 */
export function runQ4AdaptiveMultiCycleComparison(options: Q4AdaptiveVsUniformOptions & {
  maxCycles?: number;
  criticalZones?: Q4CriticalZone[];
} = {}): Q4AdaptiveMultiCycleComparison {
  const radius = options.radius ?? 1;
  const zones = options.criticalZones ?? [{
    center: { x: 0, y: 0 },
    innerRadius: radius,
    outerRadius: 2 * radius,
    multiplier: 2
  }];
  const globalDorfler = runQ4AdaptiveMultiCycleStudy({ ...options, criticalZones: [] });
  const criticalZoneWeighted = runQ4AdaptiveMultiCycleStudy({ ...options, criticalZones: zones });
  const candidates = globalDorfler.rows.flatMap(globalRow =>
    criticalZoneWeighted.rows.map(zoneRow => ({
      globalRow,
      zoneRow,
      gap: Math.abs(globalRow.dofs - zoneRow.dofs) / Math.max(globalRow.dofs, zoneRow.dofs)
    }))
  ).sort((a, b) => a.gap - b.gap);
  const usedGlobal = new Set<number>();
  const usedZone = new Set<number>();
  const matchedDofPairs: Q4AdaptiveMultiCycleMatchedPair[] = [];
  for (const candidate of candidates) {
    if (usedGlobal.has(candidate.globalRow.cycle) || usedZone.has(candidate.zoneRow.cycle)) continue;
    usedGlobal.add(candidate.globalRow.cycle);
    usedZone.add(candidate.zoneRow.cycle);
    const globalError = candidate.globalRow.rmsKirschHoopRelativeError;
    const zoneError = candidate.zoneRow.rmsKirschHoopRelativeError;
    matchedDofPairs.push({
      globalCycle: candidate.globalRow.cycle,
      criticalZoneCycle: candidate.zoneRow.cycle,
      globalDofs: candidate.globalRow.dofs,
      criticalZoneDofs: candidate.zoneRow.dofs,
      dofGapFraction: candidate.gap,
      globalRmsKirschError: globalError,
      criticalZoneRmsKirschError: zoneError,
      relativeErrorChangeFromGlobal: (zoneError - globalError) / Math.max(globalError, Number.MIN_VALUE),
      lowerErrorStrategy: Math.abs(zoneError - globalError) <= 1e-12 * Math.max(globalError, zoneError)
        ? "tie" : zoneError < globalError ? "critical-zone-weighted" : "global-dorfler"
    });
  }
  matchedDofPairs.sort((a, b) => a.globalDofs - b.globalDofs);
  return {
    globalDorfler,
    criticalZoneWeighted,
    matchedDofPairs,
    interpretation: [
      "Both strategies start from the same geometry, material, loading, boundary conditions, base mesh, solver backend and requested Dörfler fraction.",
      "Pairs are matched post hoc by closest total DOF using a one-to-one greedy assignment; the reported DOF gap makes imperfect matching explicit.",
      "A DOF match is not a wall-clock or memory-cost match. Refinement histories and element distributions can differ.",
      "The independent response metric is fixed-location SPR hoop-stress RMS error against the infinite-plate Kirsch field; this is not the exact finite square/faceted-hole solution.",
      "Critical-zone weighting changes element ranking only; it is not goal-oriented adaptivity and does not guarantee lower quantity-of-interest error.",
      "The comparison is restricted to one Kirsch benchmark family. Cross-family conclusions require separate benchmark-specific reference metrics and independent validation."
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


export type Q4AdaptiveCriticalZoneRow = {
  geometryId: string;
  meshLabel: string;
  strategy: "base" | "adaptive-one-cycle" | "adaptive-critical-zone-one-cycle" | "uniform-2x" | "reference-64x16" | "reference-96x24" | "reference-128x32";
  circumferentialDivisions: number;
  radialDivisions: number;
  radiusFactor: number;
  sprHoopRms: number;
  extrapolatedHoopRms: number;
  recoveryDifferenceRmsNormalized: number;
  recoveryDifferenceMaximumNormalized: number;
  sprPeakHoop: number;
  sprPeakAngleDegrees: number;
  extrapolatedPeakHoop: number;
  extrapolatedPeakAngleDegrees: number;
};
export type Q4AdaptiveReferenceConvergenceRow = {
  geometryId: string;
  radiusFactor: number;
  fromMesh: string;
  toMesh: string;
  relativeSprFieldChange: number;
  maximumDifferenceNormalizedByFineRms: number;
};
export type Q4AdaptiveCandidateReferenceErrorRow = {
  geometryId: string;
  baseMesh: string;
  strategy: "base" | "adaptive-one-cycle" | "adaptive-critical-zone-one-cycle" | "uniform-2x";
  radiusFactor: number;
  recovery: "SPR" | "Gauss-extrapolation-average";
  rmsDifferenceNormalizedByReference: number;
  maximumDifferenceNormalizedByReference: number;
};
export type Q4AdaptiveMarkingDiagnosticRow = {
  geometryId: string;
  baseMesh: string;
  selectedElementCount: number;
  baseElementCount: number;
  selectedIndicatorFraction: number;
  selectedReferenceErrorFraction: number;
  spearmanIndicatorVsReferenceError: number;
  selectedElementsNearHoleFraction: number;
  criticalRingCoverageAt1_05R: number;
};
export type Q4AdaptiveCriticalZoneStudy = {
  definition: {
    referenceMeshes: { circumferentialDivisions: number; radialDivisions: number }[];
    geometries: Q4AdaptiveConvergenceGeometry[];
    resolutions: Q4AdaptiveConvergenceResolution[];
    radiusFactors: number[];
    angularSamples: number;
    targetFraction: number;
    solver: "sparse-IC0-PCG";
    maximumReferenceDofs: number;
  };
  recoveryRows: Q4AdaptiveCriticalZoneRow[];
  referenceConvergenceRows: Q4AdaptiveReferenceConvergenceRow[];
  candidateReferenceErrorRows: Q4AdaptiveCandidateReferenceErrorRow[];
  markingRows: Q4AdaptiveMarkingDiagnosticRow[];
  criticalZoneMarkingRows: Q4AdaptiveMarkingDiagnosticRow[];
  budgetMatchedRows: Q4AdaptiveBudgetMatchedRow[];
  notes: string[];
};

export type Q4AdaptiveBudgetMatchedRow = {
  geometryId: string; baseMesh: string; targetDofs: number; globalDofs: number; criticalZoneDofs: number;
  globalBudgetDeltaFraction: number; criticalZoneBudgetDeltaFraction: number;
  globalMarkingFraction: number; criticalZoneMarkingFraction: number;
  globalSelectedParentCount: number; criticalZoneSelectedParentCount: number;
  globalNearHoleRmsError: number; criticalZoneNearHoleRmsError: number;
};

type CriticalZoneStress = { sx: number; sy: number; txy: number };
type CriticalZoneSample = { angle: number; hoop: number };

function buildCriticalZoneStressMap(
  model: PlaneStressQ4Model,
  result: PlaneStressQ4Result,
  recovery: "SPR" | "Gauss-extrapolation-average"
): Map<string, CriticalZoneStress> {
  const recovered = recovery === "SPR"
    ? recoverQ4NodalStressSPR(model, result, "plane-stress")
    : recoverQ4NodalStress(model, result, "plane-stress");
  return new Map(recovered.contributions.map(item => [
    item.elementId + "|" + item.nodeId,
    { sx: item.averagedState.stress.sx, sy: item.averagedState.stress.sy, txy: item.averagedState.stress.txy }
  ]));
}

function sampleCriticalZoneRing(
  model: PlaneStressQ4Model,
  stressByElementNode: Map<string, CriticalZoneStress>,
  radius: number,
  angularSamples: number
): CriticalZoneSample[] {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  return Array.from({ length: angularSamples }, (_, index) => {
    const angle = 2 * Math.PI * (index + 0.371) / angularSamples;
    const target = { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    let sampled: CriticalZoneStress | undefined;
    for (const element of model.elements) {
      const vertices = element.nodes.map(id => nodeById.get(id));
      if (vertices.some(node => !node)) throw new Error("Critical-zone sampling found a missing Q4 node.");
      const located = locateInQ4(target, vertices as { x: number; y: number }[]);
      if (!located) continue;
      const nodal = element.nodes.map(id => stressByElementNode.get(element.id + "|" + id));
      if (nodal.some(value => !value)) throw new Error("Critical-zone sampling is missing recovered element-node stress.");
      sampled = {
        sx: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.sx, 0),
        sy: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.sy, 0),
        txy: located.shape.reduce((sum, value, i) => sum + value * nodal[i]!.txy, 0)
      };
      break;
    }
    if (!sampled) throw new Error("Critical-zone target is not contained in the Q4 mesh.");
    const sin = Math.sin(angle), cos = Math.cos(angle);
    return {
      angle,
      hoop: sampled.sx * sin * sin + sampled.sy * cos * cos - 2 * sampled.txy * sin * cos
    };
  });
}

function rankForSpearman(values: number[]): number[] {
  const ordered = values.map((value, index) => ({ value, index }))
    .sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(values.length);
  for (let start = 0; start < ordered.length;) {
    let end = start + 1;
    while (end < ordered.length && ordered[end].value === ordered[start].value) end++;
    const averageRank = (start + 1 + end) / 2;
    for (let index = start; index < end; index++) ranks[ordered[index].index] = averageRank;
    start = end;
  }
  return ranks;
}

function spearmanCorrelation(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length < 2) throw new Error("Spearman comparison requires equal arrays with at least two entries.");
  const ra = rankForSpearman(a), rb = rankForSpearman(b);
  const meanA = ra.reduce((sum, value) => sum + value, 0) / ra.length;
  const meanB = rb.reduce((sum, value) => sum + value, 0) / rb.length;
  const covariance = ra.reduce((sum, value, index) => sum + (value - meanA) * (rb[index] - meanB), 0);
  const normA = Math.sqrt(ra.reduce((sum, value) => sum + (value - meanA) ** 2, 0));
  const normB = Math.sqrt(rb.reduce((sum, value) => sum + (value - meanB) ** 2, 0));
  return normA > 0 && normB > 0 ? covariance / (normA * normB) : 0;
}

function interpolateReferenceStress(
  model: PlaneStressQ4Model,
  stressByElementNode: Map<string, CriticalZoneStress>,
  target: { x: number; y: number }
): CriticalZoneStress {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  for (const element of model.elements) {
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) throw new Error("Reference interpolation found a missing Q4 node.");
    const located = locateInQ4(target, vertices as { x: number; y: number }[]);
    if (!located) continue;
    const nodal = element.nodes.map(id => stressByElementNode.get(element.id + "|" + id));
    if (nodal.some(value => !value)) throw new Error("Reference interpolation is missing SPR element-node stress.");
    return {
      sx: located.shape.reduce((sum, value, index) => sum + value * nodal[index]!.sx, 0),
      sy: located.shape.reduce((sum, value, index) => sum + value * nodal[index]!.sy, 0),
      txy: located.shape.reduce((sum, value, index) => sum + value * nodal[index]!.txy, 0)
    };
  }
  throw new Error("Candidate Gauss point is outside the fine reference Q4 mesh.");
}

function evaluateAdaptiveMarkingAgainstReference(
  baseModel: PlaneStressQ4Model,
  baseSolve: PlaneStressQ4Result,
  estimate: ReturnType<typeof estimateQ4StressError>,
  selectedIds: string[],
  referenceModel: PlaneStressQ4Model,
  referenceByElementNode: Map<string, CriticalZoneStress>,
  radius: number,
  angularSamples: number
): Omit<Q4AdaptiveMarkingDiagnosticRow, "geometryId" | "baseMesh"> {
  const materialById = new Map(baseModel.materials.map(material => [material.id, material]));
  const nodeById = new Map(baseModel.nodes.map(node => [node.id, node]));
  const errorSquaredByElement = new Map<string, number>();
  for (const element of baseModel.elements) {
    const material = materialById.get(element.material);
    const result = baseSolve.elements[element.id];
    if (!material || !result || result.integrationPoints.length !== 4) {
      throw new Error("Marking validation requires material and four Gauss points for every base element.");
    }
    let squared = 0;
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) throw new Error("Marking validation found a missing base-mesh node.");
    for (const point of result.integrationPoints) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const target = {
        x: shape.reduce((sum, value, index) => sum + value * vertices[index]!.x, 0),
        y: shape.reduce((sum, value, index) => sum + value * vertices[index]!.y, 0)
      };
      const reference = interpolateReferenceStress(referenceModel, referenceByElementNode, target);
      const dx = point.stress.sx - reference.sx;
      const dy = point.stress.sy - reference.sy;
      const dxy = point.stress.txy - reference.txy;
      squared += (dx * dx + dy * dy + 2 * dxy * dxy) * point.determinantJ * material.thickness;
    }
    errorSquaredByElement.set(element.id, squared);
  }
  const selected = new Set(selectedIds);
  const estimateById = new Map(estimate.elements.map(item => [item.elementId, item.errorEnergy]));
  const indicatorValues = baseModel.elements.map(element => estimateById.get(element.id) ?? 0);
  const referenceErrorValues = baseModel.elements.map(element => Math.sqrt(errorSquaredByElement.get(element.id) ?? 0));
  const totalErrorSquared = [...errorSquaredByElement.values()].reduce((sum, value) => sum + value, 0);
  const selectedErrorSquared = baseModel.elements.filter(element => selected.has(element.id))
    .reduce((sum, element) => sum + (errorSquaredByElement.get(element.id) ?? 0), 0);
  const totalIndicatorSquared = estimate.elements.reduce((sum, item) => sum + item.errorEnergy ** 2, 0);
  const selectedIndicatorSquared = estimate.elements.filter(item => selected.has(item.elementId))
    .reduce((sum, item) => sum + item.errorEnergy ** 2, 0);
  const selectedElements = baseModel.elements.filter(element => selected.has(element.id));
  const selectedNearHole = selectedElements.filter(element => {
    const nodes = element.nodes.map(id => nodeById.get(id));
    const centroidX = nodes.reduce((sum, node) => sum + node!.x, 0) / nodes.length;
    const centroidY = nodes.reduce((sum, node) => sum + node!.y, 0) / nodes.length;
    return Math.hypot(centroidX, centroidY) <= radius * 1.5;
  }).length;
  let covered = 0;
  for (let index = 0; index < angularSamples; index++) {
    const angle = 2 * Math.PI * (index + 0.371) / angularSamples;
    const target = { x: radius * 1.05 * Math.cos(angle), y: radius * 1.05 * Math.sin(angle) };
    const host = baseModel.elements.find(element => {
      const vertices = element.nodes.map(id => nodeById.get(id));
      return vertices.every(Boolean) && !!locateInQ4(target, vertices as { x: number; y: number }[]);
    });
    if (host && selected.has(host.id)) covered++;
  }
  return {
    selectedElementCount: selectedIds.length,
    baseElementCount: baseModel.elements.length,
    selectedIndicatorFraction: selectedIndicatorSquared / Math.max(totalIndicatorSquared, Number.MIN_VALUE),
    selectedReferenceErrorFraction: selectedErrorSquared / Math.max(totalErrorSquared, Number.MIN_VALUE),
    spearmanIndicatorVsReferenceError: spearmanCorrelation(indicatorValues, referenceErrorValues),
    selectedElementsNearHoleFraction: selectedElements.length > 0 ? selectedNearHole / selectedElements.length : 0,
    criticalRingCoverageAt1_05R: covered / angularSamples
  };
}

function findBudgetMatchedMarkingFraction(
  model: PlaneStressQ4Model,
  estimate: ReturnType<typeof estimateQ4StressError>,
  targetDofs: number,
  zones: Parameters<typeof createQ4AdaptiveMeshRefinementPlan>[4]
): { fraction: number; dofs: number; selectedParentCount: number } {
  let low = 1e-6, high = 1;
  let best = { fraction: low, dofs: Number.POSITIVE_INFINITY, selectedParentCount: 0 };
  for (let iteration = 0; iteration < 22; iteration++) {
    const fraction = iteration === 0 ? low : iteration === 1 ? high : (low + high) / 2;
    const plan = createQ4AdaptiveMeshRefinementPlan(model, estimate, fraction, {}, zones);
    const dofs = 2 * (model.nodes.length + plan.redRefinement.addedNodes.length);
    if (Math.abs(dofs - targetDofs) < Math.abs(best.dofs - targetDofs)) {
      best = { fraction, dofs, selectedParentCount: plan.closure.selectedElementIds.length };
    }
    if (dofs < targetDofs) low = fraction; else high = fraction;
    if (high - low < 1e-7) break;
  }
  return best;
}

export function runQ4AdaptiveCriticalZoneStudy(options: {
  geometries?: Q4AdaptiveConvergenceGeometry[];
  resolutions?: Q4AdaptiveConvergenceResolution[];
  radiusFactors?: number[];
  angularSamples?: number;
  targetFraction?: number;
} = {}): Q4AdaptiveCriticalZoneStudy {
  const geometries = options.geometries ?? [
    { id: "compact-domain", radius: 1, halfWidth: 4 },
    { id: "wide-domain", radius: 1, halfWidth: 8 }
  ];
  const resolutions = options.resolutions ?? [
    { circumferentialDivisions: 8, radialDivisions: 2 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 }
  ];
  const referenceMeshes = [
    { circumferentialDivisions: 64, radialDivisions: 16 },
    { circumferentialDivisions: 96, radialDivisions: 24 },
    { circumferentialDivisions: 128, radialDivisions: 32 }
  ];
  const radiusFactors = options.radiusFactors ?? [1.05, 1.25, 1.5];
  const angularSamples = options.angularSamples ?? 48;
  const targetFraction = options.targetFraction ?? 0.5;
  if (geometries.length < 1 || new Set(geometries.map(item => item.id)).size !== geometries.length
    || geometries.some(item => !item.id.trim() || !Number.isFinite(item.radius) || item.radius <= 0
      || !Number.isFinite(item.halfWidth) || item.halfWidth <= item.radius * Math.max(...radiusFactors))
    || radiusFactors.length < 2 || radiusFactors.some(value => !Number.isFinite(value) || value <= 1)
    || !Number.isSafeInteger(angularSamples) || angularSamples < 16
    || !Number.isFinite(targetFraction) || targetFraction <= 0 || targetFraction > 1) {
    throw new Error("Critical-zone study requires valid geometries, radii, angular samples and marking fraction.");
  }
  if (resolutions.length < 1 || resolutions.some((item, index) =>
    !Number.isSafeInteger(item.circumferentialDivisions) || item.circumferentialDivisions < 8
    || item.circumferentialDivisions % 8 !== 0 || !Number.isSafeInteger(item.radialDivisions)
    || item.radialDivisions < 2 || (index > 0 &&
      (item.circumferentialDivisions <= resolutions[index - 1].circumferentialDivisions
        || item.radialDivisions <= resolutions[index - 1].radialDivisions)))) {
    throw new Error("Critical-zone candidate resolutions must strictly refine both mesh directions.");
  }
  const recoveryRows: Q4AdaptiveCriticalZoneRow[] = [];
  const referenceConvergenceRows: Q4AdaptiveReferenceConvergenceRow[] = [];
  const candidateReferenceErrorRows: Q4AdaptiveCandidateReferenceErrorRow[] = [];
  const markingRows: Q4AdaptiveMarkingDiagnosticRow[] = [];
  const criticalZoneMarkingRows: Q4AdaptiveMarkingDiagnosticRow[] = [];
  const budgetMatchedRows: Q4AdaptiveBudgetMatchedRow[] = [];
  for (const geometry of geometries) {
    const common = { radius: geometry.radius, halfWidth: geometry.halfWidth, sampleCount: angularSamples };
    const references = referenceMeshes.map(mesh => {
      const generated = generateQ4PlateWithCircularHole({
        ...common,
        circumferentialDivisions: mesh.circumferentialDivisions,
        radialDivisions: mesh.radialDivisions
      });
      const solve = solveQ4_2DSparse(generated.model, "plane-stress", {
        tolerance: 1e-9, preconditioner: "ichol0"
      });
      const dofs = generated.model.nodes.length * 2;
      if (dofs > MAX_SPARSE_Q4_DOF) throw new Error("Critical-zone reference exceeds the sparse Q4 DOF limit.");
      return { ...mesh, generated, solve, dofs,
        sprStressMap: buildCriticalZoneStressMap(generated.model, solve, "SPR"),
        extrapolatedStressMap: buildCriticalZoneStressMap(generated.model, solve, "Gauss-extrapolation-average") };
    });
    const ultimate = references[2];
    for (let referenceIndex = 0; referenceIndex < references.length; referenceIndex++) {
      const reference = references[referenceIndex];
      const strategy = ("reference-" + reference.circumferentialDivisions + "x" + reference.radialDivisions) as Q4AdaptiveCriticalZoneRow["strategy"];
      for (const radiusFactor of radiusFactors) {
        const spr = sampleCriticalZoneRing(reference.generated.model, reference.sprStressMap,
          geometry.radius * radiusFactor, angularSamples);
        const extrapolated = sampleCriticalZoneRing(reference.generated.model, reference.extrapolatedStressMap,
          geometry.radius * radiusFactor, angularSamples);
        const sprRms = Math.sqrt(spr.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples);
        const difference = spr.map((item, index) => item.hoop - extrapolated[index].hoop);
        const peakSpr = spr.reduce((best, item) => item.hoop > best.hoop ? item : best, spr[0]);
        const peakExtrapolated = extrapolated.reduce((best, item) => item.hoop > best.hoop ? item : best, extrapolated[0]);
        recoveryRows.push({
          geometryId: geometry.id, meshLabel: strategy, strategy,
          circumferentialDivisions: reference.circumferentialDivisions,
          radialDivisions: reference.radialDivisions, radiusFactor,
          sprHoopRms: sprRms,
          extrapolatedHoopRms: Math.sqrt(extrapolated.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples),
          recoveryDifferenceRmsNormalized: Math.sqrt(difference.reduce((sum, value) => sum + value ** 2, 0) / angularSamples)
            / Math.max(sprRms, Number.MIN_VALUE),
          recoveryDifferenceMaximumNormalized: Math.max(...difference.map(Math.abs)) / Math.max(sprRms, Number.MIN_VALUE),
          sprPeakHoop: peakSpr.hoop, sprPeakAngleDegrees: peakSpr.angle * 180 / Math.PI,
          extrapolatedPeakHoop: peakExtrapolated.hoop, extrapolatedPeakAngleDegrees: peakExtrapolated.angle * 180 / Math.PI
        });
      }
    }
    for (let from = 0; from < references.length - 1; from++) {
      for (const radiusFactor of radiusFactors) {
        const coarse = sampleCriticalZoneRing(references[from].generated.model, references[from].sprStressMap,
          geometry.radius * radiusFactor, angularSamples);
        const fine = sampleCriticalZoneRing(references[from + 1].generated.model, references[from + 1].sprStressMap,
          geometry.radius * radiusFactor, angularSamples);
        const fineRms = Math.sqrt(fine.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples);
        const differences = coarse.map((item, index) => item.hoop - fine[index].hoop);
        referenceConvergenceRows.push({
          geometryId: geometry.id, radiusFactor,
          fromMesh: references[from].circumferentialDivisions + "x" + references[from].radialDivisions,
          toMesh: references[from + 1].circumferentialDivisions + "x" + references[from + 1].radialDivisions,
          relativeSprFieldChange: Math.sqrt(differences.reduce((sum, value) => sum + value ** 2, 0) / angularSamples)
            / Math.max(fineRms, Number.MIN_VALUE),
          maximumDifferenceNormalizedByFineRms: Math.max(...differences.map(Math.abs)) / Math.max(fineRms, Number.MIN_VALUE)
        });
      }
    }
    for (const resolution of resolutions) {
      const baseGenerated = generateQ4PlateWithCircularHole({
        ...common,
        circumferentialDivisions: resolution.circumferentialDivisions,
        radialDivisions: resolution.radialDivisions
      });
      const baseSolve = solveQ4_2DSparse(baseGenerated.model, "plane-stress", {
        tolerance: 1e-9, preconditioner: "ichol0"
      });
      const estimate = estimateQ4StressError(baseGenerated.model, baseSolve, "plane-stress");
      const adaptive = solveQ4AdaptiveRefinementStep(baseGenerated.model, estimate, targetFraction, {},
        "plane-stress", "sparse", { tolerance: 1e-9, preconditioner: "ichol0" });
      const criticalZones = [{
        center: { x: 0, y: 0 }, innerRadius: geometry.radius,
        outerRadius: geometry.radius * 1.6, multiplier: 8
      }];
      const criticalAdaptive = solveQ4AdaptiveRefinementStep(baseGenerated.model, estimate, targetFraction, {},
        "plane-stress", "sparse", { tolerance: 1e-9, preconditioner: "ichol0" }, criticalZones);
      const targetDofs = Math.min(2 * adaptive.refinedModel.nodes.length, 2 * criticalAdaptive.refinedModel.nodes.length);
      const globalBudget = findBudgetMatchedMarkingFraction(baseGenerated.model, estimate, targetDofs, []);
      const criticalBudget = findBudgetMatchedMarkingFraction(baseGenerated.model, estimate, targetDofs, criticalZones);
      const globalBudgetStep = solveQ4AdaptiveRefinementStep(baseGenerated.model, estimate, globalBudget.fraction, {},
        "plane-stress", "sparse", { tolerance: 1e-9, preconditioner: "ichol0" });
      const criticalBudgetStep = solveQ4AdaptiveRefinementStep(baseGenerated.model, estimate, criticalBudget.fraction, {},
        "plane-stress", "sparse", { tolerance: 1e-9, preconditioner: "ichol0" }, criticalZones);
      const budgetReference = sampleCriticalZoneRing(ultimate.generated.model, ultimate.sprStressMap, geometry.radius * 1.05, angularSamples);
      const budgetError = (candidateModel: PlaneStressQ4Model, candidateSolve: PlaneStressQ4Result) => {
        const recoveredMap = buildCriticalZoneStressMap(candidateModel, candidateSolve, "SPR");
        const samples = sampleCriticalZoneRing(candidateModel, recoveredMap, geometry.radius * 1.05, angularSamples);
        const refRms = Math.sqrt(budgetReference.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples);
        return Math.sqrt(samples.reduce((sum, item, index) => sum + (item.hoop - budgetReference[index].hoop) ** 2, 0)
          / angularSamples) / Math.max(refRms, Number.MIN_VALUE);
      };
      const globalDofs = 2 * globalBudgetStep.refinedModel.nodes.length;
      const criticalDofs = 2 * criticalBudgetStep.refinedModel.nodes.length;
      budgetMatchedRows.push({
        geometryId: geometry.id, baseMesh: resolution.circumferentialDivisions + "x" + resolution.radialDivisions,
        targetDofs, globalDofs, criticalZoneDofs: criticalDofs,
        globalBudgetDeltaFraction: (globalDofs - targetDofs) / targetDofs,
        criticalZoneBudgetDeltaFraction: (criticalDofs - targetDofs) / targetDofs,
        globalMarkingFraction: globalBudget.fraction, criticalZoneMarkingFraction: criticalBudget.fraction,
        globalSelectedParentCount: globalBudgetStep.plan.closure.selectedElementIds.length,
        criticalZoneSelectedParentCount: criticalBudgetStep.plan.closure.selectedElementIds.length,
        globalNearHoleRmsError: budgetError(globalBudgetStep.refinedModel, globalBudgetStep.solve),
        criticalZoneNearHoleRmsError: budgetError(criticalBudgetStep.refinedModel, criticalBudgetStep.solve)
      });
      const uniformGenerated = generateQ4PlateWithCircularHole({
        ...common,
        circumferentialDivisions: resolution.circumferentialDivisions * 2,
        radialDivisions: resolution.radialDivisions * 2
      });
      const uniformSolve = solveQ4_2DSparse(uniformGenerated.model, "plane-stress", {
        tolerance: 1e-9, preconditioner: "ichol0"
      });
      const candidates = [
        { strategy: "base" as const, model: baseGenerated.model, solve: baseSolve },
        { strategy: "adaptive-one-cycle" as const, model: adaptive.refinedModel, solve: adaptive.solve },
        { strategy: "adaptive-critical-zone-one-cycle" as const, model: criticalAdaptive.refinedModel, solve: criticalAdaptive.solve },
        { strategy: "uniform-2x" as const, model: uniformGenerated.model, solve: uniformSolve }
      ];
      for (const candidate of candidates) {
        const candidateRecovery = {
          sprStressMap: buildCriticalZoneStressMap(candidate.model, candidate.solve, "SPR"),
          extrapolatedStressMap: buildCriticalZoneStressMap(candidate.model, candidate.solve, "Gauss-extrapolation-average")
        };
        const label = resolution.circumferentialDivisions + "x" + resolution.radialDivisions + "-" + candidate.strategy;
        for (const radiusFactor of radiusFactors) {
          const spr = sampleCriticalZoneRing(candidate.model, candidateRecovery.sprStressMap,
            geometry.radius * radiusFactor, angularSamples);
          const extrapolated = sampleCriticalZoneRing(candidate.model, candidateRecovery.extrapolatedStressMap,
            geometry.radius * radiusFactor, angularSamples);
          const reference = sampleCriticalZoneRing(ultimate.generated.model, ultimate.sprStressMap,
            geometry.radius * radiusFactor, angularSamples);
          const referenceRms = Math.sqrt(reference.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples);
          for (const [method, samples] of [
            ["SPR", spr], ["Gauss-extrapolation-average", extrapolated]
          ] as const) {
            const differences = samples.map((item, index) => item.hoop - reference[index].hoop);
            candidateReferenceErrorRows.push({
              geometryId: geometry.id,
              baseMesh: resolution.circumferentialDivisions + "x" + resolution.radialDivisions,
              strategy: candidate.strategy,
              radiusFactor,
              recovery: method,
              rmsDifferenceNormalizedByReference: Math.sqrt(differences.reduce((sum, value) => sum + value ** 2, 0)
                / angularSamples) / Math.max(referenceRms, Number.MIN_VALUE),
              maximumDifferenceNormalizedByReference: Math.max(...differences.map(Math.abs))
                / Math.max(referenceRms, Number.MIN_VALUE)
            });
          }
          const sprRms = Math.sqrt(spr.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples);
          const difference = spr.map((item, index) => item.hoop - extrapolated[index].hoop);
          const peakSpr = spr.reduce((best, item) => item.hoop > best.hoop ? item : best, spr[0]);
          const peakExtrapolated = extrapolated.reduce((best, item) => item.hoop > best.hoop ? item : best, extrapolated[0]);
          recoveryRows.push({
            geometryId: geometry.id, meshLabel: label, strategy: candidate.strategy,
            circumferentialDivisions: candidate.strategy === "uniform-2x"
              ? resolution.circumferentialDivisions * 2 : resolution.circumferentialDivisions,
            radialDivisions: candidate.strategy === "uniform-2x"
              ? resolution.radialDivisions * 2 : resolution.radialDivisions,
            radiusFactor, sprHoopRms: sprRms,
            extrapolatedHoopRms: Math.sqrt(extrapolated.reduce((sum, item) => sum + item.hoop ** 2, 0) / angularSamples),
            recoveryDifferenceRmsNormalized: Math.sqrt(difference.reduce((sum, value) => sum + value ** 2, 0)
              / angularSamples) / Math.max(sprRms, Number.MIN_VALUE),
            recoveryDifferenceMaximumNormalized: Math.max(...difference.map(Math.abs)) / Math.max(sprRms, Number.MIN_VALUE),
            sprPeakHoop: peakSpr.hoop, sprPeakAngleDegrees: peakSpr.angle * 180 / Math.PI,
            extrapolatedPeakHoop: peakExtrapolated.hoop, extrapolatedPeakAngleDegrees: peakExtrapolated.angle * 180 / Math.PI
          });
        }
      }
      const baseMesh = resolution.circumferentialDivisions + "x" + resolution.radialDivisions;
      const marking = evaluateAdaptiveMarkingAgainstReference(baseGenerated.model, baseSolve, estimate,
        adaptive.plan.closure.selectedElementIds, ultimate.generated.model, ultimate.sprStressMap,
        geometry.radius, angularSamples);
      markingRows.push({ geometryId: geometry.id, baseMesh, ...marking });
      const criticalMarking = evaluateAdaptiveMarkingAgainstReference(baseGenerated.model, baseSolve, estimate,
        criticalAdaptive.plan.closure.selectedElementIds, ultimate.generated.model, ultimate.sprStressMap,
        geometry.radius, angularSamples);
      criticalZoneMarkingRows.push({ geometryId: geometry.id, baseMesh, ...criticalMarking });
    }
  }
  return {
    definition: {
      referenceMeshes, geometries, resolutions, radiusFactors, angularSamples, targetFraction,
      solver: "sparse-IC0-PCG", maximumReferenceDofs: 2 * 128 * 33
    },
    recoveryRows,
    referenceConvergenceRows,
    candidateReferenceErrorRows,
    markingRows,
    criticalZoneMarkingRows,
    budgetMatchedRows,
    notes: [
      "Reference levels 64x16, 96x24 and 128x32 use the same finite square, polygonal hole, material, affine boundary conditions, Q4 formulation and sparse IC(0)-PCG solver.",
      "Stress is sampled at 1.05R, 1.25R and 1.5R using 48 identical physical angular points. The 1.05R ring probes the near-hole gradient; it is not a stress value on the ideal circular boundary.",
      "SPR is compared with the existing Gauss-point extrapolation plus same-material area-weighted nodal averaging. The difference is a recovery-method sensitivity diagnostic, not a proof that either method is exact.",
      "Candidate-to-reference field errors use the 128x32 SPR field at the same points. The reference uses the same Q4 family, so it remains a mesh-convergence reference, not an independent exact solution.",
      "The marking diagnostic compares the base-mesh hybrid indicator ranking with a fine-reference discrepancy sampled at the base elements' Gauss points. Spearman correlation and selectedReferenceErrorFraction measure ranking relevance, not certified estimator efficiency.",
      "criticalRingCoverageAt1_05R reports the fraction of near-hole ring points whose host base element was selected by Dörfler marking. It is a geometric coverage metric.",
      "The optional critical-zone candidate applies an annular priority from 1.0R to 1.6R with multiplier 8; this is a spatial-priority heuristic, not a goal-oriented estimator.",
      "Budget-matched candidates use a bounded binary search over the Dörfler fraction to approach a common post-closure DOF budget. Discrete refinement and 2:1 closure can prevent exact equality; actual DOFs and signed budget deltas are reported.",
      "No adaptive superiority, guaranteed convergence, certified error bound, or commercial-solver equivalence is inferred from this study."
    ]
  };
}
