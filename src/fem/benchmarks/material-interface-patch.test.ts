import {describe,expect,it} from "vitest";
import {generateMaterialInterfacePatch,runMaterialInterfacePatchTest} from "./material-interface-patch";

describe("two-material plane-stress interface patch",()=>{
  it("builds a conforming mesh with the material interface on element edges",()=>{
    const {model,definition}=generateMaterialInterfacePatch({nx:4,ny:4,ETop:200e9,EBottom:80e9});
    expect(model.nodes).toHaveLength(25);expect(model.elements).toHaveLength(16);
    expect(model.elements.filter(element=>element.material==="Top material")).toHaveLength(8);
    expect(model.elements.filter(element=>element.material==="Bottom material")).toHaveLength(8);
    expect(definition.ETop/definition.EBottom).toBeCloseTo(2.5,12);
  });
  it("verifies displacement compatibility, traction continuity and the allowed tangential stress jump in Q4 and CST",()=>{
    const study=runMaterialInterfacePatchTest({width:2,height:1,nx:4,ny:4,ETop:200e9,EBottom:80e9,imposedStrain:1e-4});
    for(const result of [study.q4,study.cst]){
      expect(result.relativeResidual).toBeLessThanOrEqual(1e-10);
      expect(result.forceBalanceRelative).toBeLessThan(1e-7);
      expect(result.maximumNormalizedStressError).toBeLessThan(1e-8);
      expect(result.interfaceTractionJumpNormalized).toBeLessThan(1e-9);
      expect(result.interfaceDisplacementError).toBeLessThan(1e-10);
      expect(result.observedSigmaXRatio).toBeCloseTo(result.expectedSigmaXRatio,8);
    }
    expect(study.cstElements).toBe(2*study.q4Elements);
    expect(study.exactSolution.sigmaY).toBe(0);
    expect(study.interpretation.join(" ")).toMatch(/continuity of tangential sigma_xx is neither expected nor required/);
  });
  it("rejects invalid mesh parity and material data",()=>{
    expect(()=>generateMaterialInterfacePatch({ny:3})).toThrow(/even ny/);
    expect(()=>generateMaterialInterfacePatch({ETop:0})).toThrow(/positive finite/);
  });
});
