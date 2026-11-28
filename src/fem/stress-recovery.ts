import type { PlaneStressCSTModel, PlaneStressQ4Model } from "../domain/model";
import type { PlaneStressCSTResult, CSTFormulation } from "./plane-stress-cst";
import type { PlaneStressQ4Result } from "./plane-stress-q4";
import { q4ShapeFunctions } from "./q4-element";

export type RecoveredStress = { sx:number; sy:number; txy:number; sz:number; vonMises:number };
export type RecoveredStrain = { ex:number; ey:number; gammaXY:number };
export type RecoveredContinuumState = { stress:RecoveredStress; strain:RecoveredStrain };
export type NodalRecoveryContribution = {
  nodeId:string;
  elementId:string;
  materialId:string;
  elementState:RecoveredContinuumState;
  averagedState:RecoveredContinuumState;
  smoothingDeltaNorm:number;
};
export type StressRecoveryResult = {
  method:"CST-area-weighted-material-region-average"|"Q4-gauss-point-extrapolation-and-area-weighted-material-region-average";
  contributions:NodalRecoveryContribution[];
  note:string;
  maxSmoothingDeltaNorm:number;
};

function vonMises(s:Pick<RecoveredStress,"sx"|"sy"|"txy"|"sz">) {
  return Math.sqrt(0.5*((s.sx-s.sy)**2+(s.sy-s.sz)**2+(s.sz-s.sx)**2)+3*s.txy*s.txy);
}
function finiteState(state:RecoveredContinuumState) {
  return Object.values(state.stress).concat(Object.values(state.strain)).every(Number.isFinite);
}
function stateNorm(state:RecoveredContinuumState) {
  return Math.hypot(state.stress.sx,state.stress.sy,Math.SQRT2*state.stress.txy,state.stress.sz,
    state.strain.ex,state.strain.ey,state.strain.gammaXY);
}
function differenceNorm(a:RecoveredContinuumState,b:RecoveredContinuumState) {
  return Math.hypot(a.stress.sx-b.stress.sx,a.stress.sy-b.stress.sy,Math.SQRT2*(a.stress.txy-b.stress.txy),
    a.stress.sz-b.stress.sz,a.strain.ex-b.strain.ex,a.strain.ey-b.strain.ey,a.strain.gammaXY-b.strain.gammaXY);
}
function weightedAverage(items:{state:RecoveredContinuumState;weight:number}[]):RecoveredContinuumState {
  const total=items.reduce((sum,item)=>sum+item.weight,0);
  if(!(total>0)||!Number.isFinite(total)) throw new Error("Stress recovery encountered invalid nodal averaging weights.");
  const keys=["sx","sy","txy","sz"] as const;
  const strainKeys=["ex","ey","gammaXY"] as const;
  const stress={} as RecoveredStress, strain={} as RecoveredStrain;
  for(const key of keys) stress[key]=items.reduce((sum,item)=>sum+item.state.stress[key]*item.weight,0)/total;
  for(const key of strainKeys) strain[key]=items.reduce((sum,item)=>sum+item.state.strain[key]*item.weight,0)/total;
  stress.vonMises=vonMises(stress);
  const result={stress,strain};
  if(!finiteState(result)||!Number.isFinite(stress.vonMises)) throw new Error("Stress recovery produced non-finite averaged state.");
  return result;
}
function assembleContributions(
  method:StressRecoveryResult["method"],
  raw:{nodeId:string;elementId:string;materialId:string;weight:number;state:RecoveredContinuumState}[],
  note:string
):StressRecoveryResult {
  const groups=new Map<string,typeof raw>();
  for(const item of raw){
    if(!Number.isFinite(item.weight)||item.weight<=0||!finiteState(item.state)) throw new Error("Stress recovery input contains invalid element state or weight.");
    const key=item.materialId+"\u0000"+item.nodeId;
    const group=groups.get(key)??[];group.push(item);groups.set(key,group);
  }
  const averaged=new Map<string,RecoveredContinuumState>();
  for(const [key,items] of groups) averaged.set(key,weightedAverage(items.map(item=>({state:item.state,weight:item.weight}))));
  const contributions=raw.map(item=>{
    const average=averaged.get(item.materialId+"\u0000"+item.nodeId)!;
    return {nodeId:item.nodeId,elementId:item.elementId,materialId:item.materialId,elementState:item.state,
      averagedState:average,smoothingDeltaNorm:differenceNorm(item.state,average)};
  });
  return {method,contributions,note,maxSmoothingDeltaNorm:contributions.reduce((max,item)=>Math.max(max,item.smoothingDeltaNorm),0)};
}

