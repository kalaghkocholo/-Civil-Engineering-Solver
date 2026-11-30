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
  it("varies ellipse polygon geometry without changing mesh topology",()=>{
    const coarse=generateQ4PlateWithEllipticalHole({semiMajorAxis:2,semiMinorAxis:1,halfWidth:6,circumferentialDivisions:32,radialDivisions:4,geometrySegments:8});
    const fine=generateQ4PlateWithEllipticalHole({semiMajorAxis:2,semiMinorAxis:1,halfWidth:6,circumferentialDivisions:32,radialDivisions:4,geometrySegments:32});
    expect(coarse.model.nodes).toHaveLength(fine.model.nodes.length);
    expect(coarse.model.elements).toHaveLength(fine.model.elements.length);
    expect(coarse.definition.geometrySegments).toBe(8);
    expect(fine.definition.geometrySegments).toBe(32);
    const coarseBoundary=coarse.model.nodes.find(n=>n.id==="E0_2")!;
    const fineBoundary=fine.model.nodes.find(n=>n.id==="E0_2")!;
    expect(Math.hypot(coarseBoundary.x-fineBoundary.x,coarseBoundary.y-fineBoundary.y)).toBeGreaterThan(0);
    expect(coarse.model.elements.map(e=>e.nodes)).toEqual(fine.model.elements.map(e=>e.nodes));
  });
  it("keeps physical near-hole radial layers fixed when the outer domain changes",()=>{
    const offsets=[0.04,0.1,0.2,0.5,1.0];
    const small=generateQ4PlateWithEllipticalHole({semiMajorAxis:2,semiMinorAxis:1,halfWidth:4,circumferentialDivisions:16,radialDivisions:6,geometrySegments:8,nearHoleLayerOffsets:offsets});
    const large=generateQ4PlateWithEllipticalHole({semiMajorAxis:2,semiMinorAxis:1,halfWidth:8,circumferentialDivisions:16,radialDivisions:6,geometrySegments:8,nearHoleLayerOffsets:offsets});
    for(let ring=1;ring<=offsets.length;ring++){
      for(let t=0;t<16;t++){
        const smallNode=small.model.nodes.find(node=>node.id===`E${ring}_${t}`)!;
        const largeNode=large.model.nodes.find(node=>node.id===`E${ring}_${t}`)!;
        expect(smallNode.x).toBeCloseTo(largeNode.x,12);
        expect(smallNode.y).toBeCloseTo(largeNode.y,12);
      }
      const apexNode=small.model.nodes.find(node=>node.id===`E${ring}_0`)!;
      expect(apexNode.x).toBeCloseTo(2+offsets[ring-1],12);
      expect(apexNode.y).toBeCloseTo(0,12);
    }
    expect(small.model.nodes).toHaveLength(large.model.nodes.length);
    expect(small.model.elements.map(element=>element.nodes)).toEqual(large.model.elements.map(element=>element.nodes));
    expect(small.model.nodes.find(node=>node.id==="E6_0")!.x).toBeCloseTo(4,12);
    expect(large.model.nodes.find(node=>node.id==="E6_0")!.x).toBeCloseTo(8,12);
  });
  it("rejects incompatible geometry segmentation",()=>{
    expect(()=>generateQ4PlateWithEllipticalHole({circumferentialDivisions:32,geometrySegments:12})).toThrow(/multiple of 8/);
    expect(()=>generateQ4PlateWithEllipticalHole({circumferentialDivisions:16,geometrySegments:32})).toThrow(/multiple of 8/);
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
