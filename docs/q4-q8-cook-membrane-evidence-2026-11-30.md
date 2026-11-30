# Q4/Q8 Cook membrane comparison — 2026-11-30

**Repository:** kalaghkocholo/-Civil-Engineering-Solver  
**Branch:** main  
**Evidence commit:** 0ecccc9747fce32502acb133773e845b3f72481d  
**Benchmark workflow:** [run 46353080593](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46353080593)  
**Artifact:** [q4-q8-cook-membrane-0ecccc9747fce32502acb133773e845b3f72481d](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46353080593/artifacts/15347122320)

## Purpose and model

Compare standard displacement Q4, Pian–Sumihara five-parameter hybrid-stress Q4, five-parameter Simo–Rifai EAS5 Q4, and isoparametric Q8 on the Cook membrane.

Both element families use the same bilinear trapezoid map:
- bottom-left (0, 0), bottom-right (48, 44), top-right (48, 60), top-left (0, 44);
- isotropic plane stress, E=1, nu=1/3, thickness=1;
- fully fixed left edge;
- uniform upward traction on the right edge, resultant 1;
- quantity of interest: vertical displacement at the midpoint of the loaded edge;
- canonical reference target: 23.9642.

The Q8 geometry includes the eight serendipity corner/midside nodes sampled from the same bilinear map. No element-centre nodes are introduced. Q4 and Q8 mesh pairs are selected by global nodal displacement DOF proximity, not equal element count.

## Numerical results

Relative absolute error in the loaded-edge midpoint displacement against 23.9642:

| Pair | Q4 mesh | Q4 nodal DOF | Q8 mesh | Q8 nodal DOF | DOF gap | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 3×4 | 40 | 2×2 | 42 | 4.76% | 32.598% | 6.840% | 3.268% | 5.201% |
| 2 | 8×6 | 126 | 4×4 | 130 | 3.08% | 8.850% | 1.138% | 0.536% | 1.068% |
| 3 | 12×12 | 338 | 8×6 | 346 | 2.31% | 3.794% | 0.557% | 0.109% | 0.414% |

Signed midpoint displacements:

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 16.15238 | 22.32515 | 23.18103 | 22.71775 |
| 2 | 21.84347 | 23.69151 | 24.09274 | 23.70829 |
| 3 | 23.05491 | 23.83061 | 23.93803 | 23.86506 |

All four formulations show decreasing displacement-reference error across the three recorded levels. EAS5 Q4 has the lowest error at all three levels. Q8 is substantially more accurate than standard Q4 and is close to Pian–Sumihara at levels 2 and 3, but it does not outperform EAS5 in this Cook membrane study.

## Numerical health

Across all 12 solutions:
- relative force-balance residual is below 2.5e-13;
- relative moment-balance residual is below 2.1e-13;
- free-DOF residual is below 3.3e-13;
- linear-solver relative residual is below 1.1e-12.

Q4 uses sparse-direct Cholesky; Q8 uses its independent sparse-Cholesky path. Q4 formulations share identical nodal and solver DOFs within each pair. Differences in factor nonzeros are implementation-specific and are not directly comparable as a hardware-independent memory metric.

## Interpretation and limitations

1. This is a single classical plane-stress benchmark and one scalar displacement QoI, not a universal formulation ranking.
2. The 23.9642 value is treated as a canonical benchmark target. It is not a complete independent 2D reference solution.
3. The study does not compare pointwise stresses; Q8 stress recovery and stress-convergence evidence must be separately qualified before making stress accuracy claims.
4. The near-matched DOF gaps are 2.31–4.76%, not exact equality. Runtime and peak memory are not benchmarked here.
5. The evidence is numerical verification for this fixture, not experimental validation, code compliance, safety certification or design approval.
6. EAS5 remains opt-in; neither EAS5 nor Q8 is promoted as the universal default.

## Reproduction

Run the dedicated workflow or execute:

```bash
npx vitest run src/fem/benchmarks/q4-q8-cook-membrane.test.ts
```

The workflow stores the JSON numerical record and raw Vitest log as a 90-day artifact.