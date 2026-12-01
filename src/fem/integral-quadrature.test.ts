import {describe,expect,it} from "vitest";
import {compileIntegrand,integrateGaussLegendre} from "./integral-quadrature";
describe("standalone Gauss-Legendre integral calculator",()=>{
it("integrates constants and linear functions with one point",()=>{expect(integrateGaussLegendre("3",-2,4,1).value).toBeCloseTo(18,13);expect(integrateGaussLegendre("2*x+1",-1,3,1).value).toBeCloseTo(12,13);});
it("integrates polynomials through degree three with two points",()=>{expect(integrateGaussLegendre("x^3 - 2*x + 4",-2,3,2).value).toBeCloseTo(31.25,12);});
it("integrates polynomials through degree five with three points",()=>{expect(integrateGaussLegendre("x^5 - 2*x^4 + 3*x^2 - 7",-1,2,3).value).toBeCloseTo(-14.7,12);});
it("preserves sign when the bounds are reversed",()=>{const f=integrateGaussLegendre("x^2",0,2,3).value,r=integrateGaussLegendre("x^2",2,0,3).value;expect(r).toBeCloseTo(-f,13);});
it("supports trig functions, constants, and nested expressions",()=>{expect(integrateGaussLegendre("sin(pi/2)",0,2,1).value).toBeCloseTo(2,13);expect(compileIntegrand("sqrt(x^2)+abs(-2)")(3)).toBeCloseTo(5,13);});
it("rejects unknown symbols and non-finite evaluations",()=>{expect(()=>compileIntegrand("y+1")).toThrow(/Unknown symbol/);expect(()=>integrateGaussLegendre("1/x",-1,1,1)).toThrow(/not finite/);});
});
