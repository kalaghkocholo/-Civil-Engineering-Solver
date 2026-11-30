# Q4/Q8 Cook membrane comparison and common-point stress evidence — 2026-11-30

**Repository:** kalaghkocholo/-Civil-Engineering-Solver  
**Branch:** main  
**Evidence commit:** d1e1103077bd8585f294f80d91479906c3ae70a2  
**Dedicated evidence workflow:** [run 46354073678](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46354073678) — success  
**Artifact:** [q4-q8-cook-membrane-d1e1103077bd8585f294f80d91479906c3ae70a2](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46354073678/artifacts/15347815623)

## Purpose and model

Compare standard displacement Q4, Pian–Sumihara five-parameter hybrid-stress Q4, five-parameter Simo–Rifai EAS5 Q4, and isoparametric Q8 on the Cook membrane.

Both element families use the same bilinear trapezoid map:
- bottom-left (0, 0), bottom-right (48, 44), top-right (48, 60), top-left (0, 44);
- isotropic plane stress, E=1, nu=1/3, thickness=1;
- fully fixed left edge;
- uniform upward traction on the right edge, resultant 1;
- displacement quantity of interest: vertical displacement at the midpoint of the loaded edge;
- canonical displacement reference target: 23.9642.

The Q8 geometry uses the eight serendipity corner/midside nodes sampled from the same bilinear map. No element-centre nodes are introduced. Q4 and Q8 mesh pairs are selected by global nodal displacement DOF proximity, not equal element count. The largest pair stays below the sparse Cholesky solver's 2,000-free-DOF dimension ceiling.

## Matched-DOF displacement results

Relative absolute error in the loaded-edge midpoint displacement against 23.9642:

| Pair | Q4 mesh | Q4 nodal DOF | Q8 mesh | Q8 nodal DOF | DOF gap | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3×4 | 40 | 2×2 | 42 | 4.76% | 32.598% | 6.840% | 3.268% | 5.201% |
| 2 | 8×6 | 126 | 4×4 | 130 | 3.08% | 8.850% | 1.138% | 0.536% | 1.068% |
| 3 | 12×12 | 338 | 8×6 | 346 | 2.31% | 3.794% | 0.557% | 0.109% | 0.414% |
| 4 | 28×28 | 1,682 | 18×14 | 1,642 | 2.38% | 0.785% | 0.129% | 0.034% | 0.122% |

Signed midpoint displacements:

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 16.15238 | 22.32515 | 23.18103 | 22.71775 |
| 2 | 21.84347 | 23.69151 | 24.09274 | 23.70829 |
| 3 | 23.05491 | 23.83061 | 23.93803 | 23.86506 |
| 4 | 23.77620 | 23.93331 | 23.95608 | 23.93493 |

EAS5 Q4 has the smallest displacement-reference error in each pair. Q8 is substantially more accurate than standard Q4. These observations are specific to this Cook membrane setup and do not establish a universal element ranking.

## Common physical-point stress evaluation

Stress is not compared by matching unlike Gauss-point clouds. Instead, each formulation evaluates its own constitutive/hybrid/enhanced stress field at the same three fixed interior physical locations:

| Sample | Parent coordinates (xi, eta) | Physical coordinates (x, y) |
|---|---|---|
| A | (0.37, 0.31) | (17.76, 26.7084) |
| B | (0.61, 0.27) | (29.28, 34.1084) |
| C | (0.83, 0.68) | (39.84, 50.6368) |

These are interior samples, away from the clamped boundary and loaded corners. Q4 standard uses direct compatible displacement strain recovery; Pian–Sumihara uses its condensed assumed-stress field; EAS5 includes the recovered enhanced strain parameters; Q8 uses its isoparametric displacement field. No nodal stress smoothing or Gauss-point extrapolation is used for these samples.

The finest Q8 solution (18×14, 1,642 nodal DOFs) is used as a **numerical comparison reference only**. It is not an exact 2D elasticity solution, an analytical stress field, or a certified error bound.

