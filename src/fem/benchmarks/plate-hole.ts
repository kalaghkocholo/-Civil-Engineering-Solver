import type { PlaneStressCSTModel } from "../../domain/model";
import { solvePlaneStressCST, type PlaneStressCSTResult } from "../plane-stress-cst";
import { solvePlaneStressCSTSparse } from "../plane-stress-cst-sparse";
import { recoverCSTNodalStress } from "../stress-recovery";

export type PlateHoleBenchmarkOptions = {
  radius?: number;
  halfWidth?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  radialBias?: number;
  farFieldStress?: number;
  E?: number;
  nu?: number;
  thickness?: number;
};

export type PlateHoleBenchmarkDefinition = {
  radius: number;
  halfWidth: number;
  circumferentialDivisions: number;
  radialDivisions: number;
  farFieldStress: number;
  E: number;
  nu: number;
  thickness: number;
};

export type KirschPolarStress = { sigmaRR: number; sigmaThetaTheta: number; tauRTheta: number };

export type PlateHoleBenchmarkEvaluation = {
  elementId: string;
  centroid: { x: number; y: number };
  radiusAtSample: number;
  angleRadians: number;
  finiteElementHoopStress: number;
  kirschHoopStress: number;
  absoluteError: number;
  relativeError: number;
};

export function kirschPolarStress(
  radius: number, angleRadians: number, holeRadius: number, farFieldStress: number
): KirschPolarStress {
  if (![radius, angleRadians, holeRadius, farFieldStress].every(Number.isFinite)
    || radius < holeRadius || holeRadius <= 0 || !Number.isFinite(farFieldStress)) {
    throw new Error("Kirsch evaluation requires finite values and a sample radius at or outside a positive hole radius.");
  }
  const q = (holeRadius / radius) ** 2;
  const cos2 = Math.cos(2 * angleRadians);
  const sin2 = Math.sin(2 * angleRadians);
  return {
    sigmaRR: farFieldStress / 2 * (1 - q) + farFieldStress / 2 * (1 - 4 * q + 3 * q * q) * cos2,
    sigmaThetaTheta: farFieldStress / 2 * (1 + q) - farFieldStress / 2 * (1 + 3 * q * q) * cos2,
    tauRTheta: -farFieldStress / 2 * (1 + 2 * q - 3 * q * q) * sin2
  };
}

export function kirschHoleBoundaryHoopStress(angleRadians: number, farFieldStress: number): number {
  if (!Number.isFinite(angleRadians) || !Number.isFinite(farFieldStress)) {
    throw new Error("Kirsch boundary stress inputs must be finite.");
  }
  return farFieldStress * (1 - 2 * Math.cos(2 * angleRadians));
}

