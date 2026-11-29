import { runQ4CantileverStudy, type Q4CantileverStudyRow } from "./q4-cantilever";
import { runQ4CookMembraneStudy, type CookMembraneResult } from "./q4-cook-membrane";
import { runQ4LameCylinderStudy, type Q4LameCylinderRow } from "./q4-lame-cylinder";

export type Q4LockingStudyReport = {
  schemaVersion: 2;
  cookMembrane: {
    standard: CookMembraneResult[];
    pianSumihara: CookMembraneResult[];
    eas5: CookMembraneResult[];
  };
  cantilevers: Array<{
    slendernessRatio: number;
    reference: "Timoshenko beam approximation";
    standard: Q4CantileverStudyRow[];
    pianSumihara: Q4CantileverStudyRow[];
    eas5: Q4CantileverStudyRow[];
  }>;
  nearIncompressibleCylinder: {
    standard: Q4LameCylinderRow[];
    pianSumihara: Q4LameCylinderRow[];
    eas5: Q4LameCylinderRow[];
  };
  nearIncompressibleCylinderPoissonSweep: Array<{
    poissonRatio: number;
    standard: Q4LameCylinderRow[];
    pianSumihara: Q4LameCylinderRow[];
    eas5: Q4LameCylinderRow[];
  }>;
  limitations: string[];
};

export function runQ4LockingStudy(): Q4LockingStudyReport {
  const divisions = [2, 4, 8, 16, 24, 30];
  const cookMembrane = {
    standard: runQ4CookMembraneStudy(divisions, { elementFormulation: "standard" }),
    pianSumihara: runQ4CookMembraneStudy(divisions, { elementFormulation: "pian-sumihara" }),
    eas5: runQ4CookMembraneStudy(divisions, { elementFormulation: "eas5" })
  };
  const nearIncompressibleCylinder = {
    standard: runQ4LameCylinderStudy({ elementFormulation: "standard" }),
    pianSumihara: runQ4LameCylinderStudy({ elementFormulation: "pian-sumihara" }),
    eas5: runQ4LameCylinderStudy({ elementFormulation: "eas5" })
  };
  const nearIncompressibleCylinderPoissonSweep = [0.45, 0.49, 0.499].map(poissonRatio => ({
    poissonRatio,
    standard: runQ4LameCylinderStudy({
      poissonRatio, radialDivisions: [4, 8], angularDivisions: [8, 16], elementFormulation: "standard"
    }),
    pianSumihara: runQ4LameCylinderStudy({
      poissonRatio, radialDivisions: [4, 8], angularDivisions: [8, 16], elementFormulation: "pian-sumihara"
    }),
    eas5: runQ4LameCylinderStudy({
      poissonRatio, radialDivisions: [4, 8], angularDivisions: [8, 16], elementFormulation: "eas5"
    })
  }));
  const cantilevers = [4, 10, 20, 40].map(slendernessRatio => {
    const resolutions = [
      { divisionsX: slendernessRatio, divisionsY: 2 },
      { divisionsX: 2 * slendernessRatio, divisionsY: 4 },
      { divisionsX: 4 * slendernessRatio, divisionsY: 8 }
    ];
    const options = {
      length: slendernessRatio, height: 1, thickness: 1,
      youngsModulus: 1, poissonRatio: 0.3, tipLoad: 1, shearCorrection: 5 / 6
    };
    const standard = runQ4CantileverStudy(resolutions, { ...options, elementFormulation: "standard" });
    const pianSumihara = runQ4CantileverStudy(resolutions, { ...options, elementFormulation: "pian-sumihara" });
    const eas5 = runQ4CantileverStudy(resolutions, { ...options, elementFormulation: "eas5" });
    return {
      slendernessRatio,
      reference: standard.assumptions.reference,
      standard: standard.rows,
      pianSumihara: pianSumihara.rows,
      eas5: eas5.rows
    };
  });
  return {
    schemaVersion: 2,
    cookMembrane,
    cantilevers,
    nearIncompressibleCylinder,
    nearIncompressibleCylinderPoissonSweep,
    limitations: [
      "Cook membrane is a standard plane-stress Q4 shear-locking diagnostic; its reference is an accepted benchmark value, not experimental validation.",
      "Cantilever comparison uses a 1D Timoshenko beam approximation; end effects and 2D continuum differences remain.",
      "Pian-Sumihara is a hybrid assumed-stress formulation; Q4E5 is the separate Simo-Rifai five-parameter enhanced-assumed-strain formulation.",
      "Q4E5 Gauss-point stresses are constitutive samples evaluated from the enhanced strain field; nodal extrapolation and stress smoothing are separate post-processing operations and are not performed here.",
      "The Lamé cylinder is a near-incompressible plane-strain benchmark with polygonal quarter-annulus geometry; mesh-convergence and geometry-error interpretation remain necessary.",
      "The Poisson-ratio sweep compares only implemented Standard Q4, Pian-Sumihara and EAS5 formulations; EAS3 is not implemented and is not represented as an available option.",
      "No hourglass stabilization is implemented or evaluated by this study."
    ]
  };
}
