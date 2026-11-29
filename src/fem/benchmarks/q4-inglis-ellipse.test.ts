import {describe,expect,it} from "vitest";
import {generateQ4PlateWithEllipticalHole,inglIsSigmaYAlongMajorAxis,runQ4InglisEllipseBenchmark} from "./q4-inglis-ellipse";

describe("Q4 Inglis elliptical-hole benchmark",()=>{
  it("evaluates the Inglis peak and major-axis field",()=>{
    const a=4,b=2,S=50e6;
    expect(inglIsSigmaYAlongMajorAxis(a,a,b,S)).toBeCloseTo(5*S,8);
    expect(inglIsSigmaYAlongMajorAxis(1000*a,a,b,S)/S).toBeCloseTo(1,3);
    expect(()=>inglIsSigmaYAlongMajorAxis(a-1e-6,a,b,S)).toThrow(/x >= a/);
    expect(()=>inglIsSigmaYAlongMajorAxis(a,a,a,S)).toThrow(/a > b/);
  });
  it("generates a structured annular Q4 mesh around an ellipse",()=>{
    const {model,definition}=generateQ4PlateWithEllipticalHole({semiMajorAxis:2,semiMinorAxis:1,halfWidth:6,circumferentialDivisions:16,radialDivisions:4});
    expect(model.nodes).toHaveLength(80);expect(model.elements).toHaveLength(64);expect(model.supports).toHaveLength(16);
    expect(definition.rootRadius).toBeCloseTo(0.5,14);expect(definition.theoreticalStressConcentration).toBeCloseTo(5,14);
    expect(model.nodes.find(n=>n.id==="E0_0")!.x).toBeCloseTo(2,12);
    expect(model.nodes.find(n=>n.id==="E0_4")!.y).toBeCloseTo(1,12);
  });
  it("solves and records fixed physical stress targets, Gauss offsets and equilibrium",()=>{
    const study=runQ4InglisEllipseBenchmark({semiMajorAxis:1,semiMinorAxis:0.5,halfWidth:5,circumferentialDivisions:16,radialDivisions:5,sampleOffsets:[0.05,0.15,0.3]});
    expect(study.dofs).toBe(study.nodes*2);expect(study.iterations).toBeGreaterThan(0);
    expect(study.relativeResidual).toBeLessThanOrEqual(1e-9);expect(study.forceBalanceRelative).toBeLessThan(1e-7);
    expect(study.samples).toHaveLength(3);
    expect(study.samples.every(s=>Number.isFinite(s.finiteElementSigmaY)&&Number.isFinite(s.analyticalSigmaY)&&Number.isFinite(s.normalizedAbsoluteError)&&Number.isFinite(s.samplingDistance)&&s.gaussPoint>=1&&s.gaussPoint<=4)).toBe(true);
    expect(study.rmsNormalizedError).toBeGreaterThanOrEqual(0);
    expect(study.limitations.join(" ")).toMatch(/infinite-domain analytical reference/);
  });
  it("rejects invalid geometry, mesh and sample offsets",()=>{
    expect(()=>generateQ4PlateWithEllipticalHole({semiMinorAxis:1.1,semiMajorAxis:1})).toThrow(/a>b>0/);
    expect(()=>generateQ4PlateWithEllipticalHole({circumferentialDivisions:10})).toThrow(/multiple of 8/);
    expect(()=>generateQ4PlateWithEllipticalHole({sampleOffsets:[-0.1]})).toThrow(/sample offsets/);
  });
});