export function generatePlateWithCircularHole(
  options: PlateHoleBenchmarkOptions = {}
): { model: PlaneStressCSTModel; definition: PlateHoleBenchmarkDefinition } {
  const definition: PlateHoleBenchmarkDefinition = {
    radius: options.radius ?? 1,
    halfWidth: options.halfWidth ?? 8,
    circumferentialDivisions: options.circumferentialDivisions ?? 16,
    radialDivisions: options.radialDivisions ?? 6,
    farFieldStress: options.farFieldStress ?? 1e6,
    E: options.E ?? 210e9,
    nu: options.nu ?? 0.3,
    thickness: options.thickness ?? 0.01
  };
  const { radius, halfWidth, circumferentialDivisions: nTheta, radialDivisions: nRadial,
    farFieldStress, E, nu, thickness } = definition;
  const radialBias = options.radialBias ?? 2.5;
  if (![radius, halfWidth, farFieldStress, E, nu, thickness, radialBias].every(Number.isFinite)
    || radius <= 0 || halfWidth <= radius || E <= 0 || thickness <= 0
    || nu <= -1 || nu >= 0.5 || radialBias < 1) {
    throw new Error("Plate-with-hole benchmark requires positive dimensions/material properties, -1 < nu < 0.5 and radial bias >= 1.");
  }
  if (!Number.isInteger(nTheta) || nTheta < 8 || nTheta % 8 !== 0
    || !Number.isInteger(nRadial) || nRadial < 2) {
    throw new Error("Circumferential divisions must be a multiple of 8 (at least 8); radial divisions must be an integer >= 2.");
  }
  if (nTheta * (nRadial + 1) > 5_000) {
    throw new Error("Generated benchmark exceeds the sparse solver safety limit of 5,000 nodes (10,000 DOFs).");
  }

  const nodes: PlaneStressCSTModel["nodes"] = [];
  const nodeId = (radialIndex: number, angularIndex: number) => `N${radialIndex}_${angularIndex}`;
  for (let radialIndex = 0; radialIndex <= nRadial; radialIndex++) {
    const fraction = (radialIndex / nRadial) ** radialBias;
    for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
      const theta = 2 * Math.PI * angularIndex / nTheta;
      const cosine = Math.cos(theta), sine = Math.sin(theta);
      const squareRadius = halfWidth / Math.max(Math.abs(cosine), Math.abs(sine));
      const radialDistance = radius + fraction * (squareRadius - radius);
      nodes.push({
        id: nodeId(radialIndex, angularIndex),
        x: radialDistance * cosine,
        y: radialDistance * sine
      });
    }
  }

  const elements: PlaneStressCSTModel["elements"] = [];
  for (let radialIndex = 0; radialIndex < nRadial; radialIndex++) {
    for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
      const next = (angularIndex + 1) % nTheta;
      const innerA = nodeId(radialIndex, angularIndex);
      const innerB = nodeId(radialIndex, next);
      const outerA = nodeId(radialIndex + 1, angularIndex);
      const outerB = nodeId(radialIndex + 1, next);
      elements.push({ id: `T${elements.length + 1}`, nodes: [innerA, outerA, outerB], material: "Benchmark material" });
      elements.push({ id: `T${elements.length + 1}`, nodes: [innerA, outerB, innerB], material: "Benchmark material" });
    }
  }

  const supports: PlaneStressCSTModel["supports"] = [];
  for (let angularIndex = 0; angularIndex < nTheta; angularIndex++) {
    const node = nodes.find(item => item.id === nodeId(nRadial, angularIndex))!;
    supports.push({
      node: node.id,
      ux: farFieldStress * node.x / E,
      uy: -nu * farFieldStress * node.y / E
    });
  }

  return {
    definition,
    model: {
      nodes,
      materials: [{ id: "Benchmark material", E, nu, thickness }],
      elements,
      loads: [],
      supports
    }
  };
}

export function evaluateKirschBenchmark(
  model: PlaneStressCSTModel,
  result: PlaneStressCSTResult,
  definition: PlateHoleBenchmarkDefinition,
  targetAngleRadians = Math.PI / 2
): PlateHoleBenchmarkEvaluation {
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const candidates: { id: string; x: number; y: number; angle: number; angleDifference: number; radius: number; sx: number; sy: number; txy: number }[] = [];
  for (const element of model.elements) {
    const nodes = element.nodes.map(id => nodeById.get(id));
    if (nodes.some(node => !node)) continue;
    const [a, b, c] = nodes as NonNullable<typeof nodes[number]>[];
    const x = (a.x + b.x + c.x) / 3;
    const y = (a.y + b.y + c.y) / 3;
    const radius = Math.hypot(x, y);
    let angle = Math.atan2(y, x);
    while (angle - targetAngleRadians > Math.PI) angle -= 2 * Math.PI;
    while (angle - targetAngleRadians < -Math.PI) angle += 2 * Math.PI;
    const stress = result.elements[element.id]?.stress;
    if (!stress) continue;
    candidates.push({
      id: element.id, x, y, angle, angleDifference: Math.abs(angle - targetAngleRadians),
      radius, sx: stress.sx, sy: stress.sy, txy: stress.txy
    });
  }
  const angularWindow = 2 * Math.PI / definition.circumferentialDivisions * 1.25;
  const nearAngle = candidates.filter(candidate => candidate.angleDifference <= angularWindow);
  const pool = nearAngle.length ? nearAngle : candidates;
  const selected = [...pool].sort((a, b) =>
    nearAngle.length
      ? a.radius - b.radius || a.angleDifference - b.angleDifference
      : a.angleDifference - b.angleDifference || a.radius - b.radius
  )[0];
  if (!selected) throw new Error("No valid solved element was found for the Kirsch comparison.");
  const { x, y, radius, angle, sx, sy, txy } = selected;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const finiteElementHoopStress = sx * sin * sin + sy * cos * cos - 2 * txy * sin * cos;
  const exact = kirschPolarStress(radius, angle, definition.radius, definition.farFieldStress).sigmaThetaTheta;
  const absoluteError = Math.abs(finiteElementHoopStress - exact);
  return {
    elementId: selected.id,
    centroid: { x, y },
    radiusAtSample: radius,
    angleRadians: angle,
    finiteElementHoopStress,
    kirschHoopStress: exact,
    absoluteError,
    relativeError: Math.abs(exact) > 1e-12 ? absoluteError / Math.abs(exact) : Number.NaN
  };
}


