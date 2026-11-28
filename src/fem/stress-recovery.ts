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
  regionId:string;
  elementState:RecoveredContinuumState;
  averagedState:RecoveredContinuumState;
  smoothingDeltaNorm:number;
  sprPatchSampleCount?:number;
  sprPolynomialOrder?:1;
};
export type StressRecoveryOptions = { maxNormalizedJump?:number };
const DEFAULT_MAX_NORMALIZED_JUMP = 0.25;
export type StressRecoveryResult = {
  method:"CST-area-weighted-material-region-average"|"Q4-gauss-point-extrapolation-and-area-weighted-material-region-average"|"Q4-linear-polynomial-SPR";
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
function differenceNorm(a:RecoveredContinuumState,b:RecoveredContinuumState) {
  // Stress-only tensor norm: all terms are Pa, so the result is dimensionally consistent.
  // Strain differences remain available through elementState and averagedState separately.
  return Math.hypot(a.stress.sx-b.stress.sx,a.stress.sy-b.stress.sy,
    Math.SQRT2*(a.stress.txy-b.stress.txy),a.stress.sz-b.stress.sz);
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
function elementAdjacency(elements:{id:string;nodes:string[]}[]):Set<string>{
  const edges=new Map<string,string[]>();
  for(const element of elements){
    const n=element.nodes;
    const pairs=n.length===3?[[n[0],n[1]],[n[1],n[2]],[n[2],n[0]]]:[[n[0],n[1]],[n[1],n[2]],[n[2],n[3]],[n[3],n[0]]];
    for(const pair of pairs){const key=[...pair].sort().join("\u0000");const owners=edges.get(key)??[];owners.push(element.id);edges.set(key,owners);}
  }
  const adjacent=new Set<string>();
  for(const [edge,owners] of edges){if(owners.length>2)throw new Error("Stress recovery found a non-manifold edge "+edge.replace("\u0000"," / ")+".");if(owners.length===2)adjacent.add([owners[0],owners[1]].sort().join("\u0000"));}
  return adjacent;
}
function normalizedStressJump(a:RecoveredContinuumState,b:RecoveredContinuumState):number{
  const norm=(s:RecoveredStress)=>Math.hypot(s.sx,s.sy,Math.SQRT2*s.txy,s.sz);
  const jump=Math.hypot(a.stress.sx-b.stress.sx,a.stress.sy-b.stress.sy,Math.SQRT2*(a.stress.txy-b.stress.txy),a.stress.sz-b.stress.sz);
  return jump/Math.max(norm(a.stress),norm(b.stress),1);
}
function assembleContributions(method:StressRecoveryResult["method"],raw:{nodeId:string;elementId:string;materialId:string;weight:number;state:RecoveredContinuumState}[],note:string,adjacent:Set<string>,maxNormalizedJump:number):StressRecoveryResult{
  if(!Number.isFinite(maxNormalizedJump)||maxNormalizedJump<0||maxNormalizedJump>2)throw new Error("Stress recovery maximum normalized jump must be finite and between 0 and 2.");
  const groups=new Map<string,typeof raw>();
  for(const item of raw){if(!Number.isFinite(item.weight)||item.weight<=0||!finiteState(item.state))throw new Error("Stress recovery input contains invalid element state or weight.");const key=item.materialId+"\u0000"+item.nodeId;const group=groups.get(key)??[];group.push(item);groups.set(key,group);}
  const contributions:NodalRecoveryContribution[]=[];
  for(const items of groups.values()){
    const remaining=new Set(items.map((_,index)=>index));let regionIndex=0;
    while(remaining.size){const seed=remaining.values().next().value as number;remaining.delete(seed);const cluster=[seed],queue=[seed];
      while(queue.length){const current=queue.shift()!;for(const candidate of [...remaining]){const a=items[current],b=items[candidate];const pair=[a.elementId,b.elementId].sort().join("\u0000");if(adjacent.has(pair)&&normalizedStressJump(a.state,b.state)<=maxNormalizedJump){remaining.delete(candidate);cluster.push(candidate);queue.push(candidate);}}}
      const clusterItems=cluster.map(index=>items[index]);const average=weightedAverage(clusterItems.map(item=>({state:item.state,weight:item.weight})));
      const regionId=clusterItems[0].materialId+":"+clusterItems[0].nodeId+":"+regionIndex++;
      for(const item of clusterItems)contributions.push({nodeId:item.nodeId,elementId:item.elementId,materialId:item.materialId,regionId,elementState:item.state,averagedState:average,smoothingDeltaNorm:differenceNorm(item.state,average)});
    }
  }
  return {method,contributions,note,maxSmoothingDeltaNorm:contributions.reduce((max,item)=>Math.max(max,item.smoothingDeltaNorm),0)};
}
export function recoverCSTNodalStress(model:PlaneStressCSTModel,result:PlaneStressCSTResult,options:StressRecoveryOptions={}):StressRecoveryResult {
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
  const threshold=options.maxNormalizedJump??DEFAULT_MAX_NORMALIZED_JUMP;
  return assembleContributions("CST-area-weighted-material-region-average",raw,
    "CST stress is constant per element. Nodal averaging is area-weighted and restricted to edge-connected same-material contributions with normalized tensor-stress jump <= "+threshold+". This heuristic preserves strong same-material jumps; it is not an error estimator.",elementAdjacency(model.elements),threshold);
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
  model:PlaneStressQ4Model,result:PlaneStressQ4Result,formulation:CSTFormulation="plane-stress",options:StressRecoveryOptions={}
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
  const threshold=options.maxNormalizedJump??DEFAULT_MAX_NORMALIZED_JUMP;
  return assembleContributions("Q4-gauss-point-extrapolation-and-area-weighted-material-region-average",raw,
    "Q4 tensor components are extrapolated from four 2x2 Gauss points; von Mises is recomputed from the tensor. Nodal averaging is restricted to edge-connected same-material contributions with normalized tensor-stress jump <= "+threshold+". This heuristic is not an error estimator; extrapolated values may overshoot.",elementAdjacency(model.elements),threshold);
}


type SPRSample = { x:number; y:number; weight:number; values:number[] };

/** Weighted first-order polynomial least-squares fit in a node-centred, scaled coordinate patch. */
function fitSPRAtNode(samples: SPRSample[], node:{x:number;y:number}, scale:number):number[] {
  if(samples.length<3) throw new Error("Q4 SPR patch has fewer than three Gauss-point samples.");
  const normal=Array.from({length:3},()=>[0,0,0]);
  const rhs=Array.from({length:7},()=>[0,0,0]);
  for(const sample of samples) {
    const basis=[1,(sample.x-node.x)/scale,(sample.y-node.y)/scale];
    if(!Number.isFinite(sample.weight)||sample.weight<=0||!basis.every(Number.isFinite)||!sample.values.every(Number.isFinite))
      throw new Error("Q4 SPR patch contains invalid coordinates, weights, or Gauss-point values.");
    for(let i=0;i<3;i++) for(let j=0;j<3;j++) normal[i][j]+=sample.weight*basis[i]*basis[j];
    for(let component=0;component<7;component++) for(let i=0;i<3;i++)
      rhs[component][i]+=sample.weight*basis[i]*sample.values[component];
  }
  const solve=(matrix:number[][], vector:number[])=>{
    const a=matrix.map((row,i)=>[...row,vector[i]]);
    let matrixScale=Math.max(...matrix.flat().map(Math.abs));
    if(!(matrixScale>0)||!Number.isFinite(matrixScale)) throw new Error("Q4 SPR patch is rank deficient.");
    for(let col=0;col<3;col++) {
      let pivot=col;
      for(let row=col+1;row<3;row++) if(Math.abs(a[row][col])>Math.abs(a[pivot][col])) pivot=row;
      if(!Number.isFinite(a[pivot][col])||Math.abs(a[pivot][col])<=matrixScale*1e-11)
        throw new Error("Q4 SPR patch is rank deficient; first-order polynomial recovery is unavailable.");
      [a[col],a[pivot]]=[a[pivot],a[col]];
      const diagonal=a[col][col];
      for(let j=col;j<=3;j++) a[col][j]/=diagonal;
      for(let row=0;row<3;row++) { if(row===col) continue; const factor=a[row][col]; for(let j=col;j<=3;j++) a[row][j]-=factor*a[col][j]; }
    }
    return a.map(row=>row[3]);
  };
  // At the target node the scaled coordinates are (0,0), so the fitted value is the intercept.
  return rhs.map(vector=>solve(normal,vector)[0]);
}

/**
 * Superconvergent Patch Recovery (SPR) using a weighted linear polynomial
 * least-squares fit to raw Q4 Gauss-point tensor/strain components on each
 * material- and stress-jump-partitioned nodal patch. This is not the
 * superconvergent variant requiring a proven superconvergence location.
 */
export function recoverQ4NodalStressSPR(
  model:PlaneStressQ4Model,result:PlaneStressQ4Result,formulation:CSTFormulation="plane-stress",options:StressRecoveryOptions={}
):StressRecoveryResult {
  const extrapolated=recoverQ4NodalStress(model,result,formulation,options);
  const nodeById=new Map(model.nodes.map(node=>[node.id,node]));
  const elementById=new Map(model.elements.map(element=>[element.id,element]));
  const groups=new Map<string,NodalRecoveryContribution[]>();
  for(const contribution of extrapolated.contributions) {
    const key=contribution.nodeId+"\\u0000"+contribution.regionId;
    const group=groups.get(key)??[]; group.push(contribution); groups.set(key,group);
  }
  const g=1/Math.sqrt(3), expected:[number,number][]=[[-g,-g],[-g,g],[g,-g],[g,g]];
  const recovered:NodalRecoveryContribution[]=[];
  for(const group of groups.values()) {
    const first=group[0], node=nodeById.get(first.nodeId);
    if(!node) throw new Error("Q4 SPR patch references a missing target node.");
    const elementIds=[...new Set(group.map(item=>item.elementId))];
    const samples:SPRSample[]=[];
    for(const elementId of elementIds) {
      const element=elementById.get(elementId), elementResult=result.elements[elementId];
      if(!element||!elementResult||elementResult.integrationPoints.length!==4)
        throw new Error("Q4 SPR patch requires four Gauss-point states for every contributing element.");
      const coordinates=element.nodes.map(id=>nodeById.get(id));
      if(coordinates.some(value=>!value)) throw new Error("Q4 SPR element references a missing node.");
      for(let i=0;i<4;i++) {
        const point=elementResult.integrationPoints[i];
        if(Math.abs(point.xi-expected[i][0])>1e-8||Math.abs(point.eta-expected[i][1])>1e-8)
          throw new Error("Q4 SPR Gauss-point ordering or coordinates are unexpected.");
        if(!Number.isFinite(point.determinantJ)||point.determinantJ<=0)
          throw new Error("Q4 SPR requires positive finite Gauss-point Jacobians.");
        const shape=q4ShapeFunctions(point.xi,point.eta);
        const x=shape.reduce((sum,value,index)=>sum+value*coordinates[index]!.x,0);
        const y=shape.reduce((sum,value,index)=>sum+value*coordinates[index]!.y,0);
        const material=model.materials.find(item=>item.id===element.material);
        if(!material) throw new Error("Q4 SPR element references a missing material.");
        samples.push({x,y,weight:point.determinantJ*material.thickness,values:[
          point.stress.sx,point.stress.sy,point.stress.txy,formulation==="plane-strain"?point.stress.sz:0,
          point.strain.ex,point.strain.ey,point.strain.gammaXY
        ]});
      }
    }
    const scale=Math.max(...samples.map(sample=>Math.hypot(sample.x-node.x,sample.y-node.y)),Number.MIN_VALUE);
    const fitted=fitSPRAtNode(samples,node,scale);
    const stress={sx:fitted[0],sy:fitted[1],txy:fitted[2],sz:formulation==="plane-strain"?fitted[3]:0};
    const state:RecoveredContinuumState={stress:{...stress,vonMises:vonMises(stress)},strain:{ex:fitted[4],ey:fitted[5],gammaXY:fitted[6]}};
    if(!finiteState(state)||!Number.isFinite(state.stress.vonMises)) throw new Error("Q4 SPR produced non-finite recovered nodal values.");
    for(const contribution of group) recovered.push({...contribution,averagedState:state,
      smoothingDeltaNorm:differenceNorm(contribution.elementState,state),sprPatchSampleCount:samples.length,sprPolynomialOrder:1});
  }
  return {method:"Q4-linear-polynomial-SPR",contributions:recovered,
    note:"Linear-polynomial Superconvergent Patch Recovery (SPR): seven stress/strain components are fitted by weighted least squares to raw 2x2 Gauss-point samples in each node-centred patch. Patches are partitioned by material and stress-jump regions; rank-deficient patches are rejected rather than silently downgraded. This is a recovery estimate, not a certified error bound; linear fits may be biased near singularities, interfaces, and strong gradients.",
    maxSmoothingDeltaNorm:recovered.reduce((max,item)=>Math.max(max,item.smoothingDeltaNorm),0)};
}
