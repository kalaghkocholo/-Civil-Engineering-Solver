import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { estimateQ4StressError } from "./q4-stress-error";
import { recoverQ4NodalStressSPR } from "./stress-recovery";

function twoElementPatch(): PlaneStressQ4Model {
  return {
    nodes: [
      {id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},
      {id:"D",x:0,y:1},{id:"E",x:2,y:0},{id:"F",x:2,y:1}
    ],
    materials:[{id:"steel",E:200e9,nu:.3,thickness:.02}],
    elements:[
      {id:"L",nodes:["A","B","C","D"],material:"steel"},
      {id:"R",nodes:["B","E","F","C"],material:"steel"}
    ],
    loads:[],supports:[],
    // Exact boundary traction for the constant sigma_x patch (12 MPa).
    edgeTractions:[
      {id:"left",element:"L",edge:3,tx:-12e6,ty:0},
      {id:"bottom-left",element:"L",edge:0,tx:0,ty:0},
      {id:"top-left",element:"L",edge:2,tx:0,ty:0},
      {id:"bottom-right",element:"R",edge:0,tx:0,ty:0},
      {id:"right",element:"R",edge:1,tx:12e6,ty:0},
      {id:"top-right",element:"R",edge:2,tx:0,ty:0}
    ]
  };
}
function elementResult(sx:number) {
  const g=1/Math.sqrt(3), points=[[-g,-g],[-g,g],[g,-g],[g,g]];
  return {area:1,integrationPoints:points.map(([xi,eta])=>({xi,eta,determinantJ:.25,
    stress:{sx,sy:0,txy:0,sz:0},strain:{ex:0,ey:0,gammaXY:0},vonMises:Math.abs(sx)}))};
}
const result=(left:number,right:number)=>({elements:{L:elementResult(left),R:elementResult(right)}} as any);

describe("Q4 stress-error recovery and residual indicator",()=>{
 it("returns zero indicator for an equilibrated constant-stress patch",()=>{
  const estimate=estimateQ4StressError(twoElementPatch(),result(12e6,12e6));
  expect(estimate.globalRelativeError).toBeCloseTo(0,8);
  expect(estimate.elements.every(row=>row.errorEnergy<1e-4)).toBe(true);
  expect(estimate.totalRecoveredEnergy).toBeGreaterThan(0);
  expect(estimate).toMatchObject({
    estimatorId:"q4-zz-spr-residual-v2",
    evidenceStatus:"heuristic-not-certified",
    guaranteedUpperBound:false
  });
  expect(estimate.omittedContributions).toContain("equilibrated-stress-reconstruction");
 });
 it("detects same-material interior traction jumps",()=>{
  const estimate=estimateQ4StressError(twoElementPatch(),result(10e6,12e6));
  expect(estimate.globalRelativeError).toBeGreaterThan(1e-4);
  expect(estimate.elements.every(row=>row.errorEnergy>0)).toBe(true);
  expect(estimate.elements.every(row=>(row.equilibriumJumpEnergy ?? 0)>0)).toBe(true);
 });
 it("detects traction jumps across a material interface",()=>{
  const model=twoElementPatch();
  model.materials.push({id:"aluminium",E:70e9,nu:.33,thickness:.02});
  model.elements[1].material="aluminium";
  const estimate=estimateQ4StressError(model,result(10e6,12e6));
  expect(estimate.elements.every(row=>(row.materialInterfaceJumpEnergy ?? 0)>0)).toBe(true);
  expect(estimate.omittedContributions).not.toContain("material-interface-traction-jump");
 });
 it("detects nonzero element equilibrium residual from body force",()=>{
  const model=twoElementPatch();
  model.bodyForces=[{id:"gravity",element:"L",bx:1000,by:0}];
  const zero=result(0,0);
  const estimate=estimateQ4StressError(model,zero);
  expect(estimate.elements[0].elementEquilibriumEnergy).toBeGreaterThan(0);
  expect(estimate.relativeIndicatorStatus).toBe("zero-reference-energy");
  expect(Number.isFinite(estimate.globalRelativeError)).toBe(true);
 });
 it("detects Neumann boundary traction mismatch",()=>{
  const model=twoElementPatch();
  delete model.edgeTractions;
  const estimate=estimateQ4StressError(model,result(12e6,12e6));
  expect(estimate.elements.some(row=>(row.boundaryTractionEnergy ?? 0)>0)).toBe(true);
 });
 it("uses supplied SPR recovered nodal values",()=>{
  const model=twoElementPatch(), solved=result(12e6,12e6);
  const spr=recoverQ4NodalStressSPR(model,solved);
  const estimate=estimateQ4StressError(model,solved,"plane-stress",spr);
  expect(estimate.recoveryMethod).toBe("Q4-linear-polynomial-SPR");
  expect(estimate.globalRelativeError).toBeCloseTo(0,8);
  expect(estimate.elements.every(row=>row.equilibriumJumpEnergy===0)).toBe(true);
 });
 it("rejects missing or incomplete Gauss-point data",()=>{
  expect(()=>estimateQ4StressError(twoElementPatch(),{elements:{L:{area:1,integrationPoints:[]},R:elementResult(12e6)}} as any)).toThrow(/four Gauss-point/);
 });
});
