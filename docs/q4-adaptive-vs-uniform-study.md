# Q4 adaptive versus uniform refinement: measured study

**Run date:** 2026-11-28  
**Primary CI run:** [46172446498](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46172446498)  
**Primary benchmark commit:** `dce2a17c0ecee519939a92860f06b90156851255`

## Question and method

This experiment compares one Dörfler-marked local Q4 red-refinement cycle with global uniform 2× refinement on the same finite plate-with-circular-hole Kirsch benchmark. All strategies use the same square half-width (6 m), hole radius (1 m), material (E = 210 GPa, nu = 0.3, thickness = 0.01 m), remote uniaxial stress (1 MPa), outer affine displacement boundary condition, and eight fixed angular stress-sampling targets at radius 1.5 m.

The primary base mesh is 8 circumferential × 3 radial divisions. The adaptive case uses one cycle with Dörfler target fraction 0.5 and 2:1 closure. The uniform case doubles both directions to 16 × 6. Stress error is measured against the independent infinite-plate Kirsch hoop-stress solution at the nearest 2×2 Q4 Gauss point to each physical target. The actual mean and maximum Gauss-point sampling offsets are therefore reported.

## Primary measured results: 8 × 3 base mesh

| Strategy | Nodes | Elements | DOFs | Refined parent elements | RMS Kirsch hoop relative error | Maximum relative error | Mean sampling offset (m) | Global recovery indicator | Relative force balance | Elapsed time |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Base | 32 | 24 | 64 | 0 | 0.596840 | 1.075889 | 0.247058 | 0.049344 | 4.70e-11 | 2.69 ms |
| Adaptive, one cycle | 68 | 48 | 136 | 8 | 0.496967 | 0.836573 | 0.149208 | 0.025592 | 1.14e-15 | 10.80 ms |
| Uniform 2× | 112 | 96 | 224 | 24 | 0.528039 | 1.049124 | 0.036030 | 0.039618 | 5.43e-10 | 19.65 ms |

The adaptive marking selected 8 of the 24 base elements; the achieved squared-indicator fraction was 0.5388. The selected element IDs were Q10, Q11, Q14, Q15, Q17, Q20, Q21 and Q24.

### Observations

- On this particular 8 × 3 mesh and sampling definition, the one-cycle adaptive result used **39.3% fewer DOFs** than uniform 2× refinement (136 versus 224).
- Its sampled RMS Kirsch relative error was **5.9% lower** than the uniform result (0.49697 versus 0.52804); its maximum sampled relative error was also lower (0.83657 versus 1.04912).
- Relative to the base mesh, adaptive refinement reduced the sampled RMS error by 16.7%; uniform refinement reduced it by 11.5%.
- The adaptive global recovery indicator fell by 48.1% relative to the base mesh. This indicator is heuristic and must not be interpreted as the independent Kirsch error.
- Adaptive sampling offsets remain larger than uniform offsets (mean 0.149 m versus 0.036 m). Thus the nearest-Gauss-point stress metric still contains a mesh-dependent spatial-sampling contribution; the apparent 5.9% advantage is promising but not conclusive.
- Force-balance residuals are small for all three solutions.

## Coarse-mesh sensitivity: 8 × 2 base mesh

A deliberately coarser 8 × 2 mesh produced a different outcome:

| Strategy | DOFs | RMS Kirsch hoop relative error | Selected elements |
|---|---:|---:|---|
| Base | 48 | 1.809286 | — |
| Adaptive, target 0.5 | 84 | 1.801565 | Q10, Q11, Q14, Q15 |
| Adaptive, target 0.8 | 112 | 1.679589 | Q9–Q16 |
| Uniform 2× | 160 | 1.322427 | all 16 base parents |

For this extremely coarse radial discretization, the estimator selected only the outer radial ring at both marking fractions. Adaptive refinement made little progress in the independent Kirsch stress error, and uniform refinement was materially more accurate. This is a useful failure case: the current recovery indicator and local marking are not reliably robust on very coarse radial meshes.

## Interpretation and limitations

1. **The result is conditional, not a universal adaptive advantage.** The 8 × 3 case is encouraging: fewer DOFs and a slightly better sampled Kirsch error than uniform refinement. The 8 × 2 case shows that the same algorithm can refine the wrong region on an excessively coarse mesh.
2. **The stress comparison is sampling-sensitive.** Each physical target is fixed, but its nearest Gauss point changes with the mesh. Sampling offsets are disclosed and differ materially, especially between adaptive and uniform meshes. A stronger follow-up should interpolate stresses to the exact target coordinates or use a consistent integration/projection procedure, and compare a larger number of angles and radii.
3. **The global recovery indicator is not a certified error bound.** Its decrease is not proof of a corresponding decrease in the true error. The coarse-mesh sensitivity demonstrates that estimator calibration needs further work.
4. **The solver backends differ.** Base and uniform rows use sparse IC(0)-PCG; the current adaptive workflow uses dense direct solving and is limited to 300 DOFs. Elapsed times are recorded for reproducibility but are not a like-for-like solver-performance comparison.
5. **Maximum displacement is not a useful discriminator in this test.** All three meshes return the same maximum (approximately 2.983e-5 m) because the outer boundary displacement is prescribed; this maximum is boundary-condition controlled.
6. The Kirsch field is an infinite-domain analytical reference, whereas this model has a finite square boundary, a faceted circular hole and nearest-Gauss-point stress sampling. The study is an analytical diagnostic, not a finite-domain exact solution, design-code check, safety certification or independent commercial-solver qualification.

## Decision

The adaptive Q4 pipeline is now executable and can produce a competitive result on the tested 8 × 3 mesh, but it is **not yet reliable enough to claim general superiority over uniform refinement**. The next numerical task should focus on estimator/marking robustness and exact-location stress comparison, then repeat the study across several base resolutions, marking fractions and sampling rings. The sparse solver must also be integrated with MPC constraints before larger adaptive meshes can be compared fairly.
