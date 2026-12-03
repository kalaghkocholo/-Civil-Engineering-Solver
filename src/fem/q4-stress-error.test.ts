import { describe, expect, it } from "vitest";
import type { PlaneStressQ4Model } from "../domain/model";
import { estimateQ4StressError } from "./q4-stress-error";
import { recoverQ4NodalStressSPR } from "./stress-recovery";
function twoElementPatch(): PlaneStressQ4Model {
  return { nodes:[{id:"A",x:0,y:0},{id:"B",x:1,y:0},{id:"C",x:1,y:1},{id:"D",x:0,y:1},{id:"E",x:2,y:0},{id:"F",x:2,y:1}],
    materials:[{id:"steel",E:200e9,nu:.3,thickness:.02}],
    elements:[{id:"L",nodes:["A","B","C","D"],material:"steel"},{id:"R",nodes:["B","E","F","C"],material:"steel"}],loads:[],supports:[]};
}
function elementResult(sx:number) {
  const g=1/Math.sqrt(3), points=[[-g,-g],[-g,g],[g,-g],[g,g]];
  return {area:1,integrationPoints:points.map(([xi,eta])=>({xi,eta,determinantJ:.25,
    stress:{sx,sy:0,txy:0,sz:0},strain:{ex:0,ey:0,gammaXY:0},vonMises:Math.abs(sx)}))};
}
const result=(left:number,right:number)=>({elements:{L:elementResult(left),R:elementResult(right)}} as any);
describe("Q4 stress-error recovery indicator",()=>{
 it("returns zero error for a constant-stress patch",()=>{
  const estimate=estimateQ4StressError(twoElementPatch(),result(12e6,12e6));
  expect(estimate.globalRelativeError).toBeCloseTo(0,9);
  expect(estimate.elements.every(row=>row.errorEnergy<1e-5)).toBe(true);
  expect(estimate.totalRecoveredEnergy).toBeGreaterThan(0);
  expect(estimate).toMatchObject({
    estimatorId: "q4-zz-spr-interior-jump-v1",
    evidenceStatus: "heuristic-not-certified",
    guaranteedUpperBound: false
  });
  expect(estimate.omittedContributions).toContain("material-interface-traction-jump");
 });
 it("detects inter-element stress variation after nodal patch averaging",()=>{
  const estimate=estimateQ4StressError(twoElementPatch(),result(10e6,12e6));
  expect(estimate.globalRelativeError).toBeGreaterThan(1e-4);
  expect(estimate.elements.every(row=>row.errorEnergy>0)).toBe(true);
  expect(estimate.elements.every(row=>(row.equilibriumJumpEnergy ?? 0)>0)).toBe(true);
 });
 it("uses SPR recovered nodal values in the energy indicator when explicitly supplied",()=>{
  const model=twoElementPatch(), solved=result(12e6,12e6);
  const spr=recoverQ4NodalStressSPR(model,solved);
  const estimate=estimateQ4StressError(model,solved,"plane-stress",spr);
  expect(estimate.recoveryMethod).toBe("Q4-linear-polynomial-SPR");
  expect(estimate.globalRelativeError).toBeCloseTo(0,9);
  expect(estimate.elements.every(row=>row.equilibriumJumpEnergy===0)).toBe(true);
 });
 it("rejects missing or incomplete Gauss-point data",()=>{
  expect(()=>estimateQ4StressError(twoElementPatch(),{elements:{L:{area:1,integrationPoints:[]},R:elementResult(12e6)}} as any)).toThrow(/four Gauss-point/);
 });
});
