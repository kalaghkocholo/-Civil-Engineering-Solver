# Q4 adaptive versus uniform refinement: exact-location SPR study

**Run date:** 2026-11-28  
**Benchmark implementation:** `src/fem/benchmarks/q4-adaptive-vs-uniform.ts`

## Method

This experiment compares a base Q4 mesh, one Dörfler-marked local red-refinement cycle with 2:1 closure and MPC enforcement, and global uniform 2× refinement. The finite plate-with-circular-hole geometry, material, remote stress, affine outer displacement boundary condition, and physical sampling coordinates are shared by all strategies.

Stress is evaluated at the same fixed physical target coordinates for every mesh. Each target is located in a Q4 element by inverse-isoparametric mapping; the first-order SPR-recovered nodal stress tensor is interpolated with Q4 shape functions, then transformed to hoop stress. The reported sampling offsets are therefore exactly zero. The independent comparison field is the infinite-plate Kirsch solution, so finite-boundary and faceted-hole differences remain part of the measured discrepancy.

The adaptive solver currently uses a dense direct backend and is limited to 300 DOFs. Base and uniform models use sparse IC(0)-PCG. Runtime is not a like-for-like solver-speed comparison.

## Measured results

### Coarse 8 × 2 base mesh

| Strategy | Nodes | Elements | DOFs | Refined parents | RMS Kirsch hoop relative error | Maximum relative error | SPR recovery indicator |
|---|---:|---:|---:|---:|---:|---:|---:|
| Base | 24 | 16 | 48 | 0 | 0.561840 | 1.069912 | 0.057988 |
| Adaptive, target 0.5 | 50 | 34 | 100 | 6 | 0.448563 | 0.891134 | 0.050929 |
| Adaptive, target 0.8 | 64 | 46 | 128 | 10 | 0.524329 | 1.014243 | 0.047916 |
| Uniform 2× | 80 | 64 | 160 | 16 | 0.365260 | 0.707424 | 0.055619 |

On this coarse mesh, target 0.5 improves the sampled Kirsch error over the base mesh but remains less accurate than uniform refinement. Increasing the marking fraction from 0.5 to 0.8 selects more parents and lowers the recovery indicator, yet the independent pointwise Kirsch error becomes worse (0.5243 versus 0.4486). This directly demonstrates that a lower recovery indicator or more marked elements does not guarantee a lower independent stress error after one cycle.

### 8 × 3 base mesh

| Strategy | Nodes | Elements | DOFs | Refined parents | RMS Kirsch hoop relative error | Maximum relative error | SPR recovery indicator |
|---|---:|---:|---:|---:|---:|---:|---:|
| Base | 32 | 24 | 64 | 0 | 0.409620 | 0.769186 | 0.070566 |
| Adaptive, target 0.5 | 64 | 45 | 128 | 7 | 0.659562 | 1.296250 | 0.051343 |
| Uniform 2× | 112 | 96 | 224 | 24 | 0.386434 | 0.762114 | 0.049856 |

This second case is an explicit counterexample to the current adaptive estimator/marking combination: the recovery indicator decreases, but the independent Kirsch stress error increases materially. Uniform refinement is more accurate here, although it uses more DOFs. The current one-cycle adaptive strategy must therefore not be described as generally more accurate or more efficient in error per DOF.

## Numerical verification

The benchmark test checks that all stress metrics and free-DOF residual reports are finite, the fixed physical sampling offsets are zero, and global force balance remains below 10^-7 relative to the applied-force scale. The sparse PCG free-DOF residual is an absolute norm and is not compared directly with the dense solver residual without normalization. For MPC-constrained models, support reactions are recovered from the projected residual (T^T(Ku-F)); summing raw slave-node residuals only at independent supports omits the slave contribution and can report a false global force imbalance.

## Interpretation and limitations

1. **No monotonicity guarantee.** More Dörfler marking does not necessarily reduce an independent pointwise stress error after a single local-refinement cycle.
2. **Estimator calibration remains incomplete.** In the 8 × 3 case the SPR indicator decreases while the Kirsch error worsens. The indicator is heuristic, not a certified upper bound.
3. **The reference is not an exact solution of this finite model.** Kirsch is an infinite-plate analytical field, while this benchmark has a finite square boundary and a faceted circular hole.
4. **Pointwise stress is recovery-sensitive.** The reported values use first-order patch recovery and interpolation; they should be supplemented by mesh-convergence studies and alternative independent stress measures.
5. **Solver backends differ.** Adaptive uses dense direct solving; base and uniform use sparse IC(0)-PCG. Timings must not be used to infer solver-speed superiority.
6. **No engineering certification is implied.** These results are numerical diagnostics, not design-code checks, safety certification, or qualification against a commercial FE package.

## Decision

The adaptive Q4 workflow is executable and its MPC equilibrium accounting is now corrected, but the present SPR/Dörfler one-cycle strategy is not yet robust enough to claim superiority over uniform refinement. The current estimator combines the ZZ/SPR recovery discrepancy with a residual-type interior-edge traction-jump term. The jump term uses element-side extrapolated stresses, h·edgeLength·thickness/E scaling, and equal apportionment to the two adjacent same-material elements; material interfaces and boundary edges are excluded. This is still heuristic and needs calibration against independent reference solutions. The next numerical improvements should target effectivity studies, marking robustness, multiple adaptive cycles, and validation across several geometries and independent stress metrics. Sparse solving with MPC is also required before larger adaptive meshes can be assessed fairly.
