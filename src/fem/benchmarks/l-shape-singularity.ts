import type { PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { computeObservedOrder, type ObservedOrderResult } from "../observed-order";
import type { Q4ElementFormulation } from "../plane-stress-q4";

export const L_SHAPE_WILLIAMS_LAMBDA_270 = 0.544483736782464;
export const L_SHAPE_WILLIAMS_STRESS_SLOPE_270 = L_SHAPE_WILLIAMS_LAMBDA_270-1;

export type LShapeOptions={halfWidth?:number;E?:number;nu?:number;thickness?:number;imposedStrain?:number};
export type LShapeLevel={elementFormulation:Q4ElementFormulation;divisionsPerSide:number;h:number;nodes:number;elements:number;dofs:number;
  iterations:number;relativeResidual:number;forceBalanceRelative:number;solveTimeMs:number;
  pathSamples:{radius:number;targetX:number;targetY:number;gaussX:number;gaussY:number;samplingDistance:number;maximumPrincipalStress:number;stressX:number;stressY:number;shearXY:number}[];
};
type LShapePowerLawFit={order:number;amplitude:number;background:number;rSquared:number;rootMeanSquareError:number;differenceFromWilliams:number};

export type LShapeStudy={
  elementFormulation:Q4ElementFormulation;
  levels:LShapeLevel[];
  radialStressFit:{order:number;rSquared:number;levels:number;fittedErrors:number[];differenceFromWilliams:number}|null;
  radialStressPowerLawFit:LShapePowerLawFit|null;
  stressComponentFits:{sigmaXMagnitude:LShapePowerLawFit|null;sigmaYMagnitude:LShapePowerLawFit|null;
    tauXYMagnitude:LShapePowerLawFit|null;maximumPrincipalStress:LShapePowerLawFit|null};
  meshConvergence:{radius:number;relativeDifferenceFromFinest:number[]}[];
  theoretical:{wedgeAngleDegrees:270;displacementExponent:number;stressExponent:number};
  interpretation:string[];
};

function validate(options:LShapeOptions,n:number,radii:number[]):void{
  const halfWidth=options.halfWidth??1,E=options.E??210e9,nu=options.nu??0.3,thickness=options.thickness??0.01,
    strain=options.imposedStrain??1e-4;
  if(![halfWidth,E,nu,thickness,strain].every(Number.isFinite)||halfWidth<=0||E<=0||nu<=-1||nu>=0.5||thickness<=0||strain<=0)
    throw new Error("L-shaped benchmark requires positive finite geometry/material data and -1 < nu < 0.5.");
  if(!Number.isSafeInteger(n)||n<8||n%2!==0||n>80)
    throw new Error("L-shaped divisions per side must be an even integer from 8 through 80.");
  if(!Array.isArray(radii)||radii.length<3||radii.some(v=>!Number.isFinite(v)||v<=0||v>=halfWidth)
    ||radii.some((v,i)=>i>0&&v>=radii[i-1]))
    throw new Error("L-shaped radial sampling requires at least three positive radii, strictly decreasing and inside the domain.");
}

export function generateLShapeQ4Model(options:LShapeOptions={},divisionsPerSide=24):PlaneStressQ4Model{
  const half=options.halfWidth??1;
  validate(options,divisionsPerSide,[0.6*half,0.45*half,0.3*half]);
  const E=options.E??210e9,nu=options.nu??0.3,
    thickness=options.thickness??0.01,strain=options.imposedStrain??1e-4,n=divisionsPerSide;
  const nodes:PlaneStressQ4Model["nodes"]=[];
  const nodeIds=new Set<string>();
  const id=(i:number,j:number)=>"LS_"+i+"_"+j;
  const elements:PlaneStressQ4Model["elements"]=[];
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    if(i>=n/2&&j>=n/2)continue;
    const corners=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]] as const;
    for(const [ni,nj] of corners){
      const nodeId=id(ni,nj);
      if(!nodeIds.has(nodeId)){
        nodeIds.add(nodeId);
        nodes.push({id:nodeId,x:-half+2*half*ni/n,y:-half+2*half*nj/n});
      }
    }
    elements.push({id:"LSQ_"+i+"_"+j,nodes:corners.map(([ni,nj])=>id(ni,nj)) as [string,string,string,string],material:"L-shape material"});
  }
  const supports=nodes.filter(node=>{
    const i=Math.round((node.x+half)/(2*half)*n),j=Math.round((node.y+half)/(2*half)*n);
    return i===0||i===n||j===0||j===n;
  }).map(node=>({node:node.id,ux:strain*node.x,uy:-nu*strain*node.y}));
  return {nodes,elements,materials:[{id:"L-shape material",E,nu,thickness}],loads:[],supports,edgeTractions:[],bodyForces:[]};
}

