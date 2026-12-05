import type { Node2D, PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { recoverQ4NodalStress } from "../stress-recovery";
import { computeObservedOrder, type ObservedOrderResult } from "../observed-order";
import { kirschPolarStress } from "./plate-hole";

export type Q4KirschOptions = {
  radius?: number;
  halfWidth?: number;
  circumferentialDivisions?: number;
  radialDivisions?: number;
  radialBias?: number;
  farFieldStress?: number;
  E?: number;
  nu?: number;
  thickness?: number;
  sampleRadius?: number;
  sampleCount?: number;
};
export type Q4KirschSample = {
  elementId: string;
  gaussPoint: number;
  x: number;
  y: number;
  radius: number;
  angleRadians: number;
  targetX: number;
  targetY: number;
  samplingDistance: number;
  finiteElementHoopStress: number;
  kirschHoopStress: number;
  relativeError: number;
};
export type Q4KirschStudy = {
  definition: Required<Q4KirschOptions>;
  nodes: number;
  elements: number;
  dofs: number;
  maxDisplacement: number;
  reactionResultant: number;
  elapsedMs: number;
  iterations: number;
  relativeResidual: number;
  forceBalance: number;
  forceBalanceRelative: number;
  freeDofResidual: number;
  rmsRelativeError: number;
  maximumRelativeError: number;
  samples: Q4KirschSample[];
  limitations: string[];
};

function validate(options: Required<Q4KirschOptions>): void {
  if (![options.radius, options.halfWidth, options.radialBias, options.farFieldStress, options.E,
    options.nu, options.thickness, options.sampleRadius].every(Number.isFinite)
    || options.radius <= 0 || options.halfWidth <= options.radius || options.radialBias < 1
    || options.E <= 0 || options.thickness <= 0 || options.nu <= -1 || options.nu >= 0.5
    || options.sampleRadius <= options.radius || options.sampleRadius >= options.halfWidth
    || options.farFieldStress <= 0) {
    throw new Error("Q4 Kirsch benchmark requires valid finite geometry, material, load and sampling parameters.");
  }
  if (!Number.isSafeInteger(options.circumferentialDivisions) || options.circumferentialDivisions < 8
    || options.circumferentialDivisions % 8 !== 0 || !Number.isSafeInteger(options.radialDivisions)
    || options.radialDivisions < 2 || !Number.isSafeInteger(options.sampleCount) || options.sampleCount < 8) {
    throw new Error("Q4 Kirsch benchmark requires circumferential divisions multiple of 8, radial divisions >= 2 and sample count >= 8.");
  }
  if (options.circumferentialDivisions * (options.radialDivisions + 1) > 5_000) {
    throw new Error("Q4 Kirsch mesh exceeds the 5,000-node / 10,000-DOF sparse solver guard.");
  }
}

export function generateQ4PlateWithCircularHole(options: Q4KirschOptions = {}): {
  model: PlaneStressQ4Model;
  definition: Required<Q4KirschOptions>;
} {
  const definition: Required<Q4KirschOptions> = {
    radius: options.radius ?? 1,
    halfWidth: options.halfWidth ?? 8,
    circumferentialDivisions: options.circumferentialDivisions ?? 32,
    radialDivisions: options.radialDivisions ?? 12,
    radialBias: options.radialBias ?? 2.5,
    farFieldStress: options.farFieldStress ?? 1e6,
    E: options.E ?? 210e9,
    nu: options.nu ?? 0.3,
    thickness: options.thickness ?? 0.01,
    sampleRadius: options.sampleRadius ?? 1.25,
    sampleCount: options.sampleCount ?? 24
  };
  validate(definition);
  const { radius, halfWidth, circumferentialDivisions: nTheta, radialDivisions: nRadial,
    radialBias, farFieldStress, E, nu, thickness } = definition;
  const nodes: Node2D[] = [];
  const nodeId = (radial: number, angular: number) => "R" + radial + "_" + angular;
  for (let radial = 0; radial <= nRadial; radial++) {
    const fraction = (radial / nRadial) ** radialBias;
    for (let angular = 0; angular < nTheta; angular++) {
      const theta = 2 * Math.PI * angular / nTheta;
      const cosine = Math.cos(theta), sine = Math.sin(theta);
      const outerRadius = halfWidth / Math.max(Math.abs(cosine), Math.abs(sine));
      const r = radius + fraction * (outerRadius - radius);
      nodes.push({ id: nodeId(radial, angular), x: r * cosine, y: r * sine });
    }
  }
  const elements: PlaneStressQ4Model["elements"] = [];
  for (let radial = 0; radial < nRadial; radial++) {
    for (let angular = 0; angular < nTheta; angular++) {
      const next = (angular + 1) % nTheta;
      elements.push({
        id: "Q" + (elements.length + 1),
        nodes: [nodeId(radial, angular), nodeId(radial + 1, angular),
          nodeId(radial + 1, next), nodeId(radial, next)],
        material: "Kirsch benchmark material"
      });
    }
  }
  const supports = nodes.filter((_, index) => Math.floor(index / nTheta) === nRadial).map(node => ({
    node: node.id,
    ux: farFieldStress * node.x / E,
    uy: -nu * farFieldStress * node.y / E
  }));
  return {
    definition,
    model: {
      nodes,
      elements,
      materials: [{ id: "Kirsch benchmark material", E, nu, thickness }],
      loads: [],
      supports,
      edgeTractions: [],
      bodyForces: []
    }
  };
}

/**
 * Q4 stress-field comparison against the independent infinite-plate Kirsch solution.
 * The square outer boundary is prescribed with the remote uniaxial affine displacement;
 * finite-boundary effects and polygonal hole approximation remain in the reported error.
 */
export function runQ4KirschBenchmark(options: Q4KirschOptions = {}): Q4KirschStudy {
  const generated = generateQ4PlateWithCircularHole(options);
  const { model, definition } = generated;
  const started = performance.now();
  const result = solveQ4_2DSparse(model, "plane-stress", { tolerance: 1e-9 });
  const elapsedMs = performance.now() - started;
  const nodeById = new Map(model.nodes.map(node => [node.id, node]));
  const gaussPoints: { elementId: string; gaussPoint: number; x: number; y: number; sx: number; sy: number; txy: number }[] = [];
  for (const element of model.elements) {
    const vertices = element.nodes.map(id => nodeById.get(id));
    if (vertices.some(node => !node)) throw new Error("Q4 Kirsch element contains a missing node.");
    const points = vertices as [Node2D, Node2D, Node2D, Node2D];
    const state = result.elements[element.id];
    for (const [pointIndex, point] of state.integrationPoints.entries()) {
      const shape = q4ShapeFunctions(point.xi, point.eta);
      const x = shape.reduce((sum, value, index) => sum + value * points[index].x, 0);
      const y = shape.reduce((sum, value, index) => sum + value * points[index].y, 0);
      gaussPoints.push({
        elementId: element.id, gaussPoint: pointIndex + 1, x, y,
        sx: point.stress.sx, sy: point.stress.sy, txy: point.stress.txy
      });
    }
  }
  const samples = Array.from({ length: definition.sampleCount }, (_, index): Q4KirschSample => {
    const angle = 2 * Math.PI * (index + 0.371) / definition.sampleCount;
    const targetX = definition.sampleRadius * Math.cos(angle);
    const targetY = definition.sampleRadius * Math.sin(angle);
    let nearest = gaussPoints[0];
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const point of gaussPoints) {
      const distance = Math.hypot(point.x - targetX, point.y - targetY);
      if (distance < nearestDistance) { nearest = point; nearestDistance = distance; }
    }
    if (!nearest) throw new Error("Q4 Kirsch benchmark has no Gauss-point stress samples.");
    const radius = Math.hypot(nearest.x, nearest.y);
    const sampleAngle = Math.atan2(nearest.y, nearest.x);
    const sin = Math.sin(sampleAngle), cos = Math.cos(sampleAngle);
    const finiteElementHoopStress = nearest.sx * sin * sin + nearest.sy * cos * cos
      - 2 * nearest.txy * sin * cos;
    const kirschHoopStress = kirschPolarStress(radius, sampleAngle, definition.radius, definition.farFieldStress).sigmaThetaTheta;
    const relativeError = Math.abs(finiteElementHoopStress - kirschHoopStress)
      / Math.max(Math.abs(kirschHoopStress), 1e-12 * definition.farFieldStress);
    return {
      elementId: nearest.elementId, gaussPoint: nearest.gaussPoint, x: nearest.x, y: nearest.y, radius, angleRadians: sampleAngle,
      targetX, targetY, samplingDistance: nearestDistance,
      finiteElementHoopStress, kirschHoopStress, relativeError
    };
  });
  const squaredError = samples.reduce((sum, sample) => sum + (sample.finiteElementHoopStress - sample.kirschHoopStress) ** 2, 0);
  const squaredReference = samples.reduce((sum, sample) => sum + sample.kirschHoopStress ** 2, 0);
  return {
    definition,
    nodes: model.nodes.length,
    elements: model.elements.length,
    dofs: model.nodes.length * 2,
    maxDisplacement: result.maxDisplacement,
    reactionResultant: Math.hypot(
      model.supports.reduce((sum, support) => sum + (result.reactions[support.node]?.rx ?? 0), 0),
      model.supports.reduce((sum, support) => sum + (result.reactions[support.node]?.ry ?? 0), 0)
    ),
    elapsedMs,
    iterations: result.solver.iterations,
    relativeResidual: result.solver.relativeResidual,
    forceBalance: result.forceBalance.resultant,
    forceBalanceRelative: result.forceBalance.resultant / (2 * definition.halfWidth * definition.thickness * definition.farFieldStress),
    freeDofResidual: result.freeDofResidual,
    rmsRelativeError: squaredReference > 0 ? Math.sqrt(squaredError / squaredReference) : Number.NaN,
    maximumRelativeError: Math.max(...samples.map(sample => sample.relativeError)),
    samples,
    limitations: [
      "Kirsch is the infinite-domain analytical solution; the finite square boundary is prescribed with remote uniform uniaxial displacement.",
      "The circular hole is represented by straight-sided Q4 facets, and stresses are sampled at the nearest 2×2 Gauss point rather than extrapolated to the physical sample point.",
      "This is an independent analytical stress-field diagnostic, not a code-compliance check or safety certification."
    ]
  };
}


