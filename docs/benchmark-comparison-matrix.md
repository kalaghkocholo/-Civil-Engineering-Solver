# Cross-family benchmark comparison matrix

**Reviewed:** 2026-11-29  
**Implementation:** `src/fem/benchmarks/benchmark-comparison-matrix.ts`

The registry records each benchmark's quantity of interest (QoI), independent reference, formulation evidence, adaptive-comparison status, fair-comparison requirements and limitations. It is not a universal scorecard: these problems answer different verification questions.

| Family | Current evidence | QoI / reference | Adaptive comparison |
|---|---|---|---|
| Cook membrane | Standard Q4, Pian–Sumihara Q4, EAS5 Q4 and isoparametric Q8; four near-matched-DOF pairs; 25 common physical-point samples; whole-domain overlay-integrated tensor L2 and plane-stress energy norms; 18×14 to 24×20 Q8 reference sensitivity; 3×3/4×4/5×5 quadrature sensitivity | Loaded-edge midpoint vertical displacement / canonical 23.9642 target; sampled and integrated stress compared with finite Q8 numerical references | Not yet applicable; formulation, displacement and stress comparison only |
| Circular hole (Kirsch) | Q4, multi-cycle paired study | Fixed physical ring hoop stress / infinite-plate Kirsch field | Implemented; nearest-DOF pairing reports its gap |
| Elliptical hole (Inglis/Oore) | Q4, CST cross-check, mesh/domain sensitivity, paired multi-level adaptive study | Major-axis sigma_yy at exact fixed physical targets / Oore & Oore (2024), Eq. 37 | Multi-cycle capability and a 3%-tolerance achieved-DOF matcher implemented; production evidence pending |
| L-shaped re-entrant corner | Q4, finite-radius mesh study | Principal stress at nonzero radii / Williams asymptotic exponent | Not yet implemented |
| Two-material interface patch | Q4 and CST patch verification | Displacement compatibility and traction continuity / exact affine field | Not applicable to this patch test |

## Rules for defensible comparison

1. Do not combine hoop-stress RMS error, an asymptotic stress exponent and patch-test traction/displacement errors into one weighted score.
2. Keep geometry, material, thickness, loads, supports and physical QoI coordinates identical across compared strategies.
3. Report achieved DOFs and mismatch. Nearest-DOF pairing is not exact budget matching; runtime and memory are separate outcomes.
4. Identify reference type explicitly: analytical infinite-domain field, asymptotic eigen-exponent, or exact manufactured solution.
5. For the L-shape, never use the singular corner peak as a finite convergence target; use fixed nonzero radii.
6. At a material interface, tangential sigma_xx may jump. The current recovery/jump estimator excludes interfaces, so this patch test is not evidence of interface-aware adaptivity.
7. Q4/CST agreement is a formulation cross-check, not independent-software validation. None of these numerical studies is experimental validation or safety certification.

## Implementation decision

Global Dörfler remains the default and critical-zone weighting remains opt-in. Inglis has a paired multi-level adaptive matrix and multi-cycle capability, but the production evidence reviewed to date is one-cycle and not budget-matched. Its next gates are to dispatch the two-cycle six-case production workflow and the separate achieved-DOF sweep, then review both complete JSON artifacts. The L-shape follows only after singularity-aware finite-radius indicators and sampling are established. Keep the interface patch as a verification gate until an interface-aware estimator and nonuniform independent reference exist.

## Inglis adaptive comparison implementation

The paired experiment is implemented in `src/fem/benchmarks/q4-inglis-adaptive.ts`. Both runs start from the same elliptical-hole Q4 mesh and can execute multiple requested adaptive cycles (subject to solver/DOF and stagnation stops). One uses global Dörfler marking; the other uses optional tip-centered circular priority zones at both ellipse tips. The committed production workflow permits one or two cycles; the archived production artifacts reviewed so far used `maxCycles=1`, so they are not multi-cycle production evidence.

The QoI is `sigma_yy` at the same fixed physical major-axis targets `x=a+offset, y=0`, compared against the Oore & Oore (2024) infinite-plate analytical field. Adaptive-study stress is evaluated at the exact physical target through inverse isoparametric mapping and displacement-based Q4 recovery; each sample reports its containing element, natural coordinates and mapping residual.

This is not an equal-DOF comparison: red refinement and 2:1 closure are discrete, and the two strategies may produce different final DOFs. The current six-case production matrix pairs each strategy by starting mesh and domain, with observed DOF gaps of roughly 2–10% in the reviewed one-cycle artifact; it does not enforce a common DOF budget. Read DOF, residual, force balance and QoI error together. The estimator remains heuristic; the finite square domain and faceted ellipse remain limitations. Exact-point recovery removes nearest-Gauss sampling-location bias, not discretization or geometry error. A separate two-cycle run and the new budget-sweep workflow remain open production-evidence gates; the matcher reports only actually solved meshes within a 3% achieved-DOF tolerance.