### Relative stress-tensor difference to the finest Q8 reference

The metric is the combined three-sample tensor norm:
[
e_sigma =
sqrt{
rac{sum_p[(Deltasigma_{xx})^2+(Deltasigma_{yy})^2+2(Delta	au_{xy})^2]}
{sum_p[sigma_{xx,ref}^2+sigma_{yy,ref}^2+2	au_{xy,ref}^2]}
}.
]

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 66.937% | 14.632% | 19.961% | 7.215% |
| 2 | 30.300% | 8.459% | 11.505% | 2.839% |
| 3 | 21.275% | 6.316% | 8.079% | 1.825% |
| 4 | 11.117% | 2.129% | 1.489% | 0.000% |

### Relative von Mises difference to the finest Q8 reference

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 15.730% | 3.007% | 5.314% | 2.918% |
| 2 | 20.830% | 8.407% | 7.001% | 1.787% |
| 3 | 16.580% | 4.784% | 4.339% | 0.338% |
| 4 | 2.713% | 1.103% | 0.983% | 0.000% |

The three-point stress-tensor difference to the fine Q8 reference decreases with refinement for each formulation. The von Mises differences for Q4 PS/EAS5 are not strictly monotonic at every intermediate level; the raw stress components and the tensor-norm metric therefore remain important. At the finest matched pair, EAS5 Q4 is closer than Pian–Sumihara Q4 to this Q8 reference at the three selected points, while standard Q4 remains farther away.

### Change between adjacent refinement levels

The following is the relative tensor-norm change across the three fixed samples between one mesh level and the next for the same formulation. It is a refinement-sensitivity diagnostic, not an error estimate:

| Transition | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| Pair 1 → 2 | 65.232% | 20.298% | 29.302% | 7.752% |
| Pair 2 → 3 | 33.336% | 6.191% | 8.481% | 4.049% |
| Pair 3 → 4 | 21.026% | 7.035% | 8.065% | 1.825% |

Q8's sampled tensor change decreases at each transition. PS and EAS5 changes are not monotonic between every pair, despite their final errors to the finest Q8 numerical reference decreasing. This is a reason to retain additional refinement levels and broader stress-field validation before making stronger claims.

## Numerical health

Across all 16 solves:
- maximum relative force-balance residual: 1.10e-12;
- maximum relative moment-balance residual: 2.33e-13;
- maximum free-DOF residual: 1.17e-12;
- maximum linear-solver relative residual: 5.76e-12;
- maximum solved free-DOF dimension: 1,624.

Q4 uses sparse-direct Cholesky; Q8 uses its independent sparse-Cholesky path. All formulations share identical nodal DOFs within each Q4/Q8 mesh pair. Factor nonzeros are implementation-specific and are not treated as a hardware-independent memory comparison.

## Interpretation and limitations

1. This is one classical plane-stress benchmark and three interior stress samples, not a complete stress-field comparison.
2. The 23.9642 displacement value is a canonical benchmark target, not a full independent 2D reference solution.
3. The finest Q8 solution is a numerical comparison reference only. Because the reference is itself a finite-element solution, the reported differences are not exact errors or certified bounds.
4. The three fixed samples do not establish global stress convergence, boundary-layer accuracy, singularity behavior, or mesh-independent maximum stress.
5. Adjacent-level stress changes are diagnostics; no formal stress convergence order is claimed for these nonuniform mesh-pair ratios.
6. DOF gaps range from 2.31% to 4.76%. Runtime and peak memory are not benchmarked.
7. This evidence is numerical verification for this fixture, not experimental validation, code compliance, safety certification or design approval.
8. EAS5 remains opt-in; neither EAS5 nor Q8 is promoted as the universal default.

## Reproduction

```bash
npx vitest run src/fem/benchmarks/q4-q8-cook-membrane.test.ts
```

The dedicated GitHub Actions workflow stores the JSON numerical record and raw Vitest log as a 90-day artifact.
