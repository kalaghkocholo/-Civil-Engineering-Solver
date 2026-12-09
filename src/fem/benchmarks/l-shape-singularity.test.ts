import {describe,expect,it} from "vitest";
import {generateLShapeQ4Model,runLShapeSingularityStudy,L_SHAPE_WILLIAMS_LAMBDA_270,L_SHAPE_WILLIAMS_STRESS_SLOPE_270} from "./l-shape-singularity";

describe("L-shaped re-entrant corner singularity benchmark",()=>{
  it("generates a conforming three-quadrant Q4 mesh with free notch faces",()=>{
    const model=generateLShapeQ4Model({},8);
    expect(model.elements).toHaveLength(48);
    expect(model.nodes.length).toBeGreaterThan(0);
    expect(model.elements.every(element=>element.nodes.length===4)).toBe(true);
    expect(model.supports.every(support=>support.ux!==null&&support.uy!==null)).toBe(true);
  });
  it("reports finite-radius mesh convergence and Williams radial stress-slope diagnostics",()=>{
    const study=runLShapeSingularityStudy({halfWidth:1,E:70e9,nu:0.3,thickness:0.005,imposedStrain:1e-4},
      [8,12,16],[0.65,0.5,0.35]);
    expect(study.levels).toHaveLength(3);
    expect(study.levels.every(level=>level.relativeResidual<=1e-9&&Number.isFinite(level.forceBalanceRelative))).toBe(true);
    expect(study.levels.every(level=>level.pathSamples.every(sample=>Number.isFinite(sample.maximumPrincipalStress)&&sample.samplingDistance>=0))).toBe(true);
    expect(study.meshConvergence).toHaveLength(3);
    expect(study.radialStressFit===null||Number.isFinite(study.radialStressFit.differenceFromWilliams)).toBe(true);
    expect(L_SHAPE_WILLIAMS_LAMBDA_270).toBeCloseTo(0.5444837368,9);
    expect(L_SHAPE_WILLIAMS_STRESS_SLOPE_270).toBeCloseTo(-0.4555162632,9);
    expect(study.interpretation.join(" ")).toMatch(/corner peak is never used as a convergence quantity/);
  });
  it.each(["standard","pian-sumihara","eas5"] as const)(
    "runs the 270-degree corner singularity study with the %s formulation",
    elementFormulation=>{
      const study=runLShapeSingularityStudy(
        {halfWidth:1,E:70e9,nu:0.3,thickness:0.005,imposedStrain:1e-4},
        [8,12,16],[0.65,0.5,0.35],elementFormulation
      );
      expect(study.elementFormulation).toBe(elementFormulation);
      expect(study.levels.every(level=>level.elementFormulation===elementFormulation)).toBe(true);
      expect(study.levels.every(level=>level.relativeResidual<=1e-9&&Number.isFinite(level.forceBalanceRelative))).toBe(true);
      expect(study.levels.every(level=>level.pathSamples.every(sample=>
        Number.isFinite(sample.maximumPrincipalStress)&&sample.maximumPrincipalStress>0
      ))).toBe(true);
      expect(study.meshConvergence.every(item=>
        item.relativeDifferenceFromFinest.every(Number.isFinite)
      )).toBe(true);
    }
  );

  it("rejects insufficient or non-increasing levels and invalid radii",()=>{
    expect(()=>runLShapeSingularityStudy({},[8,12],[0.6,0.4,0.3])).toThrow(/at least three/);
    expect(()=>runLShapeSingularityStudy({},[8,8,16],[0.6,0.4,0.3])).toThrow(/strictly increase/);
    expect(()=>runLShapeSingularityStudy({},[8,12,16],[0.3,0.4,0.2])).toThrow(/strictly decreasing/);
  });
});
