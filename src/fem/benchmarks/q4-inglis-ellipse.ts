import type { Node2D, PlaneStressQ4Model } from "../../domain/model";
import { q4ShapeFunctions } from "../q4-element";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";

export type Q4InglisOptions = {
  semiMajorAxis?: number; semiMinorAxis?: number; halfWidth?: number;
  circumferentialDivisions?: number; radialDivisions?: number; radialBias?: number; geometrySegments?: number; nearHoleLayerOffsets?: number[];
  farFieldStress?: number; E?: number; nu?: number; thickness?: number; sampleOffsets?: number[];
};
export type Q4InglisDefinition = Required<Omit<Q4InglisOptions, "sampleOffsets" | "nearHoleLayerOffsets">> & {
  sampleOffsets: number[]; nearHoleLayerOffsets: number[]; geometrySegments: number; rootRadius: number; theoreticalStressConcentration: number;
};
export type Q4InglisSample = {
  targetX: number; targetY: 0; gaussX: number; gaussY: number; samplingDistance: number;
  elementId: string; gaussPoint: number; finiteElementSigmaY: number; analyticalSigmaY: number;
  normalizedAbsoluteError: number;
};
export type Q4InglisStudy = {
  definition: Q4InglisDefinition; nodes: number; elements: number; dofs: number;
  elapsedMs: number; iterations: number; relativeResidual: number; forceBalanceRelative: number;
  samples: Q4InglisSample[]; rmsNormalizedError: number; maximumNormalizedError: number;
  limitations: string[];
};

/** Inglis/Oore exact sigma_yy on the major x-axis for remote uniaxial y-tension.
 * Explicit Cartesian expression from Oore & Oore (2024), Eq. (37), for x>=a and 0<b<a.
 */
export function inglIsSigmaYAlongMajorAxis(x:number,a:number,b:number,S:number):number {
  if (![x,a,b,S].every(Number.isFinite)||a<=0||b<=0||b>=a||x<a||S<=0)
    throw new Error("Inglis axis stress requires x >= a > b > 0 and positive finite remote stress.");
  if (x===a) return S*(1+2*a/b);
  const denominator=(a-b)**2*(x*x-a*a+b*b)**1.5;
  const numerator=x*a*(a**3-2*a*a*b-2*a*b*b+3*b**3-x*x*(a-2*b));
  return S*(b*b/(a-b)**2-numerator/denominator);
}

function validate(d:Q4InglisDefinition):void {
  if (![d.semiMajorAxis,d.semiMinorAxis,d.halfWidth,d.radialBias,d.farFieldStress,d.E,d.nu,d.thickness].every(Number.isFinite)
    ||d.semiMajorAxis<=0||d.semiMinorAxis<=0||d.semiMinorAxis>=d.semiMajorAxis
    ||d.halfWidth<=d.semiMajorAxis||d.radialBias<1||d.farFieldStress<=0||d.E<=0||d.thickness<=0||d.nu<=-1||d.nu>=0.5)
    throw new Error("Q4 Inglis benchmark requires finite positive geometry/material data, a>b>0 and -1<nu<0.5.");
  if (!Number.isSafeInteger(d.circumferentialDivisions)||d.circumferentialDivisions<8||d.circumferentialDivisions%8!==0
    ||!Number.isSafeInteger(d.geometrySegments)||d.geometrySegments<8||d.geometrySegments%8!==0||d.geometrySegments>d.circumferentialDivisions||d.circumferentialDivisions%d.geometrySegments!==0
    ||!Number.isSafeInteger(d.radialDivisions)||d.radialDivisions<2
    ||d.circumferentialDivisions*(d.radialDivisions+1)>5000)
    throw new Error("Q4 Inglis mesh requires circumferential divisions multiple of 8, radial divisions >=2 and at most 5,000 nodes.");
  if (!d.sampleOffsets.length||d.sampleOffsets.some(v=>!Number.isFinite(v)||v<0))
    throw new Error("Q4 Inglis sample offsets must be a non-empty array of finite non-negative distances.");
  if (d.nearHoleLayerOffsets.length > d.radialDivisions - 1
    || d.nearHoleLayerOffsets.some((value,index) => !Number.isFinite(value) || value <= 0
      || (index > 0 && value <= d.nearHoleLayerOffsets[index - 1]))) {
    throw new Error("Q4 Inglis near-hole layer offsets must be strictly increasing positive distances and leave at least one outer radial layer.");
  }
}

