# NAFEMS P07 IC3 — Q4 tapered membrane edge-shear study

## Reference case and model

P07 Volume 1 IC3 is the tapered plane-stress membrane under edge shear. This case is distinct from IC1 end load, IC2 inertia and IC4 gravity.

The Civil model uses the P07 trapezoid with vertices (0,0), (0,4), (4,3), (4,1) m; E=210 GPa, nu=0.3 and thickness 0.1 m. The left edge is fixed in both in-plane translations. A uniform global negative-Y shear traction of 100 MPa is applied tangentially to the right vertical edge. The reference quantity is the magnitude of `tau_xy` at B=(0,2) m, with published target 26.9 MPa.

The traction resultant is 20 MN. The solver's global force and moment diagnostics are reported for every mesh.

## Stress recovery convention

The target B is on the fully constrained left boundary. The generic Q4 nodal stress recovery partitions same-material nodal contributions when normalized tensor jumps exceed its threshold. That can split the two element contributions at B for enhanced Q4 formulations.

For this benchmark only, the reported point value is therefore the arithmetic mean of the two raw extrapolated element contributions at B. The point lies on a symmetric boundary patch whose two adjacent elements have equal area. The output also records:
- number of stress-jump regions represented at B;
- number of element contributions;
- range (maximum minus minimum) of extrapolated `tau_xy` contributions.

This explicit benchmark convention is not a change to the generic stress recovery algorithm and is not a certified stress estimator. The tiny contribution spreads in the results show the two sides agree with each other; they do not prove that the common recovered value matches the reference.

## CI results

Run [47297412991](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47297412991) passed TypeScript validation, all unit/integration tests and production bundling (684 passed, 7 skipped).

### Standard Q4

| Mesh | Recovered \|tau_xy\| at B (MPa) | Error vs 26.9 MPa |
|---:|---:|---:|
| 2x2 | 102.498 | 281.04% |
| 4x4 | 70.548 | 162.26% |
| 8x8 | 50.217 | 86.68% |
| 16x16 | 38.963 | 44.85% |
| 32x32 | 33.024 | 22.76% |
| 64x64 | 29.962 | 11.38% |

### Enhanced Q4 comparison

| Formulation | Mesh | Recovered \|tau_xy\| at B (MPa) | Error vs 26.9 MPa | Relative force imbalance | Reduced-system residual |
|---|---:|---:|---:|---:|---:|---:|
| EAS5 | 16x16 | 31.511 | 17.14% | 1.88e-14 | 2.54e-13 |
| EAS5 | 32x32 | 29.447 | 9.47% | 2.23e-12 | 5.57e-11 |
| EAS5 | 64x64 | 28.213 | 4.88% | 1.09e-11 | 5.90e-11 |
| Pian–Sumihara | 16x16 | 31.794 | 18.19% | 4.86e-14 | 2.48e-13 |
| Pian–Sumihara | 32x32 | 29.518 | 9.73% | 8.74e-12 | 8.99e-11 |
| Pian–Sumihara | 64x64 | 28.231 | 4.95% | 4.17e-12 | 7.26e-11 |

The enhanced formulations improve the point-stress comparison relative to standard Q4. At 64x64, EAS5 and Pian–Sumihara are within 5% of the reference (4.88% and 4.95% respectively), while standard Q4 remains 11.38% away. At 64x64, all three use PCG with IC(0): standard Q4 converged in 106 iterations, EAS5 in 113 and Pian–Sumihara in 110. This is a useful convergence improvement, but a single 64x64 point within 5% is not sufficient for qualification; an independent Q8 comparison and recovery-sensitivity study remain necessary.

## Independent Q8 isoparametric cross-check

The separate Q8 implementation in `src/fem/benchmarks/q8-nafems-p07-ic3.ts` uses the same physical geometry, material, supports, edge shear and target point. It constructs a compatible Q8 mesh from the structured serendipity grid, solves with the independent Q8 global assembly path, and evaluates the stress tensor at physical point B in both adjacent elements by inverse isoparametric mapping. The two values are averaged; their spread is reported.

CI run [47298755077](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47298755077) passed TypeScript validation, all unit/integration tests and production bundling (687 passed, 7 skipped).

| Q8 mesh | Nodes | Elements | Free DOFs | Recovered \|tau_xy\| at B (MPa) | Error vs 26.9 MPa |
|---:|---:|---:|---:|---:|---:|
| 2x2 | 21 | 4 | 32 | 28.7213 | 6.771% |
| 4x4 | 65 | 16 | 112 | 27.9051 | 3.736% |
| 8x8 | 225 | 64 | 416 | 27.3472 | 1.662% |
| 16x16 | 833 | 256 | 1600 | 26.9899 | 0.334% |

At 16x16:
- force reference: 20,000,000 N;
- relative force imbalance: 8.81e-14;
- moment residual: -1.51e-6 N·m;
- reduced-system relative residual: 5.05e-13;
- two-sided point-stress spread: 0 MPa at reported precision;
- Q8 Jacobian status: valid.

