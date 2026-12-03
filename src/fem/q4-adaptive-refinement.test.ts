import { describe, expect, it } from "vitest";
import type { Q4StressErrorEstimate } from "./q4-stress-error";
import { createQ4AdaptiveRefinementPlan } from "./q4-adaptive-refinement";

const estimate=(values:number[]):Q4StressErrorEstimate=>({
 estimatorId:"q4-zz-spr-residual-v2",
 evidenceStatus:"heuristic-not-certified",
 guaranteedUpperBound:false,
 omittedContributions:["singularity-and-data-oscillation","equilibrated-stress-reconstruction","computable-reliability-constant"],
 elements:values.map((errorEnergy,index)=>({elementId:"E"+(index+1),errorEnergy,recoveredEnergy:1,relativeError:errorEnergy})),
 totalErrorEnergy:Math.sqrt(values.reduce((sum,value)=>sum+value*value,0)),
 totalRecoveredEnergy:1,globalRelativeError:0,
  relativeIndicatorStatus: "defined",recoveryMethod:"Q4-linear-polynomial-SPR",
 note:"test"
});

describe("Q4 Dörfler adaptive marking plan",()=>{
 it("marks the smallest highest-indicator set reaching the requested squared-error fraction",()=>{
  const plan=createQ4AdaptiveRefinementPlan(estimate([1,3,2]),.7);
  expect(plan.selectedElementIds).toEqual(["E2","E3"]);
  expect(plan.achievedFraction).toBeCloseTo(13/14,12);
  expect(plan.rankedElements.map(row=>row.selected)).toEqual([true,true,false]);
 });
 it("uses deterministic element-id ordering for equal indicators",()=>{
  const plan=createQ4AdaptiveRefinementPlan({...estimate([2,2]),elements:[
   {elementId:"B",errorEnergy:2,recoveredEnergy:1,relativeError:2},
   {elementId:"A",errorEnergy:2,recoveredEnergy:1,relativeError:2}
  ]},.5);
  expect(plan.selectedElementIds).toEqual(["A"]);
 });
 it("biases Dörfler ranking toward a user-defined annulus and reports raw indicator capture",()=>{
  const data={...estimate([10,1]),elementCentroids:{E1:{x:5,y:0},E2:{x:0.5,y:0}}};
  const global=createQ4AdaptiveRefinementPlan(data,.5);
  const weighted=createQ4AdaptiveRefinementPlan(data,.5,[{
   center:{x:0,y:0},innerRadius:0,outerRadius:1,multiplier:200
  }]);
  expect(global.selectedElementIds).toEqual(["E1"]);
  expect(weighted.markingStrategy).toBe("critical-zone-weighted");
  expect(weighted.selectedElementIds).toEqual(["E2"]);
  expect(weighted.criticalZoneSelectedCount).toBe(1);
  expect(weighted.selectedRawIndicatorFraction).toBeCloseTo(1/101,12);
 });
 it("rejects malformed critical zones and requires centroid data",()=>{
  expect(()=>createQ4AdaptiveRefinementPlan(estimate([1]),.5,[{
   center:{x:0,y:0},innerRadius:2,outerRadius:1,multiplier:2
  }])).toThrow(/Critical zones/);
  expect(()=>createQ4AdaptiveRefinementPlan(estimate([1]),.5,[{
   center:{x:0,y:0},innerRadius:0,outerRadius:1,multiplier:2
  }])).toThrow(/centroids/);
 });
 it("returns an empty plan for a zero-error field",()=>{
  const plan=createQ4AdaptiveRefinementPlan(estimate([0,0]));
  expect(plan.selectedElementIds).toEqual([]);
  expect(plan.achievedFraction).toBe(0);
 });
 it("rejects invalid fractions and invalid or duplicate element indicators",()=>{
  expect(()=>createQ4AdaptiveRefinementPlan(estimate([1]),0)).toThrow(/fraction/);
  expect(()=>createQ4AdaptiveRefinementPlan(estimate([1]),1.1)).toThrow(/fraction/);
  expect(()=>createQ4AdaptiveRefinementPlan(estimate([-1]))).toThrow(/non-negative/);
  const duplicate=estimate([1,2]);duplicate.elements[1].elementId="E1";
  expect(()=>createQ4AdaptiveRefinementPlan(duplicate)).toThrow(/unique/);
 });
});