export function generateQ4PlateWithEllipticalHole(options:Q4InglisOptions={}):{model:PlaneStressQ4Model;definition:Q4InglisDefinition}{
  const a=options.semiMajorAxis??1,b=options.semiMinorAxis??0.5;
  const definition:Q4InglisDefinition={
    semiMajorAxis:a,semiMinorAxis:b,halfWidth:options.halfWidth??6,
    circumferentialDivisions:options.circumferentialDivisions??32,radialDivisions:options.radialDivisions??10,geometrySegments:options.geometrySegments??options.circumferentialDivisions??32,
    radialBias:options.radialBias??2.5,farFieldStress:options.farFieldStress??1e6,
    E:options.E??210e9,nu:options.nu??0.3,thickness:options.thickness??0.01,
    sampleOffsets:[...(options.sampleOffsets??[0,0.05*a,0.1*a,0.2*a,0.4*a])],nearHoleLayerOffsets:[...(options.nearHoleLayerOffsets??[])],
    rootRadius:b*b/a,theoreticalStressConcentration:1+2*a/b
  };
  validate(definition);
  const nt=definition.circumferentialDivisions,nr=definition.radialDivisions;
  const nodes:Node2D[]=[];
  const id=(r:number,t:number)=>"E"+r+"_"+t;
  const segments=definition.geometrySegments;
  const ratio=nt/segments;
  for(let r=0;r<=nr;r++){
    for(let t=0;t<nt;t++){
      const theta=2*Math.PI*t/nt,c=Math.cos(theta),s=Math.sin(theta);
      const segment=Math.floor(t/ratio),local=(t-segment*ratio)/ratio;
      const theta0=2*Math.PI*segment/segments,theta1=2*Math.PI*(segment+1)/segments;
      const ellipsePoint=(angle:number)=>{
        const ca=Math.cos(angle),sa=Math.sin(angle);
        const radius=a*b/Math.sqrt((b*ca)**2+(a*sa)**2);
        return {x:radius*ca,y:radius*sa};
      };
      const p0=ellipsePoint(theta0),p1=ellipsePoint(theta1);
      const boundary={x:(1-local)*p0.x+local*p1.x,y:(1-local)*p0.y+local*p1.y};
      const squareRadius=definition.halfWidth/Math.max(Math.abs(c),Math.abs(s));
      const outer={x:squareRadius*c,y:squareRadius*s};
      const fixedCount=definition.nearHoleLayerOffsets.length;
      const boundaryRadius=Math.hypot(boundary.x,boundary.y);
      const unitX=boundary.x/boundaryRadius,unitY=boundary.y/boundaryRadius;
      const lastFixedDistance=fixedCount===0?0:definition.nearHoleLayerOffsets[fixedCount-1];
      const availableDistance=(outer.x-boundary.x)*unitX+(outer.y-boundary.y)*unitY;
      if (lastFixedDistance >= availableDistance) {
        throw new Error("Q4 Inglis near-hole layer offsets must fit inside the radial distance to the outer boundary.");
      }
      const fixedPoint=fixedCount===0?boundary:{
        x:boundary.x+lastFixedDistance*unitX,
        y:boundary.y+lastFixedDistance*unitY
      };
      if (r===0) {
        nodes.push({id:id(r,t),x:boundary.x,y:boundary.y});
      } else if (r<=fixedCount) {
        const distance=definition.nearHoleLayerOffsets[r-1];
        nodes.push({id:id(r,t),x:boundary.x+distance*unitX,y:boundary.y+distance*unitY});
      } else {
        const start=fixedCount===0?boundary:fixedPoint;
        const fraction=fixedCount===0
          ? (r/nr)**definition.radialBias
          : ((r-fixedCount)/(nr-fixedCount))**definition.radialBias;
        nodes.push({id:id(r,t),x:start.x+fraction*(outer.x-start.x),y:start.y+fraction*(outer.y-start.y)});
      }
    }
  }
  const elements:PlaneStressQ4Model["elements"]=[];
  for(let r=0;r<nr;r++)for(let t=0;t<nt;t++){
    const next=(t+1)%nt;
    elements.push({id:"EQ"+(elements.length+1),nodes:[id(r,t),id(r+1,t),id(r+1,next),id(r,next)],material:"Inglis benchmark material"});
  }
  const supports=nodes.filter((_,index)=>Math.floor(index/nt)===nr).map(node=>({
    node:node.id,ux:-definition.nu*definition.farFieldStress*node.x/definition.E,
    uy:definition.farFieldStress*node.y/definition.E
  }));
  return {definition,model:{nodes,elements,materials:[{id:"Inglis benchmark material",E:definition.E,nu:definition.nu,thickness:definition.thickness}],loads:[],supports,edgeTractions:[],bodyForces:[]}};
}