export type Q4KirschConvergenceResolution = {
  circumferentialDivisions: number;
  radialDivisions: number;
};
export type Q4KirschConvergenceChange = {
  fromMesh: string;
  toMesh: string;
  sampledHoopStressRelativeChange: number;
  maximumDisplacementRelativeChange: number;
  supportReactionRelativeChange: number;
};
export type Q4KirschConvergenceStudy = {
  rows: Q4KirschStudy[];
  changes: Q4KirschConvergenceChange[];
  /** Dimensionless resolution proxy 1/sqrt(n_theta * n_radial), not a measured element diameter. */
  resolutionProxy: number[];
  /** Measured maximum edge length in the first annular Q4 layer for each mesh. */
  nearHoleCharacteristicSize: number[];
  /** Least-squares log(error)-log(h) fit using the measured near-hole edge length. */
  observedOrder: ObservedOrderResult | null;
  observedOrderNote: string;
  note: string;
};

/**
 * Runs independent Kirsch comparisons on multiple Q4 mesh resolutions.
 * The same physical geometry, material, loading, constraints and sampling
 * ring are retained. Pairwise changes compare like-indexed angular samples;
 * nearest-Gauss-point offsets remain a source of spatial sampling error.
 */
export function runQ4KirschConvergenceStudy(
  resolutions: Q4KirschConvergenceResolution[] = [
    { circumferentialDivisions: 16, radialDivisions: 6 },
    { circumferentialDivisions: 32, radialDivisions: 10 },
    { circumferentialDivisions: 48, radialDivisions: 14 }
  ],
  options: Omit<Q4KirschOptions, "circumferentialDivisions" | "radialDivisions"> = {}
): Q4KirschConvergenceStudy {
  if (resolutions.length < 2) throw new Error("Q4 Kirsch convergence study requires at least two mesh resolutions.");
  for (let index = 0; index < resolutions.length; index++) {
    const current = resolutions[index];
    if (!Number.isSafeInteger(current.circumferentialDivisions)
      || !Number.isSafeInteger(current.radialDivisions)
      || current.circumferentialDivisions < 8 || current.circumferentialDivisions % 8 !== 0
      || current.radialDivisions < 2) {
      throw new Error("Q4 convergence resolutions must use valid circumferential and radial divisions.");
    }
    if (index > 0 && (current.circumferentialDivisions < resolutions[index - 1].circumferentialDivisions
      || current.radialDivisions < resolutions[index - 1].radialDivisions
      || (current.circumferentialDivisions === resolutions[index - 1].circumferentialDivisions
        && current.radialDivisions === resolutions[index - 1].radialDivisions))) {
      throw new Error("Q4 convergence resolutions must refine at least one direction without coarsening either direction.");
    }
  }
  const rows = resolutions.map(resolution => runQ4KirschBenchmark({
    ...options,
    circumferentialDivisions: resolution.circumferentialDivisions,
    radialDivisions: resolution.radialDivisions
  }));
  const relativeChange = (previous: number, current: number) =>
    Math.abs(current - previous) / Math.max(Math.abs(current), Math.abs(previous), 1e-30);
  const changes = rows.slice(1).map((current, index): Q4KirschConvergenceChange => {
    const previous = rows[index];
    const previousStress = previous.samples.map(sample => sample.finiteElementHoopStress);
    const currentStress = current.samples.map(sample => sample.finiteElementHoopStress);
    const differenceNorm = Math.sqrt(currentStress.reduce(
      (sum, value, sampleIndex) => sum + (value - previousStress[sampleIndex]) ** 2, 0
    ));
    const currentNorm = Math.sqrt(currentStress.reduce((sum, value) => sum + value * value, 0));
    const sampledHoopStressRelativeChange = differenceNorm / Math.max(currentNorm, 1e-30);
    return {
      fromMesh: previous.definition.circumferentialDivisions + " × " + previous.definition.radialDivisions,
      toMesh: current.definition.circumferentialDivisions + " × " + current.definition.radialDivisions,
      sampledHoopStressRelativeChange,
      maximumDisplacementRelativeChange: relativeChange(previous.maxDisplacement, current.maxDisplacement),
      supportReactionRelativeChange: relativeChange(previous.reactionResultant, current.reactionResultant)
    };
  });
  const resolutionProxy = resolutions.map(item =>
    1 / Math.sqrt(item.circumferentialDivisions * item.radialDivisions)
  );
  const nearHoleCharacteristicSize = resolutions.map(resolution => {
    const generated = generateQ4PlateWithCircularHole({
      ...options,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions
    });
    const nodeById = new Map(generated.model.nodes.map(node => [node.id, node]));
    const count = resolution.circumferentialDivisions;
    let maximumEdgeLength = 0;
    for (let angular = 0; angular < count; angular++) {
      const next = (angular + 1) % count;
      const edgeIds = [
        ["R0_" + angular, "R0_" + next],
        ["R1_" + angular, "R1_" + next],
        ["R0_" + angular, "R1_" + angular]
      ] as const;
      for (const [aId, bId] of edgeIds) {
        const a = nodeById.get(aId), b = nodeById.get(bId);
        if (!a || !b) throw new Error("Kirsch first-layer mesh is missing a boundary node.");
        maximumEdgeLength = Math.max(maximumEdgeLength, Math.hypot(a.x - b.x, a.y - b.y));
      }
    }
    return maximumEdgeLength;
  });
  const canFitObservedOrder = rows.length >= 3
    && rows.every(row => Number.isFinite(row.rmsRelativeError) && row.rmsRelativeError > 0)
    && nearHoleCharacteristicSize.every((value, index) =>
      Number.isFinite(value) && value > 0 && (index === 0 || value < nearHoleCharacteristicSize[index - 1]));
  const observedOrder = canFitObservedOrder
    ? computeObservedOrder(nearHoleCharacteristicSize, rows.map(row => row.rmsRelativeError))
    : null;
  return {
    rows,
    changes,
    resolutionProxy,
    nearHoleCharacteristicSize,
    observedOrder,
    observedOrderNote: observedOrder
      ? "Diagnostic least-squares slope of log(RMS relative stress error) against log of the measured maximum edge length in the first annular Q4 layer. The global mesh is geometrically graded, so this local h does not characterize every element; interpret the fitted order only as a trend for this fixed benchmark, sampling rule and tested range, not as a convergence certificate."
      : "Observed order omitted: at least three strictly refining levels and finite positive RMS errors are required.",
    note: "Each mesh is compared with the same infinite-domain Kirsch field at the same physical sampling ring. The observed-order fit uses the measured maximum edge length in the first annular layer; the separate dimensionless resolution proxy is retained for reference. Pairwise changes compare matching angular target indices, but each stress value is taken from its nearest Gauss point; reported sampling offsets, finite outer-boundary effects and polygonal-hole approximation remain. Relative changes are diagnostics, not proof of convergence, and need not decrease monotonically."
  };
}


