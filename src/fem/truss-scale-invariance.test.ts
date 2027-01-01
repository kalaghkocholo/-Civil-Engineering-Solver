import { describe, expect, it } from "vitest";
import type { Model } from "../domain/model";
import { solveTruss2D } from "../solver";

/**
 * Scale behaviour of the small-displacement screening ratio r = |u_b - u_a| / L.
 *
 * r is a strain-like quantity (u ~ F L / (E A), so r ~ F / (E A)):
 *  - pure length scaling with E, A and the nodal forces fixed leaves r unchanged;
 *  - at fixed geometry, r is linear in the load;
 *  - uniform length scaling multiplies every stiffness entry by the same factor, so the raw and the
 *    Jacobi-scaled condition numbers are unchanged as well.
 * (Scaling lengths AND forces by the same factor multiplies r by that factor; that is NOT an invariance.)
 */
const triangle = (scale: number, load = 1000): Model => ({
  nodes: [{ id: "A", x: 0, y: 0 }, { id: "B", x: 4 * scale, y: 0 }, { id: "C", x: 2 * scale, y: 3 * scale }],
  members: [
    { id: "AB", a: "A", b: "B", E: 200e9, A: 1e-3 },
    { id: "AC", a: "A", b: "C", E: 200e9, A: 1e-3 },
    { id: "BC", a: "B", b: "C", E: 200e9, A: 1e-3 }
  ],
  loads: [{ node: "C", fx: 0, fy: -load }],
  supports: [{ node: "A", ux: true, uy: true }, { node: "B", ux: false, uy: true }]
});

const relativeDifference = (value: number, reference: number) => Math.abs(value / reference - 1);

describe("displacement ratio and condition estimates under scaling", () => {
  const reference = solveTruss2D(triangle(1)).numericalDiagnostics!;

  for (const scale of [1e-2, 1e2, 1e4]) {
    it(`keeps the member displacement ratio and both condition estimates when all lengths are scaled by ${scale}`, () => {
      const solved = solveTruss2D(triangle(scale));
      const diagnostics = solved.numericalDiagnostics!;
      expect(relativeDifference(diagnostics.maxMemberDisplacementRatio, reference.maxMemberDisplacementRatio)).toBeLessThan(1e-9);
      expect(relativeDifference(diagnostics.conditionEstimate1Scaled, reference.conditionEstimate1Scaled)).toBeLessThan(1e-6);
      expect(relativeDifference(diagnostics.conditionEstimate1Raw, reference.conditionEstimate1Raw)).toBeLessThan(1e-6);
      // Member forces depend on the force flow only, not on the length scale.
      const base = solveTruss2D(triangle(1));
      for (const id of ["AB", "AC", "BC"]) {
        expect(Math.abs(solved.axialForce[id] - base.axialForce[id])).toBeLessThanOrEqual(1e-9 * 1000 + 1e-9);
      }
    });
  }

  it("is linear in the load at fixed geometry", () => {
    const low = solveTruss2D(triangle(1, 1000)).numericalDiagnostics!.maxMemberDisplacementRatio;
    const high = solveTruss2D(triangle(1, 10_000)).numericalDiagnostics!.maxMemberDisplacementRatio;
    expect(relativeDifference(high / low, 10)).toBeLessThan(1e-9);
  });
});
