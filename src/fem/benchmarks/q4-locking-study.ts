import { runQ4CantileverStudy, type Q4CantileverStudyRow } from "./q4-cantilever";
import { runQ4CookMembraneStudy, type CookMembraneResult } from "./q4-cook-membrane";

export type Q4LockingStudyReport = {
  schemaVersion: 1;
  cookMembrane: CookMembraneResult[];
  cantilevers: Array<{
    slendernessRatio: number;
    reference: "Timoshenko beam approximation";
    rows: Q4CantileverStudyRow[];
  }>;
  limitations: string[];
};

export function runQ4LockingStudy(): Q4LockingStudyReport {
  const cookMembrane = runQ4CookMembraneStudy([2, 4, 8, 16, 24, 30]);
  const cantilevers = [4, 10, 20, 40].map(slendernessRatio => {
    const study = runQ4CantileverStudy([
      { divisionsX: slendernessRatio, divisionsY: 2 },
      { divisionsX: 2 * slendernessRatio, divisionsY: 4 },
      { divisionsX: 4 * slendernessRatio, divisionsY: 8 }
    ], {
      length: slendernessRatio,
      height: 1,
      thickness: 1,
      youngsModulus: 1,
      poissonRatio: 0.3,
      tipLoad: 1,
      shearCorrection: 5 / 6
    });
    return { slendernessRatio, reference: study.assumptions.reference, rows: study.rows };
  });
  return {
    schemaVersion: 1,
    cookMembrane,
    cantilevers,
    limitations: [
      "Cook membrane is a standard plane-stress Q4 shear-locking diagnostic; its reference is an accepted benchmark value, not experimental validation.",
      "Cantilever comparison uses a 1D Timoshenko beam approximation; end effects and 2D continuum differences remain.",
      "This study characterizes the current fully integrated displacement Q4. It does not compare EAS, incompatible-mode, assumed-strain or reduced-integration formulations.",
      "No hourglass stabilization is implemented or evaluated by this study."
    ]
  };
}