export type KirschPointComparison = {
  elementId: string;
  point: { x: number; y: number };
  radius: number;
  angleRadians: number;
  finiteElementHoopStress: number;
  kirschHoopStress: number;
  absoluteError: number;
  relativeError: number;
};

export function evaluateKirschAtPoint(
  model: PlaneStressCSTModel,
  result: PlaneStressCSTResult,
  definition: PlateHoleBenchmarkDefinition,
  point: { x: number; y: number }
): KirschPointComparison {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error("Kirsch sample point coordinates must be finite.");
  }
  const radius = Math.hypot(point.x, point.y);
  const angle = Math.atan2(point.y, point.x);
  if (radius <= definition.radius) throw new Error("Kirsch sample point must lie outside the circular hole.");
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const tolerance = 1e-10;
  let selected: { id: string; sx: number; sy: number; txy: number; margin: number } | null = null;
  for (const element of model.elements) {
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) continue;
    const [a, b, c] = vertices as NonNullable<typeof vertices[number]>[];
    const denominator = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (denominator === 0) continue;
    const wa = ((b.y - c.y) * (point.x - c.x) + (c.x - b.x) * (point.y - c.y)) / denominator;
    const wb = ((c.y - a.y) * (point.x - c.x) + (a.x - c.x) * (point.y - c.y)) / denominator;
    const wc = 1 - wa - wb;
    if (wa < -tolerance || wb < -tolerance || wc < -tolerance
      || wa > 1 + tolerance || wb > 1 + tolerance || wc > 1 + tolerance) continue;
    const stress = result.elements[element.id]?.stress;
    if (!stress) continue;
    const margin = Math.min(wa, wb, wc);
    if (!selected || margin > selected.margin) {
      selected = { id: element.id, ...stress, margin };
    }
  }
  if (!selected) throw new Error(`No solved CST element contains the Kirsch sample point (${point.x}, ${point.y}).`);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const finiteElementHoopStress = selected.sx * sin * sin + selected.sy * cos * cos - 2 * selected.txy * sin * cos;
  const kirschHoopStress = kirschPolarStress(radius, angle, definition.radius, definition.farFieldStress).sigmaThetaTheta;
  const absoluteError = Math.abs(finiteElementHoopStress - kirschHoopStress);
  return {
    elementId: selected.id, point: { ...point }, radius, angleRadians: angle,
    finiteElementHoopStress, kirschHoopStress, absoluteError,
    relativeError: Math.abs(kirschHoopStress) > 1e-12
      ? absoluteError / Math.abs(kirschHoopStress) : Number.NaN
  };
}

export type KirschConvergenceRow = {
  circumferentialDivisions: number;
  radialDivisions: number;
  nodes: number;
  elements: number;
  dofs: number;
  sampleRadius: number;
  sampleCount: number;
  rmsRelativeError: number;
  maximumRelativeError: number;
};

/**
 * Compares all meshes at the same physical points on a sampling ring.
 * This is a pointwise stress-field convergence diagnostic, not an energy-norm proof.
 */
