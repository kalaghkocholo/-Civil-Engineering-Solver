import type { PlaneStressCSTModel } from "../../domain/model";
import { inglIsSigmaYAlongMajorAxis, generateQ4PlateWithEllipticalHole, type Q4InglisOptions } from "./q4-inglis-ellipse";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { solveCST2DSparse } from "../plane-stress-cst-sparse";
import { q4ShapeFunctions } from "../q4-element";

export type InglisFormulationSample = {
  targetX:number; targetY:0; analyticalSigmaY:number;
  q4:{elementId:string;gaussPoint:number;samplingDistance:number;sigmaY:number;normalizedAbsoluteError:number};
  cst:{elementId:string;samplingDistance:number;sigmaY:number;normalizedAbsoluteError:number};
  absoluteFormulationDifference:number;
};
export type InglisCSTCrosscheck = {
  nodes:number; q4Elements:number; cstElements:number; dofs:number;
  q4Solver:{iterations:number;relativeResidual:number;forceBalanceRelative:number};
  cstSolver:{iterations:number;relativeResidual:number;forceBalanceRelative:number};
  samples:InglisFormulationSample[];
  rmsQ4Error:number; rmsCSTError:number; rmsFormulationDifference:number;
  limitations:string[];
};

/** Split annular Q4 cells into consistently oriented linear triangles with alternating diagonals. */
export function convertInglisQ4MeshToCST(model:ReturnType<typeof generateQ4PlateWithEllipticalHole>["model"]):PlaneStressCSTModel {
  const elements:PlaneStressCSTModel["elements"]=[];
  for(const [index,quad] of model.elements.entries()){
    const [n0,n1,n2,n3]=quad.nodes;
    if(index%2===0){
      elements.push(
        {id:quad.id+"_T1",nodes:[n0,n1,n2],material:quad.material},
        {id:quad.id+"_T2",nodes:[n0,n2,n3],material:quad.material}
      );
    }else{
      elements.push(
        {id:quad.id+"_T1",nodes:[n0,n1,n3],material:quad.material},
        {id:quad.id+"_T2",nodes:[n1,n2,n3],material:quad.material}
      );
    }
  }
  return {nodes:model.nodes,materials:model.materials,elements,loads:model.loads,supports:model.supports,
    edgeTractions:[],bodyForces:[]};
}

/** Cross-checks identical finite geometry and affine boundary data with Q4 and CST element formulations. */
export function runQ4InglisCSTCrosscheck(options:Q4InglisOptions={}):InglisCSTCrosscheck {
  const {model,definition}=generateQ4PlateWithEllipticalHole(options);
  const cstModel=convertInglisQ4MeshToCST(model);
  const q4=solveQ4_2DSparse(model,"plane-stress",{tolerance:1e-9,preconditioner:"ichol0"});
  const cst=solveCST2DSparse(cstModel,"plane-stress",{tolerance:1e-9});
  const q4Nodes=new Map(model.nodes.map(node=>[node.id,node]));
  const q4Points:{elementId:string;gaussPoint:number;x:number;y:number;sigmaY:number}[]=[];
  for(const element of model.elements){
    const corners=element.nodes.map(id=>q4Nodes.get(id)!);
    for(const [index,gp] of q4.elements[element.id].integrationPoints.entries()){
      const shape=q4ShapeFunctions(gp.xi,gp.eta);
      q4Points.push({elementId:element.id,gaussPoint:index+1,
        x:shape.reduce((sum,v,i)=>sum+v*corners[i].x,0),
        y:shape.reduce((sum,v,i)=>sum+v*corners[i].y,0),sigmaY:gp.stress.sy});
    }
  }
  const cstNodes=new Map(cstModel.nodes.map(node=>[node.id,node]));
  const cstPoints=cstModel.elements.map(element=>{
    const vertices=element.nodes.map(id=>cstNodes.get(id)!);
    return {elementId:element.id,x:(vertices[0].x+vertices[1].x+vertices[2].x)/3,
      y:(vertices[0].y+vertices[1].y+vertices[2].y)/3,sigmaY:cst.elements[element.id].stress.sy};
  });
  const samples=definition.sampleOffsets.map(offset=>{
    const targetX=definition.semiMajorAxis+offset,targetY=0 as const;
    let q4Nearest=q4Points[0],q4Distance=Number.POSITIVE_INFINITY;
    for(const point of q4Points){const d=Math.hypot(point.x-targetX,point.y);if(d<q4Distance){q4Nearest=point;q4Distance=d;}}
    let cstNearest=cstPoints[0],cstDistance=Number.POSITIVE_INFINITY;
    for(const point of cstPoints){const d=Math.hypot(point.x-targetX,point.y);if(d<cstDistance){cstNearest=point;cstDistance=d;}}
    if(!q4Nearest||!cstNearest)throw new Error("Inglis cross-check could not locate element stress samples.");
    const analyticalSigmaY=inglIsSigmaYAlongMajorAxis(targetX,definition.semiMajorAxis,definition.semiMinorAxis,definition.farFieldStress);
    return {targetX,targetY,analyticalSigmaY,
      q4:{elementId:q4Nearest.elementId,gaussPoint:q4Nearest.gaussPoint,samplingDistance:q4Distance,
        sigmaY:q4Nearest.sigmaY,normalizedAbsoluteError:Math.abs(q4Nearest.sigmaY-analyticalSigmaY)/definition.farFieldStress},
      cst:{elementId:cstNearest.elementId,samplingDistance:cstDistance,sigmaY:cstNearest.sigmaY,
        normalizedAbsoluteError:Math.abs(cstNearest.sigmaY-analyticalSigmaY)/definition.farFieldStress},
      absoluteFormulationDifference:Math.abs(q4Nearest.sigmaY-cstNearest.sigmaY)/definition.farFieldStress};
  });
  const rms=(values:number[])=>Math.sqrt(values.reduce((sum,value)=>sum+value*value,0)/values.length);
  const scale=2*definition.halfWidth*definition.thickness*definition.farFieldStress;
  return {nodes:model.nodes.length,q4Elements:model.elements.length,cstElements:cstModel.elements.length,dofs:2*model.nodes.length,
    q4Solver:{iterations:q4.solver.iterations,relativeResidual:q4.solver.relativeResidual,forceBalanceRelative:q4.forceBalance.resultant/scale},
    cstSolver:{iterations:cst.solver.iterations,relativeResidual:cst.solver.relativeResidual,forceBalanceRelative:cst.forceBalance.resultant/scale},
    samples,rmsQ4Error:rms(samples.map(sample=>sample.q4.normalizedAbsoluteError)),
    rmsCSTError:rms(samples.map(sample=>sample.cst.normalizedAbsoluteError)),
    rmsFormulationDifference:rms(samples.map(sample=>sample.absoluteFormulationDifference)),
    limitations:[
      "Q4 and CST use the same nodes, geometry, material and affine outer-boundary displacements; each Q4 cell is split into two linear triangles with alternating diagonals.",
      "Q4 stresses are sampled at the nearest 2x2 Gauss point; CST stresses are constant per triangle and sampled at the nearest triangle centroid. Sampling locations therefore differ and are reported separately.",
      "CST is a lower-order independent element formulation, not an independent mesh or solver implementation; both use the same sparse linear-system infrastructure family.",
      "Agreement or disagreement is diagnostic and does not replace mesh convergence, finite-domain sensitivity or experimental validation."
    ]};
}
