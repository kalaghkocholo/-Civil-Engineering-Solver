import type { PlaneStressCSTModel, PlaneStressQ4Model } from "../../domain/model";
import { solveQ4_2DSparse } from "../plane-stress-q4-sparse";
import { solveCST2DSparse } from "../plane-stress-cst-sparse";

export type MaterialInterfaceOptions = {
  width?:number; height?:number; nx?:number; ny?:number;
  ETop?:number; EBottom?:number; nu?:number; thickness?:number; imposedStrain?:number;
};
export type MaterialInterfaceDefinition = Required<MaterialInterfaceOptions>;
export type MaterialInterfaceFormulationResult = {
  iterations:number; relativeResidual:number; forceBalanceRelative:number;
  maximumNormalizedStressError:number; interfaceTractionJumpNormalized:number;
  interfaceDisplacementError:number; topMeanSigmaX:number; bottomMeanSigmaX:number;
  observedSigmaXRatio:number; expectedSigmaXRatio:number;
};
export type MaterialInterfaceStudy = {
  definition:MaterialInterfaceDefinition; nodes:number; q4Elements:number; cstElements:number; dofs:number;
  q4:MaterialInterfaceFormulationResult; cst:MaterialInterfaceFormulationResult;
  exactSolution:{topSigmaX:number;bottomSigmaX:number;sigmaY:number;tauXY:number;interfaceNormalTraction:number};
  interpretation:string[];
};

function validate(d:MaterialInterfaceDefinition):void {
  if(![d.width,d.height,d.ETop,d.EBottom,d.nu,d.thickness,d.imposedStrain].every(Number.isFinite)
    ||d.width<=0||d.height<=0||d.ETop<=0||d.EBottom<=0||d.nu<=-1||d.nu>=0.5||d.thickness<=0||d.imposedStrain<=0)
    throw new Error("Material-interface patch test requires positive finite geometry, moduli, thickness and strain, with -1 < nu < 0.5.");
  if(!Number.isSafeInteger(d.nx)||d.nx<2||!Number.isSafeInteger(d.ny)||d.ny<2||d.ny%2!==0||d.nx*d.ny>2500)
    throw new Error("Material-interface mesh requires nx >= 2, an even ny >= 2 and at most 2,500 Q4 elements.");
}

export function generateMaterialInterfacePatch(options:MaterialInterfaceOptions={}):{
  model:PlaneStressQ4Model; definition:MaterialInterfaceDefinition
}{
  const definition:MaterialInterfaceDefinition={
    width:options.width??2,height:options.height??1,nx:options.nx??12,ny:options.ny??8,
    ETop:options.ETop??210e9,EBottom:options.EBottom??70e9,nu:options.nu??0.25,
    thickness:options.thickness??0.02,imposedStrain:options.imposedStrain??1e-4
  };
  validate(definition);
  const nodes:PlaneStressQ4Model["nodes"]=[];
  const id=(i:number,j:number)=>"MI_"+i+"_"+j;
  for(let j=0;j<=definition.ny;j++)for(let i=0;i<=definition.nx;i++){
    nodes.push({id:id(i,j),x:-definition.width/2+i*definition.width/definition.nx,
      y:-definition.height/2+j*definition.height/definition.ny});
  }
  const elements:PlaneStressQ4Model["elements"]=[];
  for(let j=0;j<definition.ny;j++)for(let i=0;i<definition.nx;i++){
    const top=j>=definition.ny/2;
    elements.push({id:"MIQ_"+i+"_"+j,nodes:[id(i,j),id(i+1,j),id(i+1,j+1),id(i,j+1)],
      material:top?"Top material":"Bottom material"});
  }
  const supports=nodes.filter(node=>{
    const i=Math.round((node.x+definition.width/2)/definition.width*definition.nx);
    const j=Math.round((node.y+definition.height/2)/definition.height*definition.ny);
    return i===0||i===definition.nx||j===0||j===definition.ny;
  }).map(node=>({node:node.id,ux:definition.imposedStrain*node.x,
    uy:-definition.nu*definition.imposedStrain*node.y}));
  return {definition,model:{nodes,elements,materials:[
    {id:"Top material",E:definition.ETop,nu:definition.nu,thickness:definition.thickness},
    {id:"Bottom material",E:definition.EBottom,nu:definition.nu,thickness:definition.thickness}
  ],loads:[],supports,edgeTractions:[],bodyForces:[]}};
}

function splitToCST(model:PlaneStressQ4Model):PlaneStressCSTModel {
  const elements:PlaneStressCSTModel["elements"]=[];
  for(const [index,quad] of model.elements.entries()){
    const [a,b,c,d]=quad.nodes;
    if(index%2===0)elements.push(
      {id:quad.id+"_1",nodes:[a,b,c],material:quad.material},
      {id:quad.id+"_2",nodes:[a,c,d],material:quad.material}
    );
    else elements.push(
      {id:quad.id+"_1",nodes:[a,b,d],material:quad.material},
      {id:quad.id+"_2",nodes:[b,c,d],material:quad.material}
    );
  }
  return {nodes:model.nodes,materials:model.materials,elements,loads:model.loads,supports:model.supports,
    edgeTractions:[],bodyForces:[]};
}