export function runKirschConvergenceStudy(
  resolutions: { circumferentialDivisions: number; radialDivisions: number }[] = [
    { circumferentialDivisions: 8, radialDivisions: 3 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 5 }
  ],
  sampleRadius = 1.25,
  sampleCount = 16
): KirschConvergenceRow[] {
  if (resolutions.length < 2) throw new Error("A convergence study requires at least two mesh resolutions.");
  if (!Number.isFinite(sampleRadius) || sampleRadius <= 1 || !Number.isInteger(sampleCount) || sampleCount < 4) {
    throw new Error("Kirsch sampling radius must exceed the default unit hole radius and sample count must be an integer >= 4.");
  }
  return resolutions.map(resolution => {
    const { model, definition } = generatePlateWithCircularHole(resolution);
    const result = solvePlaneStressCST(model);
    const comparisons = Array.from({ length: sampleCount }, (_, index) => {
      const angle = 2 * Math.PI * (index + 0.371) / sampleCount;
      return evaluateKirschAtPoint(model, result, definition, {
        x: sampleRadius * Math.cos(angle),
        y: sampleRadius * Math.sin(angle)
      });
    });
    const errorSquared = comparisons.reduce((sum, item) => sum + item.absoluteError ** 2, 0);
    const exactSquared = comparisons.reduce((sum, item) => sum + item.kirschHoopStress ** 2, 0);
    const relativeErrors = comparisons.map(item => item.relativeError);
    return {
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      dofs: model.nodes.length * 2,
      sampleRadius,
      sampleCount,
      rmsRelativeError: exactSquared > 0 ? Math.sqrt(errorSquared / exactSquared) : Number.NaN,
      maximumRelativeError: Math.max(...relativeErrors)
    };
  });
}


export type KirschDomainSizeRow = {
  halfWidth: number;
  domainToHoleRatio: number;
  circumferentialDivisions: number;
  radialDivisions: number;
  nodes: number;
  elements: number;
  dofs: number;
  sampleRadius: number;
  sampleCount: number;
  rmsRelativeError: number;
  maximumNormalizedError: number;
  freeDofResidual: number;
  forceBalance: number;
  /** Relative sampled FE hoop-stress change against the largest tested domain. */
  rmsSampledStressChangeFromLargestDomain: number;
};

/**
 * Isolates finite outer-domain effects by holding the mesh resolution and
 * physical sample coordinates fixed while changing only the square half-width.
 * CST stresses are element-constant; each target coordinate is evaluated in
 * the containing element, without moving the analytical comparison point.
 */
export function runKirschDomainSizeStudy(
  halfWidths: number[] = [4, 6, 8],
  resolution: { circumferentialDivisions: number; radialDivisions: number } = {
    circumferentialDivisions: 8, radialDivisions: 3
  },
  sampleRadius = 1.25,
  sampleCount = 16,
  baseOptions: Omit<PlateHoleBenchmarkOptions,
    "halfWidth" | "circumferentialDivisions" | "radialDivisions"> = {}
): KirschDomainSizeRow[] {
  const holeRadius = baseOptions.radius ?? 1;
  if (halfWidths.length < 2 || halfWidths.some(width =>
    !Number.isFinite(width) || width <= sampleRadius || width <= holeRadius)
    || !Number.isFinite(sampleRadius) || sampleRadius <= holeRadius
    || !Number.isInteger(sampleCount) || sampleCount < 4) {
    throw new Error("Kirsch domain-size study requires at least two domains larger than the fixed sampling ring and a valid sample count.");
  }
  if (!Number.isInteger(resolution.circumferentialDivisions)
    || resolution.circumferentialDivisions < 8 || resolution.circumferentialDivisions % 8 !== 0
    || !Number.isInteger(resolution.radialDivisions) || resolution.radialDivisions < 2) {
    throw new Error("Kirsch domain-size study requires a valid fixed mesh resolution.");
  }
  const studies = halfWidths.map(halfWidth => {
    const { model, definition } = generatePlateWithCircularHole({
      ...baseOptions, halfWidth, ...resolution
    });
    const result = solvePlaneStressCST(model);
    const comparisons = Array.from({ length: sampleCount }, (_, index) => {
      const angle = 2 * Math.PI * (index + 0.371) / sampleCount;
      return evaluateKirschAtPoint(model, result, definition, {
        x: sampleRadius * Math.cos(angle),
        y: sampleRadius * Math.sin(angle)
      });
    });
    const squaredError = comparisons.reduce((sum, item) => sum + item.absoluteError ** 2, 0);
    const squaredReference = comparisons.reduce((sum, item) => sum + item.kirschHoopStress ** 2, 0);
    const maximumNormalizedError = Math.max(...comparisons.map(item =>
      item.absoluteError / Math.max(Math.abs(item.kirschHoopStress), 1e-6 * definition.farFieldStress)
    ));
    return {
      halfWidth,
      domainToHoleRatio: halfWidth / definition.radius,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      dofs: model.nodes.length * 2,
      sampleRadius,
      sampleCount,
      rmsRelativeError: squaredReference > 0 ? Math.sqrt(squaredError / squaredReference) : Number.NaN,
      maximumNormalizedError,
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance.resultant,
      sampledHoopStresses: comparisons.map(item => item.finiteElementHoopStress)
    };
  });
  const largestDomain = studies.reduce((largest, study) =>
    study.halfWidth > largest.halfWidth ? study : largest
  );
  const referenceNorm = Math.sqrt(largestDomain.sampledHoopStresses.reduce(
    (sum, value) => sum + value * value, 0
  ));
  return studies.map(study => {
    const differences = study.sampledHoopStresses.map((value, index) =>
      value - largestDomain.sampledHoopStresses[index]
    );
    const differenceNorm = Math.sqrt(differences.reduce((sum, value) => sum + value * value, 0));
    const { sampledHoopStresses: _samples, ...row } = study;
    return {
      ...row,
      rmsSampledStressChangeFromLargestDomain: referenceNorm > 0
        ? differenceNorm / referenceNorm : Number.NaN
    };
  });
}

