import {describe,expect,it} from "vitest";
import {convertInglisQ4MeshToCST,runQ4InglisCSTCrosscheck} from "./q4-inglis-cst-crosscheck";
import {generateQ4PlateWithEllipticalHole} from "./q4-inglis-ellipse";

describe("Inglis Q4/CST formulation cross-check",()=>{
  it("splits the annular Q4 topology into two triangles per cell",()=>{
    const {model}=generateQ4PlateWithEllipticalHole({circumferentialDivisions:8,radialDivisions:2});
    const cst=convertInglisQ4MeshToCST(model);
    expect(cst.nodes).toBe(model.nodes);
    expect(cst.elements).toHaveLength(2*model.elements.length);
    expect(cst.elements.every(element=>new Set(element.nodes).size===3)).toBe(true);
  });
  it("solves both formulations on identical geometry and reports sampling differences",()=>{
    const result=runQ4InglisCSTCrosscheck({halfWidth:5,circumferentialDivisions:8,radialDivisions:2,sampleOffsets:[0.1,0.2]});
    expect(result.cstElements).toBe(2*result.q4Elements);
    expect(result.q4Solver.relativeResidual).toBeLessThanOrEqual(1e-9);
    expect(result.cstSolver.relativeResidual).toBeLessThanOrEqual(1e-9);
    expect(result.q4Solver.forceBalanceRelative).toBeLessThan(1e-7);
    expect(result.cstSolver.forceBalanceRelative).toBeLessThan(1e-7);
    expect(result.samples).toHaveLength(2);
    expect(result.samples.every(sample=>Number.isFinite(sample.q4.sigmaY)&&Number.isFinite(sample.cst.sigmaY)
      &&sample.q4.samplingDistance>=0&&sample.cst.samplingDistance>=0&&sample.absoluteFormulationDifference>=0)).toBe(true);
    expect(result.limitations.join(" ")).toMatch(/sampling locations therefore differ/i);
  });
});