function principalMaximum(sx:number,sy:number,txy:number):number{
  return 0.5*(sx+sy)+Math.sqrt(0.25*(sx-sy)**2+txy**2);
}

function runLevel(options:LShapeOptions,n:number,radii:number[],elementFormulation:Q4ElementFormulation):LShapeLevel{
  const model=generateLShapeQ4Model(options,n),half=options.halfWidth??1,strain=options.imposedStrain??1e-4,
    thickness=options.thickness??0.01,E=options.E??210e9;
  const solveStartedAt=performance.now();
  const result=solveQ4_2DSparse(model,"plane-stress",{tolerance:1e-9,preconditioner:"ichol0",elementFormulation});
  const solveTimeMs=performance.now()-solveStartedAt;
  const nodeById=new Map(model.nodes.map(node=>[node.id,node]));
  const points:{x:number;y:number;sx:number;sy:number;txy:number;maximumPrincipalStress:number}[]=[];
  for(const element of model.elements){
    const vertices=element.nodes.map(id=>nodeById.get(id)!);
    for(const gp of result.elements[element.id].integrationPoints){
      const shape=q4ShapeFunctions(gp.xi,gp.eta);
      points.push({x:shape.reduce((sum,v,i)=>sum+v*vertices[i].x,0),
        y:shape.reduce((sum,v,i)=>sum+v*vertices[i].y,0),
        sx:gp.stress.sx,sy:gp.stress.sy,txy:gp.stress.txy,
        maximumPrincipalStress:principalMaximum(gp.stress.sx,gp.stress.sy,gp.stress.txy)});
    }
  }
  const pathSamples=radii.map(radius=>{
    const targetX=-radius/Math.sqrt(2),targetY=-radius/Math.sqrt(2);
    let nearest=points[0],distance=Number.POSITIVE_INFINITY;
    for(const point of points){const d=Math.hypot(point.x-targetX,point.y-targetY);if(d<distance){nearest=point;distance=d;}}
    if(!nearest)throw new Error("L-shaped study has no Gauss-point samples.");
    return {radius,targetX,targetY,gaussX:nearest.x,gaussY:nearest.y,samplingDistance:distance,
      maximumPrincipalStress:Math.abs(nearest.maximumPrincipalStress),
      stressX:nearest.sx,stressY:nearest.sy,shearXY:nearest.txy};
  });
  return {elementFormulation,divisionsPerSide:n,h:2*half/n,nodes:model.nodes.length,elements:model.elements.length,dofs:2*model.nodes.length,
    iterations:result.solver.iterations,relativeResidual:result.solver.relativeResidual,solveTimeMs,
    forceBalanceRelative:result.forceBalance.resultant/(Math.max(E*strain,Number.MIN_VALUE)*2*half*thickness),
    pathSamples};
}

function fitRadialSeriesWithBackground(samples:{radius:number;value:number}[]):LShapePowerLawFit|null{
  if(samples.length<4||samples.some(sample=>!Number.isFinite(sample.radius)||sample.radius<=0
    ||!Number.isFinite(sample.value)||sample.value<=0))return null;
  const values=samples.map(sample=>sample.value);
  const mean=values.reduce((sum,value)=>sum+value,0)/values.length;
  const totalSquares=values.reduce((sum,value)=>sum+(value-mean)**2,0);
  if(totalSquares<=0)return null;
  let best:{order:number;amplitude:number;background:number;squaredError:number}|null=null;
  // For each trial exponent, solve the optimal amplitude and constant background by linear least squares.
  for(let step=0;step<=4000;step++){
    const order=-1.5+step*0.0005;
    const powers=samples.map(sample=>Math.pow(sample.radius,order));
    const meanPower=powers.reduce((sum,value)=>sum+value,0)/powers.length;
    const variance=powers.reduce((sum,value)=>sum+(value-meanPower)**2,0);
    if(variance<=0)continue;
    const covariance=powers.reduce((sum,value,index)=>sum+(value-meanPower)*(values[index]-mean),0);
    const amplitude=covariance/variance;
    if(!Number.isFinite(amplitude)||amplitude<=0)continue;
    const background=mean-amplitude*meanPower;
    const squaredError=powers.reduce((sum,value,index)=>
      sum+(values[index]-(amplitude*value+background))**2,0);
    if(!best||squaredError<best.squaredError)best={order,amplitude,background,squaredError};
  }
  if(!best)return null;
  return {order:best.order,amplitude:best.amplitude,background:best.background,
    rSquared:1-best.squaredError/totalSquares,
    rootMeanSquareError:Math.sqrt(best.squaredError/values.length),
    differenceFromWilliams:best.order-L_SHAPE_WILLIAMS_STRESS_SLOPE_270};
}