export type KirschRecoveryConvergenceRow = {
  circumferentialDivisions:number; radialDivisions:number; nodes:number; elements:number; dofs:number;
  sampleRadius:number; sampleCount:number; rawElementRmsRelativeError:number; averagedNodalRmsRelativeError:number;
  rawElementMaximumNormalizedError:number; averagedNodalMaximumNormalizedError:number; maxSmoothingDeltaPa:number;
};

/** Compare element-constant and material-region averaged CST stress at identical physical points. */
export function runKirschStressRecoveryStudy(
  resolutions:{circumferentialDivisions:number;radialDivisions:number}[]=[
    {circumferentialDivisions:8,radialDivisions:3},{circumferentialDivisions:16,radialDivisions:4},{circumferentialDivisions:24,radialDivisions:5}
  ],sampleRadius=1.25,sampleCount=16,
  baseOptions:Omit<PlateHoleBenchmarkOptions,"circumferentialDivisions"|"radialDivisions">={}
):KirschRecoveryConvergenceRow[]{
  if(resolutions.length<2||!Number.isFinite(sampleRadius)||sampleRadius<=(baseOptions.radius??1)||!Number.isInteger(sampleCount)||sampleCount<4)
    throw new Error("Stress-recovery study requires at least two resolutions, a sample ring outside the hole and at least four samples.");
  return resolutions.map(resolution=>{
    const {model,definition}=generatePlateWithCircularHole({...baseOptions,...resolution});
    const result=solvePlaneStressCST(model),recovery=recoverCSTNodalStress(model,result);
    const recoveredByElementNode=new Map(recovery.contributions.map(item=>[item.elementId+"::"+item.nodeId,item.averagedState.stress]));
    const nodeById=new Map(model.nodes.map(node=>[node.id,node]));
    const rawErrors:number[]=[],averagedErrors:number[]=[],rawNormalized:number[]=[],averagedNormalized:number[]=[],exactSquares:number[]=[];
    for(let index=0;index<sampleCount;index++){
      const angle=2*Math.PI*(index+0.371)/sampleCount,point={x:sampleRadius*Math.cos(angle),y:sampleRadius*Math.sin(angle)};
      const exact=kirschPolarStress(sampleRadius,angle,definition.radius,definition.farFieldStress).sigmaThetaTheta;
      const raw=evaluateKirschAtPoint(model,result,definition,point).finiteElementHoopStress;
      let selected:{elementId:string;nodes:string[];weights:number[];margin:number}|null=null;
      for(const element of model.elements){
        const vertices=element.nodes.map(id=>nodeById.get(id));if(vertices.some(node=>!node))continue;
        const [a,b,c]=vertices as NonNullable<typeof vertices[number]>[];
        const denominator=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);if(Math.abs(denominator)<1e-20)continue;
        const wa=((b.y-c.y)*(point.x-c.x)+(c.x-b.x)*(point.y-c.y))/denominator;
        const wb=((c.y-a.y)*(point.x-c.x)+(a.x-c.x)*(point.y-c.y))/denominator,wc=1-wa-wb;
        if(Math.min(wa,wb,wc)<-1e-10)continue;
        const margin=Math.min(wa,wb,wc);if(!selected||margin>selected.margin)selected={elementId:element.id,nodes:element.nodes,weights:[wa,wb,wc],margin};
      }
      if(!selected)throw new Error("No CST element contains a fixed stress-recovery sample point.");
      const states=selected.nodes.map(id=>recoveredByElementNode.get(selected!.elementId+"::"+id));
      if(states.some(state=>!state))throw new Error("Stress-recovery benchmark is missing element-nodal averaged values.");
      const sx=selected.weights.reduce((sum,w,i)=>sum+w*states[i]!.sx,0),sy=selected.weights.reduce((sum,w,i)=>sum+w*states[i]!.sy,0);
      const txy=selected.weights.reduce((sum,w,i)=>sum+w*states[i]!.txy,0),sin=Math.sin(angle),cos=Math.cos(angle);
      const averaged=sx*sin*sin+sy*cos*cos-2*txy*sin*cos,floor=1e-6*definition.farFieldStress;
      rawErrors.push((raw-exact)**2);averagedErrors.push((averaged-exact)**2);exactSquares.push(exact*exact);
      rawNormalized.push(Math.abs(raw-exact)/Math.max(Math.abs(exact),floor));
      averagedNormalized.push(Math.abs(averaged-exact)/Math.max(Math.abs(exact),floor));
    }
    const exactNorm=Math.sqrt(exactSquares.reduce((sum,value)=>sum+value,0));
    return {
      circumferentialDivisions:resolution.circumferentialDivisions,radialDivisions:resolution.radialDivisions,
      nodes:model.nodes.length,elements:model.elements.length,dofs:model.nodes.length*2,sampleRadius,sampleCount,
      rawElementRmsRelativeError:exactNorm>0?Math.sqrt(rawErrors.reduce((a,b)=>a+b,0))/exactNorm:Number.NaN,
      averagedNodalRmsRelativeError:exactNorm>0?Math.sqrt(averagedErrors.reduce((a,b)=>a+b,0))/exactNorm:Number.NaN,
      rawElementMaximumNormalizedError:Math.max(...rawNormalized),averagedNodalMaximumNormalizedError:Math.max(...averagedNormalized),
      maxSmoothingDeltaPa:recovery.maxSmoothingDeltaNorm
    };
  });
}


