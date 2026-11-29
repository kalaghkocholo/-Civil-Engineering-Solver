import {describe,expect,it} from "vitest";
import {runQ4InglisConvergenceStudy} from "./q4-inglis-convergence-study";

describe("Q4 Inglis convergence and domain sensitivity study",()=>{
  it("runs three mesh levels at two finite domain sizes and reports measured local h",()=>{
    const study=runQ4InglisConvergenceStudy(
      {semiMajorAxis:1,semiMinorAxis:0.5,radialBias:2,sampleOffsets:[0.1,0.2]},
      [{circumferentialDivisions:8,radialDivisions:2},{circumferentialDivisions:16,radialDivisions:3},{circumferentialDivisions:24,radialDivisions:4}],
      [4,7]
    );
    expect(study.domains).toHaveLength(2);
    for(const domain of study.domains){
      expect(domain.levels).toHaveLength(3);
      expect(domain.levels.every((level,i)=>Number.isFinite(level.nearHoleCharacteristicSize)
        &&(i===0||level.nearHoleCharacteristicSize<domain.levels[i-1].nearHoleCharacteristicSize))).toBe(true);
      expect(domain.levels.every(level=>Number.isFinite(level.study.rmsNormalizedError))).toBe(true);
      if(domain.observedOrder)expect(Number.isFinite(domain.observedOrder.rSquared)).toBe(true);
    }
    expect(study.referenceDomainHalfWidth).toBe(7);
    expect(study.domainSensitivity).toHaveLength(3);
    expect(study.domainSensitivity.every(row=>row.comparisons.length===2 && row.comparisons.every(item=>Number.isFinite(item.absoluteDifferenceFromLargestDomain)))).toBe(true);
    expect(study.interpretation.join(" ")).toMatch(/not an exact infinite-domain solution/);
  });
  it("rejects insufficient, non-refining or invalid study designs",()=>{
    expect(()=>runQ4InglisConvergenceStudy({},[{circumferentialDivisions:8,radialDivisions:2}], [4,8])).toThrow(/at least three/);
    expect(()=>runQ4InglisConvergenceStudy({},[{circumferentialDivisions:8,radialDivisions:2},{circumferentialDivisions:8,radialDivisions:3},{circumferentialDivisions:24,radialDivisions:4}], [4,8])).toThrow(/strictly increase/);
    expect(()=>runQ4InglisConvergenceStudy({},[{circumferentialDivisions:8,radialDivisions:2},{circumferentialDivisions:16,radialDivisions:3},{circumferentialDivisions:24,radialDivisions:4}], [4])).toThrow(/at least two/);
  });
});