/** Finite square Q4 approximation compared at fixed physical major-axis points with the infinite-plate field. */
export function runQ4InglisEllipseBenchmark(options:Q4InglisOptions={}):Q4InglisStudy{
  const {model,definition}=generateQ4PlateWithEllipticalHole(options);
  const started=performance.now();
  const result=solveQ4_2DSparse(model,"plane-stress",{tolerance:1e-9,preconditioner:"ichol0"});
  const elapsedMs=performance.now()-started;
  const nodeById=new Map(model.nodes.map(n=>[n.id,n]));
  const points:{elementId:string;gaussPoint:number;x:number;y:number;sigmaY:number}[]=[];
  for(const element of model.elements){
    const vertices=element.nodes.map(n=>nodeById.get(n));
    if(vertices.some(n=>!n))throw new Error("Inglis Q4 element references a missing node.");
    const corners=vertices as [Node2D,Node2D,Node2D,Node2D];
    for(const [index,gp] of result.elements[element.id].integrationPoints.entries()){
      const shape=q4ShapeFunctions(gp.xi,gp.eta);
      points.push({elementId:element.id,gaussPoint:index+1,
        x:shape.reduce((sum,v,i)=>sum+v*corners[i].x,0),
        y:shape.reduce((sum,v,i)=>sum+v*corners[i].y,0),sigmaY:gp.stress.sy});
    }
  }
  const samples=definition.sampleOffsets.map(offset=>{
    const targetX=definition.semiMajorAxis+offset,targetY=0 as const;
    let nearest=points[0],distance=Number.POSITIVE_INFINITY;
    for(const point of points){const d=Math.hypot(point.x-targetX,point.y);if(d<distance){nearest=point;distance=d;}}
    if(!nearest)throw new Error("Inglis Q4 benchmark has no Gauss-point stress samples.");
    const analyticalSigmaY=inglIsSigmaYAlongMajorAxis(targetX,definition.semiMajorAxis,definition.semiMinorAxis,definition.farFieldStress);
    return {targetX,targetY,gaussX:nearest.x,gaussY:nearest.y,samplingDistance:distance,
      elementId:nearest.elementId,gaussPoint:nearest.gaussPoint,finiteElementSigmaY:nearest.sigmaY,
      analyticalSigmaY,normalizedAbsoluteError:Math.abs(nearest.sigmaY-analyticalSigmaY)/definition.farFieldStress};
  });
  const errors=samples.map(s=>s.normalizedAbsoluteError);
  return {definition,nodes:model.nodes.length,elements:model.elements.length,dofs:2*model.nodes.length,elapsedMs,
    iterations:result.solver.iterations,relativeResidual:result.solver.relativeResidual,
    forceBalanceRelative:result.forceBalance.resultant/(2*definition.halfWidth*definition.thickness*definition.farFieldStress),
    samples,rmsNormalizedError:Math.sqrt(errors.reduce((sum,v)=>sum+v*v,0)/errors.length),
    maximumNormalizedError:Math.max(...errors),
    limitations:[
      "Inglis is the infinite-domain analytical reference; the numerical model is a finite square with affine remote displacements.",
      "The ellipse is represented by straight-sided Q4 facets; root stress is not sampled exactly at the boundary and nearest Gauss-point offsets are reported.",
      "This first implementation is not yet a mesh-convergence or finite-domain validation study.",
      "Linear isotropic plane stress is assumed; yielding, plastic redistribution and fracture mechanics are excluded."
    ]};
}
