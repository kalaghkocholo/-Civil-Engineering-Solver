import { runQ4CantileverStudy, type Q4CantileverStudyRow } from "./q4-cantilever";
import { runQ4CookMembraneStudy, type CookMembraneResult } from "./q4-cook-membrane";
import { runQ4LameCylinderStudy, type Q4LameCylinderRow } from "./q4-lame-cylinder";

export type Q4LockingStudyReport = {
  schemaVersion: 1;
  cookMembrane: {
    standard: CookMembraneResult[];
    pianSumihara: CookMembraneResult[];
  };
  cantilevers: Array<{
    slendernessRatio: number;
    reference: "Timoshenko beam approximation";
    standard: Q4CantileverStudyRow[];
    pianSumihara: Q4CantileverStudyRow[];
  }>;
  nearIncompressibleCylinder: {
    standard: Q4LameCylinderRow[];
    pianSumihara: Q4LameCylinderRow[];
  };
  limitations: string[];
};

export function runQ4LockingStudy(): Q4LockingStudyReport {
  const divisions = [2, 4, 8, 16, 24, 30];
  const cookMembrane = {
    standard: runQ4CookMembraneStudy(divisions, { elementFormulation: "standard" }),
    pianSumihara: runQ4CookMembraneStudy(divisions, { elementFormulation: "pian-sumihara" })
  };
  const nearIncompressibleCylinder = {
    standard: runQ4LameCylinderStudy({ elementFormulation: "standard" }),
    pianSumihara: runQ4LameCylinderStudy({ elementFormulation: "pian-sumihara" })
  };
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
    return {
      slendernessRatio,
      reference: standard.assumptions.reference,
      standard: standard.rows,
      pianSumihara: pianSumihara.rows
    };
  });
  return {
    schemaVersion: 1,
    cookMembrane,
    cantilevers,
    nearIncompressibleCylinder,
    limitations: [
      "Cook membrane is a standard plane-stress Q4 shear-locking diagnostic; its reference is an accepted benchmark value, not experimental validation.",
      "Cantilever comparison uses a 1D Timoshenko beam approximation; end effects and 2D continuum differences remain.",
      "Pian-Sumihara is a hybrid assumed-stress formulation and is not an EAS element; no EAS/incompatible-mode formulation is included yet.",
      "The Lamé cylinder is a near-incompressible plane-strain benchmark with polygonal quarter-annulus geometry; mesh-convergence and geometry-error interpretation remain necessary.",
      "No hourglass stabilization is implemented or evaluated by this study."
    ]
  };
}