This Q8 result independently corroborates the 26.9 MPa reference within 0.34% using a different interpolation family and point-evaluation path. The Q4 enhanced results at 64x64 (EAS5 4.88%, Pian–Sumihara 4.95%) are consistent with that Q8 trend. It is still a single benchmark reproduction; it does not establish general Q8 superiority or validate all mesh geometries and loading cases.

## Interpretation and next verification step

- The models solve with small reduced-system residuals and very small global force imbalance; the remaining difference is not explained by a failed linear solve or global force imbalance.
- Standard Q4, EAS5 and Pian–Sumihara all move toward the reference with refinement. At 64x64, EAS5 and Pian–Sumihara are within 5%; standard Q4 remains less accurate.
- The separate Q8 isoparametric study reaches 0.334% from the reference at 16x16, with valid Jacobians, small global imbalance and a two-sided physical-point evaluation.
- **For this specific P07 IC3 reproduction, the Q8 result verifies the published point-stress target within 1%, corroborated by the Q4 enhanced-formulation trend.** This does not constitute broad qualification of Q8, Q4, other geometries, or arbitrary load cases.

## Additional implementation checks — 4 December 2026

CI run [47321428622](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47321428622) passed on `main` (702 tests passed, 7 skipped; TypeScript validation and production bundle passed).

### Direct physical-point evaluation

To determine whether the IC3 discrepancy came mainly from generic nodal stress extrapolation, the benchmark now evaluates the stress at B directly from each adjacent element using the corresponding formulation's own physical-point evaluator:

- Standard Q4: isoparametric displacement-gradient stress.
- EAS5: enhanced-strain stress evaluator using the element's EAS matrices.
- Pian–Sumihara: assumed-stress evaluator using its element matrices.

Both one-sided element values are reported. At the 64x64 mesh:

| Formulation | Direct shear magnitude tau_xy at B (MPa) | Direct-point error |
|---|---:|---:|
| Standard Q4 | 29.9577 | 11.37% |
| EAS5 | 28.2132 | 4.88% |
| Pian–Sumihara | 28.2311 | 4.95% |

For the refined meshes, direct physical-point values agree closely with the benchmark's extrapolated/averaged values. The two one-sided values at B also agree to numerical precision. This makes generic nodal extrapolation, stress-region partitioning, or an inter-element jump an unlikely primary explanation for the remaining refined-mesh discrepancy. It does not prove that the discretization itself is free of stress error.

### Patch and edge-load mapping checks

Two further Q4 tests now exercise the actual tapered geometry rather than a rectangular surrogate:

1. A four-element affine patch on the trapezoidal mapping reproduces the prescribed constant displacement field at the free centre node and constant strain/stress at every Gauss point.
2. A constant 100 MPa negative-Y traction on both right-edge segments of the 2x2 tapered patch reproduces the exact equivalent nodal reactions: 5 MN, 10 MN and 5 MN at the three right-edge nodes. The applied moment about the origin is -80 MN·m; global force and moment residuals remain within the test tolerances.

These checks support the correctness of the Q4 affine kinematics on this trapezoid and the edge-traction integration/resultant mapping. They do not test the IC3 stress convergence rate or establish that the standard Q4 interpolation is adequate for the benchmark's bending/shear field.

### What the evidence says — and does not say

The combined evidence narrows the issue:

- The tapered affine patch passes, so the standard Q4 element reproduces constant strain on this geometry.
- The exact edge-load reaction/moment test passes, so the applied shear resultant and its moment are mapped correctly.
- Force balance and reduced-system residuals remain small in the IC3 mesh study.
- Direct physical-point stress and extrapolated stress agree closely on refined meshes.
- Nevertheless, standard Q4 remains 11.37% from the target at 64x64, while EAS5 and Pian–Sumihara are about 4.9% away and Q8 is about 0.33% away at 16x16.

This pattern is consistent with a formulation/discretization limitation for this tapered membrane shear/bending field (including a possible locking contribution), rather than a simple force-assembly, linear-solver, or generic stress-recovery defect. The current tests do **not** isolate the exact mathematical mechanism, so the root cause must not be labelled conclusively as shear locking yet.

The current Q4 sparse-system limit is 10,000 total DOFs; the 64x64 study has 8,320 free DOFs and is within the limit. A 128x128 Q4 mesh has 33,282 total DOFs and is rejected by the current preflight limit; it is not a valid completed study level and is intentionally not included in the supported IC3 mesh sequence. Do not raise the limit merely to force a larger run: first add a memory/fill-in budget and a solver path whose limits are independently verified.

**Engineering disposition:** do not use standard Q4 as a qualified point-stress method for this P07 IC3 case on the basis of the current results. EAS5/Pian–Sumihara and Q8 show better agreement here, but their broader qualification still requires additional independent benchmarks and mesh/recovery studies.
