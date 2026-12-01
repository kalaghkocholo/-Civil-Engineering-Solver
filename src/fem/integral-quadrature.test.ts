import {describe,expect,it} from "vitest";
import {compileIntegrand,estimateGaussRefinementDifference,integrateCompositeGaussLegendre,integrateGaussLegendre} from "./integral-quadrature";
describe("standalone Gauss-Legendre integral calculator",()=>{
it("integrates constants and linear functions with one point",()=>{expect(integrateGaussLegendre("3",-2,4,1).value).toBeCloseTo(18,13);expect(integrateGaussLegendre("2*x+1",-1,3,1).value).toBeCloseTo(12,13);});
it("integrates polynomials through degree three with two points",()=>{expect(integrateGaussLegendre("x^3 - 2*x + 4",-2,3,2).value).toBeCloseTo(31.25,12);});
it("integrates polynomials through degree five with three points",()=>{expect(integrateGaussLegendre("x^5 - 2*x^4 + 3*x^2 - 7",-1,2,3).value).toBeCloseTo(-14.7,12);});
it("preserves sign when the bounds are reversed",()=>{const f=integrateGaussLegendre("x^2",0,2,3).value,r=integrateGaussLegendre("x^2",2,0,3).value;expect(r).toBeCloseTo(-f,13);});
it("supports trig functions, constants, and nested expressions",()=>{expect(integrateGaussLegendre("sin(pi/2)",0,2,1).value).toBeCloseTo(2,13);expect(compileIntegrand("sqrt(x^2)+abs(-2)")(3)).toBeCloseTo(5,13);});
it("supports composite panels and reports each panel's points",()=>{const r=integrateCompositeGaussLegendre("x^2",0,1,1,4);expect(r.subintervals).toBe(4);expect(r.evaluations).toHaveLength(4);expect(r.evaluations.map(p=>p.subinterval)).toEqual([1,2,3,4]);expect(r.value).toBeCloseTo(0.328125,13);});
it("reports the N-to-2N refinement difference",()=>{const e=estimateGaussRefinementDifference("x^2",0,1,1,2);expect(e.coarse.subintervals).toBe(2);expect(e.refined.subintervals).toBe(4);expect(e.absoluteDifference).toBeCloseTo(0.015625,13);expect(e.relativeDifferencePercent).not.toBeNull();});
it("validates panel counts and preserves reversed-bound orientation",()=>{expect(()=>integrateCompositeGaussLegendre("x",0,1,2,0)).toThrow(/between 1 and 1000/);const f=integrateCompositeGaussLegendre("x^2",0,1,3,4).value,r=integrateCompositeGaussLegendre("x^2",1,0,3,4).value;expect(r).toBeCloseTo(-f,13);});
it("rejects unknown symbols and non-finite evaluations",()=>{expect(()=>compileIntegrand("y+1")).toThrow(/Unknown symbol/);expect(()=>integrateGaussLegendre("1/x",-1,1,1)).toThrow(/not finite/);});
});