export type Q4KirschDomainSizeRow = {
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
  maximumRelativeError: number;
  maximumGaussSamplingOffset: number;
  meanGaussSamplingOffset: number;
  relativeResidual: number;
  forceBalanceRelative: number;
  /** Relative sampled FE hoop-stress change against the largest tested domain. */
  rmsSampledStressChangeFromLargestDomain: number;
};
export type Q4KirschDomainSizeStudy = {
  rows: Q4KirschDomainSizeRow[];
  note: string;
};

/**
 * Varies only the outer square half-width. Mesh resolution and target sample
 * coordinates stay fixed. Q4 stresses remain evaluated at the nearest Gauss
 * point, so the per-sample spatial offset is reported rather than hidden.
 */
export function runQ4KirschDomainSizeStudy(
  halfWidths: number[] = [4, 6, 8],
  resolution: Q4KirschConvergenceResolution = {
    circumferentialDivisions: 16, radialDivisions: 6
  },
  options: Omit<Q4KirschOptions,
    "halfWidth" | "circumferentialDivisions" | "radialDivisions"> = {}
): Q4KirschDomainSizeStudy {
  const radius = options.radius ?? 1;
  const sampleRadius = options.sampleRadius ?? 1.25;
  if (halfWidths.length < 2 || halfWidths.some(width =>
    !Number.isFinite(width) || width <= sampleRadius || width <= radius)) {
    throw new Error("Q4 Kirsch domain-size study requires at least two domains larger than the fixed sampling ring.");
  }
  const studies = halfWidths.map(halfWidth => {
    const study = runQ4KirschBenchmark({
      ...options, halfWidth,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions
    });
    const offsets = study.samples.map(sample => sample.samplingDistance);
    return {
      halfWidth,
      domainToHoleRatio: halfWidth / study.definition.radius,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions,
      nodes: study.nodes,
      elements: study.elements,
      dofs: study.dofs,
      sampleRadius: study.definition.sampleRadius,
      sampleCount: study.definition.sampleCount,
      rmsRelativeError: study.rmsRelativeError,
      maximumRelativeError: study.maximumRelativeError,
      maximumGaussSamplingOffset: Math.max(...offsets),
      meanGaussSamplingOffset: offsets.reduce((sum, value) => sum + value, 0) / offsets.length,
      relativeResidual: study.relativeResidual,
      forceBalanceRelative: study.forceBalanceRelative,
      sampledHoopStresses: study.samples.map(sample => sample.finiteElementHoopStress)
    };
  });
  const largestDomain = studies.reduce((largest, study) =>
    study.halfWidth > largest.halfWidth ? study : largest
  );
  const referenceNorm = Math.sqrt(largestDomain.sampledHoopStresses.reduce(
    (sum, value) => sum + value * value, 0
  ));
  const rows = studies.map(study => {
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
  return {
    rows,
    note: "Only the outer square half-width changes. The target ring and mesh resolution are fixed; Q4 stress is evaluated at the nearest integration point and its distance from each target coordinate is reported. rmsSampledStressChangeFromLargestDomain directly compares sampled FE hoop stresses with the largest tested domain, but remains affected by nearest-Gauss-point offsets and polygonal-hole approximation; it is not an infinite-domain error or a proof that the largest tested domain is converged."
  };
}

export type Q4KirschRecoveryRow = {
  circumferentialDivisions:number; radialDivisions:number; nodes:number; elements:number; dofs:number;
  sampleRadius:number; sampleCount:number;
  rawGaussRmsRelativeError:number; extrapolatedNodalRmsRelativeError:number; averagedNodalRmsRelativeError:number;
  rawGaussMaximumNormalizedError:number; extrapolatedNodalMaximumNormalizedError:number; averagedNodalMaximumNormalizedError:number;
  maxSmoothingDeltaPa:number; maximumGaussSamplingOffset:number;
};

/**
 * Compares raw Gauss stress, element-nodal extrapolation and region-aware
 * averaging at the same nearest Gauss points for a fixed physical sample ring.
 * Nearest-point offsets are retained explicitly; this is not a proof of
 * monotonic convergence or that extrapolation is inherently more accurate.
 */
export function runQ4KirschStressRecoveryStudy(
  resolutions:Q4KirschConvergenceResolution[]=[
    {circumferentialDivisions:16,radialDivisions:6},
    {circumferentialDivisions:24,radialDivisions:8}
  ],
  options:Omit<Q4KirschOptions,"circumferentialDivisions"|"radialDivisions">={}
):Q4KirschRecoveryRow[]{
  if(resolutions.length<2)throw new Error("Q4 stress-recovery study requires at least two mesh resolutions.");
  return resolutions.map(resolution=>{
    const generated=generateQ4PlateWithCircularHole({...options,...resolution});
    const {model,definition}=generated,result=solveQ4_2DSparse(model,"plane-stress",{tolerance:1e-9});
    const recovery=recoverQ4NodalStress(model,result,"plane-stress");
    const recoveredByElementNode=new Map(recovery.contributions.map(item=>[item.elementId+"::"+item.nodeId,item]));
    const nodeById=new Map(model.nodes.map(node=>[node.id,node]));
    const candidates:{elementId:string;xi:number;eta:number;x:number;y:number;sx:number;sy:number;txy:number;offset:number;nodes:string[]}[]=[];
    for(const element of model.elements){
      const vertices=element.nodes.map(id=>nodeById.get(id));
      if(vertices.some(node=>!node))throw new Error("Q4 stress-recovery benchmark encountered a missing node.");
      const points=vertices as Node2D[];
      for(const point of result.elements[element.id].integrationPoints){
        const shape=q4ShapeFunctions(point.xi,point.eta);
        const x=shape.reduce((sum,value,index)=>sum+value*points[index].x,0);
        const y=shape.reduce((sum,value,index)=>sum+value*points[index].y,0);
        candidates.push({elementId:element.id,xi:point.xi,eta:point.eta,x,y,sx:point.stress.sx,sy:point.stress.sy,txy:point.stress.txy,offset:0,nodes:element.nodes});
      }
    }
    const rawErrors:number[]=[],extrapolatedErrors:number[]=[],averagedErrors:number[]=[],exactSquares:number[]=[];
    const rawNormalized:number[]=[],extrapolatedNormalized:number[]=[],averagedNormalized:number[]=[],offsets:number[]=[];
    for(let index=0;index<definition.sampleCount;index++){
      const angle=2*Math.PI*(index+0.371)/definition.sampleCount;
      const targetX=definition.sampleRadius*Math.cos(angle),targetY=definition.sampleRadius*Math.sin(angle);
      let nearest=candidates[0],distance=Number.POSITIVE_INFINITY;
      for(const candidate of candidates){const d=Math.hypot(candidate.x-targetX,candidate.y-targetY);if(d<distance){nearest=candidate;distance=d;}}
      if(!nearest)throw new Error("Q4 stress-recovery benchmark has no Gauss-point samples.");
      offsets.push(distance);
      const shape=q4ShapeFunctions(nearest.xi,nearest.eta);
      const contributions=nearest.nodes.map(id=>recoveredByElementNode.get(nearest.elementId+"::"+id));
      if(contributions.some(item=>!item))throw new Error("Q4 stress-recovery benchmark is missing element-nodal values.");
      const interpolate=(method:"elementState"|"averagedState",key:"sx"|"sy"|"txy")=>
        shape.reduce((sum,weight,i)=>sum+weight*contributions[i]![method].stress[key],0);
      const hoop=(sx:number,sy:number,txy:number)=>{
        const a=Math.atan2(nearest.y,nearest.x),sin=Math.sin(a),cos=Math.cos(a);
        return sx*sin*sin+sy*cos*cos-2*txy*sin*cos;
      };
      const raw=hoop(nearest.sx,nearest.sy,nearest.txy);
      const extrapolated=hoop(interpolate("elementState","sx"),interpolate("elementState","sy"),interpolate("elementState","txy"));
      const averaged=hoop(interpolate("averagedState","sx"),interpolate("averagedState","sy"),interpolate("averagedState","txy"));
      const radius=Math.hypot(nearest.x,nearest.y),sampleAngle=Math.atan2(nearest.y,nearest.x);
      const exact=kirschPolarStress(radius,sampleAngle,definition.radius,definition.farFieldStress).sigmaThetaTheta;
      const floor=1e-6*definition.farFieldStress;
      rawErrors.push((raw-exact)**2);extrapolatedErrors.push((extrapolated-exact)**2);averagedErrors.push((averaged-exact)**2);exactSquares.push(exact*exact);
      rawNormalized.push(Math.abs(raw-exact)/Math.max(Math.abs(exact),floor));
      extrapolatedNormalized.push(Math.abs(extrapolated-exact)/Math.max(Math.abs(exact),floor));
      averagedNormalized.push(Math.abs(averaged-exact)/Math.max(Math.abs(exact),floor));
    }
    const exactNorm=Math.sqrt(exactSquares.reduce((sum,value)=>sum+value,0));
    const relative=(values:number[])=>exactNorm>0?Math.sqrt(values.reduce((sum,value)=>sum+value,0))/exactNorm:Number.NaN;
    return {
      circumferentialDivisions:resolution.circumferentialDivisions,radialDivisions:resolution.radialDivisions,
      nodes:model.nodes.length,elements:model.elements.length,dofs:model.nodes.length*2,
      sampleRadius:definition.sampleRadius,sampleCount:definition.sampleCount,
      rawGaussRmsRelativeError:relative(rawErrors),extrapolatedNodalRmsRelativeError:relative(extrapolatedErrors),
      averagedNodalRmsRelativeError:relative(averagedErrors),
      rawGaussMaximumNormalizedError:Math.max(...rawNormalized),
      extrapolatedNodalMaximumNormalizedError:Math.max(...extrapolatedNormalized),
      averagedNodalMaximumNormalizedError:Math.max(...averagedNormalized),
      maxSmoothingDeltaPa:recovery.maxSmoothingDeltaNorm,maximumGaussSamplingOffset:Math.max(...offsets)
    };
  });
}


export type Q4SparseScalingResolution = {
  circumferentialDivisions: number;
  radialDivisions: number;
};
export type Q4SparseScalingRow = {
  circumferentialDivisions: number;
  radialDivisions: number;
  nodes: number;
  elements: number;
  dofs: number;
  preconditioner: "jacobi" | "ichol0";
  elapsedMs: number;
  iterations: number;
  relativeResidual: number;
  freeDofResidual: number;
  forceBalance: number;
  forceBalanceRelative: number;
  preconditionerShift: number;
};

/**
 * Compares Jacobi and IC(0) PCG on each identical Q4 mesh, load case and
 * tolerance. Runtime is observational; convergence and equilibrium diagnostics
 * must be considered alongside iteration count and IC(0) diagonal shift.
 */
export function runQ4SparsePreconditionerStudy(
  resolutions: Q4SparseScalingResolution[] = [
    { circumferentialDivisions: 8, radialDivisions: 2 },
    { circumferentialDivisions: 16, radialDivisions: 4 },
    { circumferentialDivisions: 24, radialDivisions: 6 }
  ],
  options: Omit<Q4KirschOptions, "circumferentialDivisions" | "radialDivisions"> = {}
): Q4SparseScalingRow[] {
  if (resolutions.length < 2) {
    throw new Error("Q4 sparse preconditioner study requires at least two mesh resolutions.");
  }
  const rows: Q4SparseScalingRow[] = [];
  for (const resolution of resolutions) {
    const { model, definition } = generateQ4PlateWithCircularHole({
      ...options,
      circumferentialDivisions: resolution.circumferentialDivisions,
      radialDivisions: resolution.radialDivisions
    });
    for (const preconditioner of ["jacobi", "ichol0"] as const) {
      const started = performance.now();
      const result = solveQ4_2DSparse(model, "plane-stress", {
        tolerance: 1e-9,
        preconditioner
      });
      const elapsedMs = performance.now() - started;
      const appliedScale = 2 * definition.halfWidth * definition.thickness * definition.farFieldStress;
      rows.push({
        circumferentialDivisions: resolution.circumferentialDivisions,
        radialDivisions: resolution.radialDivisions,
        nodes: model.nodes.length,
        elements: model.elements.length,
        dofs: model.nodes.length * 2,
        preconditioner,
        elapsedMs,
        iterations: result.solver.iterations,
        relativeResidual: result.solver.relativeResidual,
        freeDofResidual: result.freeDofResidual,
        forceBalance: result.forceBalance.resultant,
        forceBalanceRelative: appliedScale > 0
          ? result.forceBalance.resultant / appliedScale : Number.NaN,
        preconditionerShift: result.solver.preconditionerShift
      });
    }
  }
  return rows;
}