type Stress={sx:number;sy:number;txy:number};
function mean(values:number[]):number{return values.reduce((sum,v)=>sum+v,0)/values.length;}
function evaluateFormulation(
  definition:MaterialInterfaceDefinition,
  model:PlaneStressQ4Model,
  stressByElement:Map<string,Stress>,
  displacement:Record<string,{ux:number;uy:number}>,
  solver:{iterations:number;relativeResidual:number},
  forceBalance:number
):MaterialInterfaceFormulationResult {
  const top=[...stressByElement].filter(([id])=>Number(id.split("_").at(-1))>=definition.ny/2);
  const bottom=[...stressByElement].filter(([id])=>Number(id.split("_").at(-1))<definition.ny/2);
  const topSx=mean(top.map(([,s])=>s.sx)),bottomSx=mean(bottom.map(([,s])=>s.sx));
  const maxExpected=Math.max(definition.ETop,definition.EBottom)*definition.imposedStrain;
  const maximumNormalizedStressError=Math.max(
    ...top.map(([,s])=>Math.hypot(s.sx-definition.ETop*definition.imposedStrain,s.sy,s.txy)),
    ...bottom.map(([,s])=>Math.hypot(s.sx-definition.EBottom*definition.imposedStrain,s.sy,s.txy))
  )/maxExpected;
  const interfaceTop=[...stressByElement].filter(([id])=>Number(id.split("_").at(-1))===definition.ny/2);
  const interfaceBottom=[...stressByElement].filter(([id])=>Number(id.split("_").at(-1))===definition.ny/2-1);
  const interfaceTractionJumpNormalized=Math.hypot(
    mean(interfaceTop.map(([,s])=>s.sy))-mean(interfaceBottom.map(([,s])=>s.sy)),
    mean(interfaceTop.map(([,s])=>s.txy))-mean(interfaceBottom.map(([,s])=>s.txy))
  )/maxExpected;
  const interfaceNodes=model.nodes.filter(node=>Math.abs(node.y)<1e-12);
  const interfaceDisplacementError=Math.max(...interfaceNodes.map(node=>{
    const actual=displacement[node.id],expectedUx=definition.imposedStrain*node.x,expectedUy=0;
    return Math.hypot(actual.ux-expectedUx,actual.uy-expectedUy);
  }));
  return {iterations:solver.iterations,relativeResidual:solver.relativeResidual,
    forceBalanceRelative:forceBalance/(maxExpected*definition.height*definition.thickness),
    maximumNormalizedStressError,interfaceTractionJumpNormalized,interfaceDisplacementError,
    topMeanSigmaX:topSx,bottomMeanSigmaX:bottomSx,observedSigmaXRatio:topSx/bottomSx,
    expectedSigmaXRatio:definition.ETop/definition.EBottom};
}

/** Exact affine patch solution for a horizontal perfectly bonded interface, same Poisson ratio, and plane stress. */
export function runMaterialInterfacePatchTest(options:MaterialInterfaceOptions={}):MaterialInterfaceStudy {
  const {model,definition}=generateMaterialInterfacePatch(options);
  const cstModel=splitToCST(model);
  const q4=solveQ4_2DSparse(model,"plane-stress",{tolerance:1e-10,preconditioner:"ichol0"});
  const cst=solveCST2DSparse(cstModel,"plane-stress",{tolerance:1e-10});
  const q4Stress=new Map<string,Stress>();
  for(const element of model.elements){
    const gps=q4.elements[element.id].integrationPoints;
    q4Stress.set(element.id,{sx:mean(gps.map(gp=>gp.stress.sx)),sy:mean(gps.map(gp=>gp.stress.sy)),
      txy:mean(gps.map(gp=>gp.stress.txy))});
  }
  const cstStress=new Map<string,Stress>();
  for(const element of cstModel.elements){
    const parent=element.id.replace(/_[12]$/,"");
    const value=cst.elements[element.id].stress;
    const previous=cstStress.get(parent);
    cstStress.set(parent,previous?{sx:(previous.sx+value.sx)/2,sy:(previous.sy+value.sy)/2,txy:(previous.txy+value.txy)/2}
      :{sx:value.sx,sy:value.sy,txy:value.txy});
  }
  const q4Result=evaluateFormulation(definition,model,q4Stress,q4.displacement,q4.solver,q4.forceBalance.resultant);
  const cstResult=evaluateFormulation(definition,model,cstStress,cst.displacement,cst.solver,cst.forceBalance.resultant);
  return {definition,nodes:model.nodes.length,q4Elements:model.elements.length,cstElements:cstModel.elements.length,dofs:2*model.nodes.length,
    q4:q4Result,cst:cstResult,
    exactSolution:{topSigmaX:definition.ETop*definition.imposedStrain,bottomSigmaX:definition.EBottom*definition.imposedStrain,
      sigmaY:0,tauXY:0,interfaceNormalTraction:0},
    interpretation:[
      "The horizontal interface is perfectly bonded and aligned with element edges; both materials share the same Poisson ratio.",
      "The exact affine plane-stress solution has uniform epsilon_x, epsilon_y=-nu*epsilon_x, sigma_yy=tau_xy=0, while sigma_xx=E*epsilon_x may jump across the interface.",
      "Displacement is single-valued at shared interface nodes. The interface traction vector (tau_xy,sigma_yy) must remain continuous; continuity of tangential sigma_xx is neither expected nor required.",
      "This is a manufactured/patch verification case for linear plane stress, not an experimental validation of general interface behaviour, debonding or imperfect bonding."
    ]};
}