export function recoverCSTNodalStress(model:PlaneStressCSTModel,result:PlaneStressCSTResult):StressRecoveryResult {
  const materials=new Set(model.materials.map(m=>m.id));
  const raw:{nodeId:string;elementId:string;materialId:string;weight:number;state:RecoveredContinuumState}[]=[];
  for(const element of model.elements){
    if(!materials.has(element.material)) throw new Error(`CST recovery element ${element.id} references missing material.`);
    const state=result.elements[element.id];
    if(!state) throw new Error(`CST recovery is missing results for element ${element.id}.`);
    const stress={sx:state.stress.sx,sy:state.stress.sy,txy:state.stress.txy,sz:state.stress.sz??0};
    const recovered={stress:{...stress,vonMises:vonMises(stress)},strain:{...state.strain}};
    if(!finiteState(recovered)) throw new Error(`CST recovery has non-finite results for element ${element.id}.`);
    for(const nodeId of element.nodes) raw.push({nodeId,elementId:element.id,materialId:element.material,weight:state.area,state:recovered});
  }
  return assembleContributions("CST-area-weighted-material-region-average",raw,
    "CST has constant strain and stress per element. Nodal values are area-weighted averages of adjacent element-constant states, partitioned by material ID; different materials are never blended. Smoothing deltas are differences from this average, not error estimates.");
}

function solve4(matrix:number[][],rhs:number[]):number[]{
  const a=matrix.map((row,i)=>[...row,rhs[i]]);
  for(let col=0;col<4;col++){
    let pivot=col;
    for(let row=col+1;row<4;row++) if(Math.abs(a[row][col])>Math.abs(a[pivot][col])) pivot=row;
    if(!Number.isFinite(a[pivot][col])||Math.abs(a[pivot][col])<1e-12) throw new Error("Q4 stress extrapolation matrix is singular.");
    [a[col],a[pivot]]=[a[pivot],a[col]];
    const d=a[col][col];for(let j=col;j<=4;j++)a[col][j]/=d;
    for(let row=0;row<4;row++){if(row===col)continue;const f=a[row][col];for(let j=col;j<=4;j++)a[row][j]-=f*a[col][j];}
  }
  return a.map(row=>row[4]);
}

export function recoverQ4NodalStress(
  model:PlaneStressQ4Model,result:PlaneStressQ4Result,formulation:CSTFormulation="plane-stress"
):StressRecoveryResult{
  if(formulation!=="plane-stress"&&formulation!=="plane-strain")throw new Error("Unsupported Q4 stress recovery formulation.");
  const materials=new Set(model.materials.map(m=>m.id));
  const g=1/Math.sqrt(3),gp:[number,number][]=[[-g,-g],[-g,g],[g,-g],[g,g]];
  const extrapolation=gp.map(([xi,eta])=>q4ShapeFunctions(xi,eta));
  const raw:{nodeId:string;elementId:string;materialId:string;weight:number;state:RecoveredContinuumState}[]=[];
  for(const element of model.elements){
    if(!materials.has(element.material))throw new Error(`Q4 recovery element ${element.id} references missing material.`);
    const elementResult=result.elements[element.id];
    if(!elementResult||elementResult.integrationPoints.length!==4)throw new Error(`Q4 recovery requires four Gauss-point states for element ${element.id}.`);
    const points=elementResult.integrationPoints;
    for(let i=0;i<4;i++)if(Math.abs(points[i].xi-gp[i][0])>1e-8||Math.abs(points[i].eta-gp[i][1])>1e-8)
      throw new Error(`Q4 recovery Gauss-point ordering or coordinates are unexpected for element ${element.id}.`);
    const components=[
      points.map(p=>p.stress.sx),points.map(p=>p.stress.sy),points.map(p=>p.stress.txy),points.map(p=>p.stress.sz),
      points.map(p=>p.strain.ex),points.map(p=>p.strain.ey),points.map(p=>p.strain.gammaXY)
    ];
    const nodal=components.map(values=>solve4(extrapolation,values));
    for(let i=0;i<4;i++){
      const stress={sx:nodal[0][i],sy:nodal[1][i],txy:nodal[2][i],sz:formulation==="plane-strain"?nodal[3][i]:0};
      const state={stress:{...stress,vonMises:vonMises(stress)},strain:{ex:nodal[4][i],ey:nodal[5][i],gammaXY:nodal[6][i]}};
      if(!finiteState(state)||!Number.isFinite(state.stress.vonMises))throw new Error(`Q4 extrapolation produced non-finite state for element ${element.id}.`);
      raw.push({nodeId:element.nodes[i],elementId:element.id,materialId:element.material,weight:elementResult.area,state});
    }
  }
  return assembleContributions("Q4-gauss-point-extrapolation-and-area-weighted-material-region-average",raw,
    "Q4 tensor stress and strain components are extrapolated from the four 2×2 Gauss points to element nodes; von Mises is recomputed from the extrapolated tensor. Shared-node averages are area-weighted and partitioned by material ID. Extrapolated values may overshoot and are not error estimates.");
}