export type CSTSparseScalingResolution = {
  circumferentialDivisions: number;
  radialDivisions: number;
};

export type CSTSparseScalingRow = {
  circumferentialDivisions: number;
  radialDivisions: number;
  nodes: number;
  elements: number;
  dofs: number;
  elapsedMs: number;
  iterations: number;
  relativeResidual: number;
  freeDofResidual: number;
  forceBalance: number;
  forceBalanceRelative: number;
};

/**
 * Measures CST sparse-PCG scaling on a reproducible plate-with-hole family.
 * Timings are observational (environment-dependent); residual and equilibrium
 * metrics are retained so faster but less accurate runs are not rewarded.
 */
export function runCSTSparseScalingStudy(
  resolutions: CSTSparseScalingResolution[] = [
    { circumferentialDivisions: 8, radialDivisions: 2 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 }
  ],
  options: Omit<PlateHoleBenchmarkOptions, "circumferentialDivisions" | "radialDivisions"> = {}
): CSTSparseScalingRow[] {
  if (resolutions.length < 2) {
    throw new Error("CST sparse scaling study requires at least two mesh resolutions.");
  }
  return resolutions.map(resolution => {
    const generated = generatePlateWithCircularHole({
      ...options,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions
    });
    const { model } = generated;
    const started = performance.now();
    const result = solvePlaneStressCSTSparse(model, { tolerance: 1e-9 });
    const elapsedMs = performance.now() - started;
    const appliedScale = 2 * generated.definition.halfWidth
      * generated.definition.thickness * generated.definition.farFieldStress;
    return {
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions,
      nodes: model.nodes.length,
      elements: model.elements.length,
      dofs: model.nodes.length * 2,
      elapsedMs,
      iterations: result.solver.iterations,
      relativeResidual: result.solver.relativeResidual,
      freeDofResidual: result.freeDofResidual,
      forceBalance: result.forceBalance.resultant,
      forceBalanceRelative: appliedScale > 0
        ? result.forceBalance.resultant / appliedScale : Number.NaN
    };
  });
}
