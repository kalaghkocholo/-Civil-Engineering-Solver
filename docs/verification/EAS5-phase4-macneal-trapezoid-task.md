# EAS5 Phase IV — MacNeal trapezoidal-bending qualification task

## Branch and safety
- Work only on `eas5-phase4-macneal-trapezoid-qualification`, created from PR #12 head `3fd2f8b8f04d780abf4593e71e8ab304435009f3`.
- Do not modify `main`, PRs #5–#12, or their branches.
- Do not merge anything. Keep the resulting PR draft.
- Do not alter EAS5 stiffness, strain modes, quadrature, condensation, or solver formulas in this task.
- Preserve the standard-Q4 automatic baseline and EAS5 explicit opt-in policy from PR #12.

## Objective
Turn Claude's unverified MacNeal trapezoidal-beam failure claim into a reproducible repository benchmark. This task is primarily a benchmark-contract and regression-evidence task, not a request to tune EAS5 until it passes.

## Source contract — keep the two publications distinct
1. MacNeal & Harder (1985), *A proposed standard set of problems to test finite element accuracy*, Finite Elements in Analysis and Design 1, pp. 3–20, DOI: https://doi.org/10.1016/0168-874X(85)90003-4. Its Fig. 4 defines the straight cantilever beam with length 6, width 0.2, depth 0.1, E=1e7, nu=0.30, six-by-one mesh, unit free-end forces, and equal element volumes. Do not claim that this paper itself prints the value 0.1081 unless the exact table/page is verified.
2. Hamadi, Ayoub & Maalem (2016), *A new strain-based finite element for plane elasticity problems*, Engineering Computations 33(2), pp. 562–579, DOI: https://doi.org/10.1108/EC-09-2014-0181. Accepted manuscript: https://openaccess.city.ac.uk/id/eprint/15884/ . Section 4.2 and Fig. 3 adapt the MacNeal beam to plane elasticity: rectangular section 6 x 2 x 1, E=1e7, nu=0.3, thickness t=0.1; six elements in the regular, trapezoidal and parallelogram meshes; separate end-shear P=1 and end-bending M=10 cases. The paper discusses trapezoidal locking and gives normalized tip-deflection comparisons in Table 1 / Figs. 4–5. Verify the table entry and normalization from the actual manuscript before encoding a numeric target.
3. The Hamadi paper's Q4SBE5 is a different strain-based element with an internal fifth node and ten local DOFs before condensation. It is NOT the Simo–Rifai five-parameter EAS5 implementation in this repository. Do not use Q4SBE5 results as an EAS5 element-to-element comparison. An analytical beam deflection may be used as a physical QoI reference only when its assumptions, load case and normalization are explicitly matched.

## Required implementation
1. Inspect the existing EAS5, Pian–Sumihara and standard-Q4 solver APIs and the mesh-convergence utilities on this branch before coding.
2. Transcribe the regular, trapezoidal and parallelogram six-element meshes from Fig. 3 with explicit, reviewed node coordinates and connectivity. Do not approximate the geometry from memory. Record how equal element areas/volumes are maintained and how the 45-degree inclination is defined.
3. Implement the two load cases independently:
   - end shear P=1;
   - end bending M=10.
   Do not combine them unless the cited figure/table explicitly defines a combined case. Use consistent nodal loads or edge loads, and record the exact application point and resultant.
4. Verify the physical contract before solving: total applied force, total applied moment about a declared origin, fixed-end constraints, element areas, positive Jacobians at all required checks, and mesh topology. Fail closed if any contract check fails.
5. Run standard Q4, Pian–Sumihara and EAS5 on identical mesh coordinates, material, supports and load case. Report raw tip displacement, normalized displacement, signed error, energy, residual and force/moment balance. Never hide raw values behind a ratio.
6. Include a mesh-refinement family only if its geometry-generation rule preserves the same physical problem and is documented. Report every level; do not present one coarse mesh as a convergence study.
7. Add regression tests that reproduce the exact input fixture and assert the contract checks. For EAS5, encode an evidence-based acceptance threshold only after the reference and normalization have been independently verified. If EAS5 exhibits locking, the test should preserve and clearly label that failure envelope rather than weaken tolerances or modify the kernel.
8. Add a Persian verification report under `docs/verification/` containing source citations, figure/table/page identifiers, all node coordinates, connectivity, material, boundary conditions, separate load vectors, force/moment audit, raw solver results, normalization, tolerances, and known limitations.
9. Add a negative control that intentionally changes one geometry/load contract item and proves the benchmark validator rejects it.

## Acceptance / stop conditions
- No unverified hard-coded 0.1081 target. Confirm whether it is the applicable theoretical normalized tip deflection for the precise plane-elasticity fixture and load case before using it.
- Do not claim EAS5 is fixed or production-qualified merely because a test runs.
- If the exact trapezoid coordinates, equal-volume rule, or reference normalization cannot be recovered, stop and document the missing evidence; do not invent coordinates or thresholds.
- Do not add a mesh-quality threshold that pretends to detect formulation-specific locking unless it is validated against this benchmark family.
- Run targeted tests, full Vitest, typecheck and production build. Report exact commit SHA and CI run; never claim success before the checks complete.