export function runLShapeSingularityStudy(options:LShapeOptions={},resolutions:number[]=[24,36,48],
  radii:number[]=[0.55,0.45,0.35],elementFormulation:Q4ElementFormulation="standard"):LShapeStudy{
  if(!Array.isArray(resolutions)||resolutions.length<3)throw new Error("L-shaped study requires at least three mesh levels.");
  for(let i=0;i<resolutions.length;i++){
    validate(options,resolutions[i],radii);
    if(i>0&&resolutions[i]<=resolutions[i-1])throw new Error("L-shaped mesh resolutions must strictly increase.");
  }
  const levels=resolutions.map(n=>runLevel(options,n,radii,elementFormulation));
  const finest=levels[levels.length-1];
  const meshConvergence=radii.map((radius,index)=>({
    radius,relativeDifferenceFromFinest:levels.map(level=>{
      const value=level.pathSamples[index].maximumPrincipalStress;
      const reference=finest.pathSamples[index].maximumPrincipalStress;
      return Math.abs(value-reference)/Math.max(Math.abs(reference),Number.MIN_VALUE);
    })
  }));
  const fineSamples=finest.pathSamples;
  let radialStressFit:ObservedOrderResult|null=null;
  if(fineSamples.every(sample=>sample.maximumPrincipalStress>0)){
    try{radialStressFit=computeObservedOrder(fineSamples.map(s=>s.radius),fineSamples.map(s=>s.maximumPrincipalStress));}
    catch{radialStressFit=null;}
  }
  const radialStressPowerLawFit=fitRadialSeriesWithBackground(fineSamples.map(sample=>({
    radius:sample.radius,value:sample.maximumPrincipalStress
  })));
  const stressComponentFits={
    sigmaXMagnitude:fitRadialSeriesWithBackground(fineSamples.map(sample=>({radius:sample.radius,value:Math.abs(sample.stressX)}))),
    sigmaYMagnitude:fitRadialSeriesWithBackground(fineSamples.map(sample=>({radius:sample.radius,value:Math.abs(sample.stressY)}))),
    tauXYMagnitude:fitRadialSeriesWithBackground(fineSamples.map(sample=>({radius:sample.radius,value:Math.abs(sample.shearXY)}))),
    maximumPrincipalStress:radialStressPowerLawFit
  };
  return {elementFormulation,levels,radialStressFit:radialStressFit?{...radialStressFit,
      differenceFromWilliams:radialStressFit.order-L_SHAPE_WILLIAMS_STRESS_SLOPE_270}:null,
    radialStressPowerLawFit,stressComponentFits,
    meshConvergence,theoretical:{wedgeAngleDegrees:270,displacementExponent:L_SHAPE_WILLIAMS_LAMBDA_270,
      stressExponent:L_SHAPE_WILLIAMS_STRESS_SLOPE_270},
    interpretation:[
      "The re-entrant corner is sharp and traction-free on both notch faces; the ideal linear-elastic stress at the corner is singular.",
      "Williams' leading symmetric 270-degree wedge eigenvalue is lambda=0.5444837368, so the corresponding stress scales as r^(lambda-1), approximately r^-0.4555163.",
      "The unshifted radial fit uses maximum principal stress at nearest Gauss points on the 225-degree bisector and is sensitive to nonsingular background stress.",
      "Signed sigma_x, sigma_y, and tau_xy are retained at each nearest Gauss point; separate background-adjusted fits use their absolute magnitudes so sign information is not silently discarded.",
      "A second diagnostic fits sigma(r)=A*r^p+B by profiling p and solving A and B with linear least squares; the constant B represents a nonsingular background contribution and does not prove that the asymptotic singular mode is isolated.",
      "Mesh convergence is assessed at fixed nonzero physical radii against the finest supplied Q4 mesh. The singular corner peak is never used as a convergence quantity.",
      "This is a Q4 numerical study with a Williams asymptotic exponent reference, not a full-field exact solution or experimental validation."
    ]};
}
