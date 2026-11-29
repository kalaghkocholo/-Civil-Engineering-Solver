# Q4 adaptive versus uniform refinement: exact-location SPR study

**Run date:** 2026-11-28  
**Benchmark implementation:** `src/fem/benchmarks/q4-adaptive-vs-uniform.ts`

## Method

This experiment compares a base Q4 mesh, one Dörfler-marked local red-refinement cycle with 2:1 closure and MPC enforcement, and global uniform 2× refinement. The finite plate-with-circular-hole geometry, material, remote stress, affine outer displacement boundary condition, and physical sampling coordinates are shared by all strategies.

The marking indicator combines the ZZ/SPR recovery discrepancy with an interior-edge traction-jump residual. Edge tractions are evaluated from extrapolated element-side corner stresses at each shared-edge midpoint; the squared jump is scaled by h·edgeLength·thickness/E and split equally between adjacent same-material elements. Boundary edges and material interfaces are excluded. This is a residual-inspired heuristic, not a guaranteed bound. Stress is evaluated at the same fixed physical target coordinates for every mesh. Each target is located in a Q4 element by inverse-isoparametric mapping; the first-order SPR-recovered nodal stress tensor is interpolated with Q4 shape functions, then transformed to hoop stress. The reported sampling offsets are therefore exactly zero. The independent comparison field is the infinite-plate Kirsch solution, so finite-boundary and faceted-hole differences remain part of the measured discrepancy.

By default, the adaptive solver uses dense direct solving (300-DOF limit), while base and uniform models use sparse IC(0)-PCG; runtime is not a like-for-like solver-speed comparison. Set `adaptiveSolverBackend: "sparse"` to run all three strategies with sparse IC(0)-PCG, subject to its 10,000-DOF limit. This isolates mesh strategy more fairly, although PCG remains experimental.

## Measured results

### Coarse 8 × 2 base mesh

| Strategy | Nodes | Elements | DOFs | Refined parents | RMS Kirsch hoop relative error | Maximum relative error | SPR recovery indicator |
|---|---:|---:|---:|---:|---:|---:|---:|
| Base | 24 | 16 | 48 | 0 | 0.561840 | 1.069912 | 0.180866 |
| Adaptive, target 0.5 | 49 | 34 | 98 | 6 | 0.416690 | 0.832569 | 0.121777 |
| Adaptive, target 0.8 | 64 | 46 | 128 | 10 | 0.550754 | 1.000800 | 0.135839 |
| Uniform 2× | 80 | 64 | 160 | 16 | 0.365260 | 0.707424 | 0.168401 |

On this coarse mesh, target 0.5 improves the sampled Kirsch error over the base mesh but remains less accurate than uniform refinement. Increasing the marking fraction from 0.5 to 0.8 selects more parents and lowers the hybrid indicator, yet the independent pointwise Kirsch error becomes worse (0.5508 versus 0.4167). This directly demonstrates that a lower recovery-plus-jump indicator or more marked elements does not guarantee a lower independent stress error after one cycle.

### 8 × 3 base mesh

| Strategy | Nodes | Elements | DOFs | Refined parents | RMS Kirsch hoop relative error | Maximum relative error | SPR recovery indicator |
|---|---:|---:|---:|---:|---:|---:|---:|
| Base | 32 | 24 | 64 | 0 | 0.409620 | 0.769186 | 0.201565 |
| Adaptive, target 0.5 | 64 | 48 | 128 | 8 | 0.599977 | 1.161166 | 0.150157 |
| Uniform 2× | 112 | 96 | 224 | 24 | 0.386434 | 0.762114 | 0.154630 |

This second case remains an explicit counterexample to the current adaptive estimator/marking combination: the hybrid indicator decreases, but the independent Kirsch stress error increases materially. Uniform refinement is more accurate here, although it uses more DOFs. The added edge-jump term changes the marked set and reduces the discrepancy in this fixture compared with the prior SPR-only run, but does not eliminate the estimator blind spot. The current one-cycle adaptive strategy must therefore not be described as generally more accurate or more efficient in error per DOF.

## Energy-effectivity extension

The benchmark now reports an independent Kirsch-reference stress-error norm integrated at every Q4 2×2 Gauss point. The analytical polar stresses (radial, hoop and shear) are transformed to Cartesian components, and the difference from the finite-element stress is integrated with the isotropic plane-stress compliance energy density:

\[
e_\mathrm{ref}=\left[\int_\Omega (\sigma_h-\sigma_K)^T D^{-1}(\sigma_h-\sigma_K)\,t\,d\Omega\right]^{1/2}.
\]

The SPR recovery effectivity diagnostic is the SPR-versus-raw stress discrepancy energy norm divided by this independently integrated reference-error norm. Both norms therefore have matching dimensions, energy weighting, and the same quadrature subset. Because the polygonal hole can leave a thin mesh sliver inside the ideal circle, Gauss points inside that ideal circle are excluded from BOTH norms; the number of included points is reported. The hybrid edge-jump indicator remains separately reported and is not incorrectly presented as having this effectivity ratio.

**Interpretation boundary:** the Kirsch field is the infinite-plate analytical solution, not the exact solution of the finite square with a polygonal hole and prescribed affine outer displacement. Consequently, this ratio is a calibration diagnostic against that analytical field—not a certified finite-model effectivity index, a guaranteed upper bound, or a target that must equal one. Boundary/domain and faceted-hole discrepancies are part of the reference error. Pointwise hoop-stress error remains reported separately.

## Numerical verification

The benchmark test checks that the reference energy norm and SPR recovery effectivity ratio are finite and positive, that the common physical quadrature subset is non-empty, and that all stress metrics and free-DOF residual reports are finite, the fixed physical sampling offsets are zero, and global force balance remains below 10^-7 relative to the applied-force scale. The sparse PCG free-DOF residual is an absolute norm and is not compared directly with the dense solver residual without normalization. For MPC-constrained models, support reactions are recovered from the projected residual (T^T(Ku-F)); summing raw slave-node residuals only at independent supports omits the slave contribution and can report a false global force imbalance.

## Interpretation and limitations

1. **No monotonicity guarantee.** More Dörfler marking does not necessarily reduce an independent pointwise stress error after a single local-refinement cycle.
2. **Estimator calibration remains incomplete.** In the 8 × 3 case the SPR indicator decreases while the Kirsch error worsens. The indicator is heuristic, not a certified upper bound.
3. **The reference is not an exact solution of this finite model.** Kirsch is an infinite-plate analytical field, while this benchmark has a finite square boundary and a faceted circular hole.
4. **Pointwise stress is recovery-sensitive.** The reported values use first-order patch recovery and interpolation; they should be supplemented by mesh-convergence studies and alternative independent stress measures.
5. **Solver backend must be controlled.** The default historical study mixes dense adaptive and sparse base/uniform backends, so timings are not comparable. The `adaptiveSolverBackend: "sparse"` mode runs all three strategies with sparse IC(0)-PCG for a more controlled mesh-strategy comparison.
6. **No engineering certification is implied.** These results are numerical diagnostics, not design-code checks, safety certification, or qualification against a commercial FE package.

## Decision

The adaptive Q4 workflow is executable and its MPC equilibrium accounting is now corrected, but the present SPR/Dörfler one-cycle strategy is not yet robust enough to claim superiority over uniform refinement. The current estimator combines the ZZ/SPR recovery discrepancy with a residual-type interior-edge traction-jump term. The jump term uses element-side extrapolated stresses, h·edgeLength·thickness/E scaling, and equal apportionment to the two adjacent same-material elements; material interfaces and boundary edges are excluded. The new benchmark values show that this addition changes the marking pattern and improves the one-cycle Kirsch error on the coarse 8×2 case, but it does not fix the 8×3 counterexample. This is still heuristic and needs calibration against independent reference solutions. The next numerical improvements should target effectivity studies, marking robustness, multiple adaptive cycles, and validation across several geometries and independent stress metrics. Sparse solving with MPC is now available experimentally; larger adaptive meshes can be studied, but still require independent PCG/direct-solver cross-checks and broader verification.


## Cross-geometry, multi-resolution convergence protocol

The runQ4AdaptiveConvergenceStudy entry point compares base, one-cycle Dörfler adaptive, and uniform 2x refinement over multiple plate-to-hole domain ratios and multiple mesh resolutions. Its default geometry set includes a compact outer domain (half-width 4, hole radius 1) and a wider domain (half-width 8, hole radius 1). The physical stress sampling ring is held at 1.5 times the hole radius for every resolution within each geometry. Sparse IC(0)-PCG is used by default for all strategies to avoid mixing solver backends.

For each row the study reports DOFs, element count, independent fixed-point SPR hoop-stress error, energy-reference error, SPR-only effectivity, force balance and free-DOF residual. It also reports an average-area characteristic size proxy, hProxy = sqrt((4*halfWidth^2 - pi*radius^2)/elementCount), and a pairwise observed stress-error order between successive resolutions of the same geometry and strategy.

The order is descriptive only. The proxy is not a local mesh-size measure and is particularly approximate for locally refined meshes. The fixed-point hoop-stress metric is sensitive to SPR recovery, and the Kirsch field is not the exact solution of the finite square/faceted-hole model. Therefore the study deliberately does not require monotonic error reduction or a positive convergence order. Results must be interpreted per geometry and strategy rather than pooled into a universal claim that adaptive refinement is superior.

Tests use two distinct domain ratios and two mesh resolutions, verify all three strategies, ensure the physical resolution increases, and check finite error/effectivity values and equilibrium. They do not assert that any strategy has a better error or convergence rate.


## Executed default cross-geometry convergence run

**CI commit:** `47553083ec0cce8d928561b6692b61b17a454623`  
**Workflow:** [GitHub Actions run 46183347127](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46183347127)  
**Configuration:** 12 angular samples, sample radius 1.5R, Dörfler target 0.5, sparse IC(0)-PCG for all strategies. The two domain ratios are 4 and 8; the base meshes are 8×2, 16×4 and 24×6. All 18 rows below were emitted by the default study and retained in the CI log.

| Geometry | Base divisions | Strategy | DOFs | Elements | Refined parents | h proxy | RMS hoop error | Max hoop error | Hybrid indicator | Kirsch energy error | SPR effectivity |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Compact (4R) | 8×2 | Base | 48 | 16 | 0 | 1.9503 | 2.3591 | 5.6830 | 0.2463 | 0.3279 | 0.3840 |
| Compact (4R) | 8×2 | Adaptive | 98 | 34 | 6 | 1.3379 | 1.6258 | 4.7789 | 0.1647 | 0.3040 | 0.3990 |
| Compact (4R) | 8×2 | Uniform 2× | 160 | 64 | 16 | 0.9751 | 0.9029 | 2.1658 | 0.2223 | 0.2411 | 0.4348 |
| Compact (4R) | 16×4 | Base | 160 | 64 | 0 | 0.9751 | 0.9029 | 2.1658 | 0.2223 | 0.2411 | 0.4348 |
| Compact (4R) | 16×4 | Adaptive | 292 | 112 | 16 | 0.7371 | 1.0407 | 2.5125 | 0.1515 | 0.2310 | 0.4258 |
| Compact (4R) | 16×4 | Uniform 2× | 576 | 256 | 64 | 0.4876 | 0.4427 | 1.0701 | 0.1449 | 0.1990 | 0.3742 |
| Compact (4R) | 24×6 | Base | 336 | 144 | 0 | 0.6501 | 0.6295 | 1.5107 | 0.1794 | 0.2118 | 0.4413 |
| Compact (4R) | 24×6 | Adaptive | 576 | 240 | 32 | 0.5036 | 0.6372 | 1.5456 | 0.1269 | 0.2046 | 0.3632 |
| Compact (4R) | 24×6 | Uniform 2× | 1248 | 576 | 144 | 0.3250 | 0.9422 | 2.3004 | 0.1035 | 0.1885 | 0.2846 |
| Wide (8R) | 8×2 | Base | 48 | 16 | 0 | 3.9754 | 1.0167 | 2.4566 | 0.1412 | 0.2998 | 0.5828 |
| Wide (8R) | 8×2 | Adaptive | 100 | 34 | 6 | 2.7271 | 0.5659 | 1.7793 | 0.0891 | 0.2940 | 0.5181 |
| Wide (8R) | 8×2 | Uniform 2× | 160 | 64 | 16 | 1.9877 | 0.9481 | 2.3092 | 0.1329 | 0.2242 | 0.6664 |
| Wide (8R) | 16×4 | Base | 160 | 64 | 0 | 1.9877 | 0.9481 | 2.3092 | 0.1329 | 0.2242 | 0.6664 |
| Wide (8R) | 16×4 | Adaptive | 274 | 109 | 15 | 1.5231 | 1.1251 | 3.1390 | 0.0958 | 0.2010 | 0.6587 |
| Wide (8R) | 16×4 | Uniform 2× | 576 | 256 | 64 | 0.9938 | 0.7667 | 1.8620 | 0.0875 | 0.1509 | 0.6255 |
| Wide (8R) | 24×6 | Base | 336 | 144 | 0 | 1.3251 | 2.7412 | 6.6676 | 0.1065 | 0.1771 | 0.6365 |
| Wide (8R) | 24×6 | Adaptive | 568 | 237 | 31 | 1.0329 | 1.7588 | 4.2523 | 0.0782 | 0.1615 | 0.6456 |
| Wide (8R) | 24×6 | Uniform 2× | 1248 | 576 | 144 | 0.6626 | 1.3128 | 3.1739 | 0.0631 | 0.1265 | 0.5377 |

### What the measurements do and do not show

- The one-cycle adaptive strategy is not consistently more accurate than the base mesh. It reduces the pointwise RMS hoop error on compact 8×2 (2.3591 → 1.6258) and wide 8×2 (1.0167 → 0.5659), but increases it on compact 16×4 (0.9029 → 1.0407) and wide 16×4 (0.9481 → 1.1251). At compact 24×6 the change is small and adverse (0.6295 → 0.6372); at wide 24×6 it improves (2.7412 → 1.7588).
- Uniform refinement is not monotonic in the independent pointwise metric either. For example, compact 24×6 uniform-2× has RMS 0.9422, higher than its base mesh's 0.6295. Wide 24×6 base also has a much larger RMS than wide 16×4 base. These observations need investigation; they must not be smoothed over or interpreted as a universal convergence trend.
- The integrated Kirsch-reference energy error decreases across the three base resolutions for both geometries (compact: 0.3279 → 0.2411 → 0.2118; wide: 0.2998 → 0.2242 → 0.1771). This is encouraging but remains an error against the infinite-plate field, not an exact finite-domain solution.
- The hybrid indicator decreases from base to adaptive in all six geometry/resolution pairs, but this does not consistently predict the pointwise stress error. The SPR-only effectivity diagnostic ranges from about 0.285 to 0.666; it is not a certified bound.
- Relative force-balance residuals are below 1e-7 in all 18 cases (largest approximately 9.2e-9). The reported free-DOF residual is an absolute norm (approximately 9.6e-6 to 3.9e-4 here), so it should not be compared with a relative PCG tolerance without normalization.

The default run is now a permanent regression test and prints its complete numerical dataset into CI. The run completed in about 1.5 seconds for the benchmark test on the CI runner; the full verification workflow passed (36 test files, 235 tests, typecheck and production build; npm audit reported zero vulnerabilities).

### Next validation priority

Before changing the Dörfler marking rule, investigate why the fixed-point Kirsch hoop-stress metric becomes non-monotonic at finer meshes. The current reference mixes an infinite-plate analytical field with a finite square and polygonal hole; SPR interpolation and the sampling ring may also influence the pointwise metric. A stronger next study should compare against a separately generated, substantially finer numerical reference for the *same finite geometry and boundary conditions*, retain the analytical Kirsch comparison as a secondary diagnostic, and report both pointwise and integrated stress errors. Only after that calibration should marking weights or refinement thresholds be tuned.


## Two-level finite-domain numerical reference check

**Implementation:** \`runQ4AdaptiveFiniteReferenceStudy()\`  
**Successful verification run:** [GitHub Actions run 46184010724](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46184010724)  
**Configuration:** same two finite geometries, same 8×2 / 16×4 / 24×6 candidate meshes, 12 fixed angular samples at 1.5R, sparse IC(0)-PCG for all solutions. The candidate fields are compared with a 96×24 Q4 solution; a 64×16 Q4 solution is used to estimate reference-mesh sensitivity.

| Geometry | Base mesh | Strategy | Candidate DOFs | RMS stress difference / reference RMS | Maximum difference / reference RMS |
|---|---:|---|---:|---:|---:|
| Compact (4R) | 8×2 | Base | 48 | 0.20013 | 0.24261 |
| Compact (4R) | 8×2 | Adaptive | 98 | 0.17880 | 0.26876 |
| Compact (4R) | 8×2 | Uniform 2× | 160 | 0.05774 | 0.09019 |
| Compact (4R) | 16×4 | Base | 160 | 0.05774 | 0.09019 |
| Compact (4R) | 16×4 | Adaptive | 292 | 0.07678 | 0.15357 |
| Compact (4R) | 16×4 | Uniform 2× | 576 | 0.02944 | 0.04163 |
| Compact (4R) | 24×6 | Base | 336 | 0.03850 | 0.05450 |
| Compact (4R) | 24×6 | Adaptive | 576 | 0.03586 | 0.04748 |
| Compact (4R) | 24×6 | Uniform 2× | 1248 | 0.01833 | 0.03047 |
| Wide (8R) | 8×2 | Base | 48 | 0.09909 | 0.19112 |
| Wide (8R) | 8×2 | Adaptive | 100 | 0.09708 | 0.21600 |
| Wide (8R) | 8×2 | Uniform 2× | 160 | 0.02290 | 0.03769 |
| Wide (8R) | 16×4 | Base | 160 | 0.02290 | 0.03769 |
| Wide (8R) | 16×4 | Adaptive | 274 | 0.05306 | 0.15987 |
| Wide (8R) | 16×4 | Uniform 2× | 576 | 0.05784 | 0.09909 |
| Wide (8R) | 24×6 | Base | 336 | 0.08821 | 0.14030 |
| Wide (8R) | 24×6 | Adaptive | 568 | 0.07476 | 0.11108 |
| Wide (8R) | 24×6 | Uniform 2× | 1248 | 0.03333 | 0.04796 |

### Reference quality and interpretation

- The 64×16 to 96×24 reference-field change, normalized by the 96×24 reference RMS, is **0.00678 (0.678%)** for the compact domain and **0.01433 (1.433%)** for the wide domain. This is a useful preliminary stability check, not a proof that the reference is mesh-independent.
- The fine reference's pointwise Kirsch relative RMS diagnostic is 1.1142 for the compact geometry and 0.3071 for the wide geometry. This reinforces that the infinite-plate analytical field is not a suitable sole error reference for the finite compact model; local relative errors are also sensitive where the analytical hoop stress approaches zero.
- The finite-reference metric is more stable in its normalization: it compares the absolute difference of recovered hoop stresses at the same physical points and divides the RMS difference by the RMS hoop stress of the reference field, rather than dividing each sample by its own potentially near-zero analytical value.
- Adaptive refinement improves the finite-reference RMS over the base mesh in some cases (compact 8×2 and 24×6; wide 8×2 and 24×6) but worsens it in others (compact 16×4 and wide 16×4). Uniform refinement is often more accurate, but is not uniformly monotonic either; for wide 16×4, its one-step uniform result is farther from the reference than the base mesh.
- Candidate relative force-balance residuals remain below 1e-7; the largest in this run is about 9.2e-9. Reference residuals are about 1.4e-8 (compact) and 1.0e-8 (wide).

**Decision:** retain the current Dörfler marking implementation without tuning weights from this dataset. The reference comparison is now substantially better aligned with the finite boundary-value problem, but the non-monotonic wide-domain results and the 1.433% reference sensitivity warrant another reference refinement level and investigation of stress recovery/mesh topology before any adaptive-efficiency claim. This remains a numerical Q4-to-Q4 comparison, not an independent element verification or an exact solution.

The successful CI run for the current implementation completed typecheck, all 36 test files and 237 tests, and the production build; npm audit reported zero vulnerabilities.


## Three-level critical-zone, recovery and adaptive-marking study

**Implementation:** \`runQ4AdaptiveCriticalZoneStudy()\`  
**Successful CI:** [GitHub Actions run 46185337786](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46185337786)  
**Configuration:** 64×16, 96×24 and 128×32 numerical references; compact (4R) and wide (8R) domains; 8×2, 16×4 and 24×6 candidate bases; 48 common angular samples on rings at 1.05R, 1.25R and 1.5R. Every solve uses sparse IC(0)-PCG with tolerance 1e-9. The 128×32 reference has 4,224 nodes / 8,448 DOFs, below the 10,000-DOF sparse limit.

### Reference-level sensitivity

The following table reports the SPR hoop-stress field change from the 96×24 reference to 128×32, normalized by the RMS magnitude of the finer field.

| Geometry | Ring | RMS field change | Maximum point difference / fine RMS |
|---|---:|---:|---:|
| Compact (4R) | 1.05R | 1.278% | 4.322% |
| Compact (4R) | 1.25R | 0.256% | 0.930% |
| Compact (4R) | 1.50R | 0.264% | 0.419% |
| Wide (8R) | 1.05R | 1.133% | 4.409% |
| Wide (8R) | 1.25R | 0.430% | 1.369% |
| Wide (8R) | 1.50R | 0.559% | 1.064% |

The 64×16 to 96×24 changes at 1.05R were 3.039% (compact) and 2.865% (wide). The reduction at the next level is encouraging, but the 1.05R ring is still the least stable location. The 128×32 solution must therefore be treated as the finest available numerical reference in this study, not as a mesh-independent exact solution.

### Stress-recovery sensitivity

The 128×32 reference's SPR-versus-Gauss-extrapolation/area-average hoop-stress RMS difference, normalized by SPR RMS, was:

| Geometry | 1.05R | 1.25R | 1.50R |
|---|---:|---:|---:|
| Compact (4R) | 0.18% | 0.35% | 0.34% |
| Wide (8R) | 0.19% | 0.75% | 0.70% |

On the coarser candidate meshes, recovery choice matters more. At 1.05R, the Gauss-extrapolation/area-average field had a lower RMS difference from the 128×32 SPR reference than candidate SPR for all 18 geometry/mesh/strategy combinations. Across those cases, mean normalized errors were 14.64% (extrapolation/average) and 17.78% (SPR). At 1.25R and 1.50R neither method dominated consistently. This is evidence of recovery-method sensitivity near the hole, not proof that extrapolation/averaging is universally more accurate: the reference itself uses SPR and the same Q4 family.

### Candidate field error relative to the 128×32 reference

Mean RMS hoop-stress differences over both geometries and all three base resolutions:

| Ring | Strategy | Candidate SPR | Candidate extrapolation/average |
|---|---|---:|---:|
| 1.05R | Base | 21.86% | 17.68% |
| 1.05R | Adaptive one cycle | 21.26% | 17.19% |
| 1.05R | Uniform 2× | 10.23% | 9.04% |
| 1.25R | Base | 11.43% | 9.04% |
| 1.25R | Adaptive one cycle | 11.84% | 9.66% |
| 1.25R | Uniform 2× | 5.79% | 6.20% |
| 1.50R | Base | 8.88% | 8.88% |
| 1.50R | Adaptive one cycle | 8.80% | 8.88% |
| 1.50R | Uniform 2× | 4.61% | 3.88% |

At the near-hole ring, uniform 2× is clearly more accurate on average than one-cycle global Dörfler refinement. Adaptive refinement is only marginally better than the base mesh on average; at 1.25R it is slightly worse. At 1.50R, adaptive and base are nearly tied. These aggregate results do not support a general claim that the current one-cycle global marking strategy is more efficient.

### Does global Dörfler marking select the critical zone?

The independent reference discrepancy was evaluated at the base mesh's Gauss points and integrated element-by-element with a tensor Frobenius stress norm. The following metrics compare the Dörfler-selected set with that reference discrepancy:

| Geometry | Base mesh | Selected / total elements | Indicator fraction selected | Reference discrepancy captured | Spearman rank correlation | Selected centroids within 1.5R | 1.05R ring coverage |
|---|---:|---:|---:|---:|---:|---:|---:|
| Compact | 8×2 | 6 / 16 | 55.5% | 44.5% | 0.379 | 66.7% | 50.0% |
| Compact | 16×4 | 16 / 64 | 50.9% | 48.5% | 0.842 | 25.0% | 0.0% |
| Compact | 24×6 | 32 / 144 | 51.0% | 45.9% | 0.916 | 12.5% | 0.0% |
| Wide | 8×2 | 6 / 16 | 56.6% | 58.8% | 0.727 | 0.0% | 50.0% |
| Wide | 16×4 | 15 / 64 | 50.0% | 52.8% | 0.745 | 0.0% | 0.0% |
| Wide | 24×6 | 31 / 144 | 50.2% | 51.3% | 0.919 | 12.9% | 0.0% |

Interpretation:

- On the finer base meshes, the element indicator ranking correlates strongly with the reference discrepancy (Spearman 0.84–0.92), but the coarsest compact case is weak (0.38).
- The selected elements capture about 44.5–58.8% of the integrated base-mesh reference discrepancy while selecting about 50–57% of indicator energy. The two quantities are not identical, as expected for a heuristic estimator.
- In four of six cases, none of the 48 physical points on the 1.05R ring lies in a Dörfler-selected base element. This is a key limitation when the engineering objective is accurate near-hole stress, even though the global indicator target has been met.
- The 1.05R coverage is a geometric overlap metric, not a claim that every selected element should touch the hole. It does show that global energy marking does not guarantee refinement at a prescribed critical location.

**Decision:** retain global Dörfler marking as the default; do not tune its weights based on this single benchmark. The next algorithmic experiment should be an *optional* critical-zone/goal-oriented marking mode that can prioritize a user-defined region or response quantity, compared against global Dörfler at equal DOF budgets. It must remain opt-in until tested across several geometries and independent verification problems.

**Limitations:** the fine reference and candidates share the same Q4 element family, linear-elastic model, finite geometry and boundary conditions. SPR and extrapolation/averaging are recovery procedures, not exact stress fields. The reference changes near 1.05R remain around 1.1–1.3% from 96×24 to 128×32. These results do not certify the estimator, establish mesh independence, or validate the solver against ANSYS/Abaqus.

## Optional critical-zone weighted marking (implementation)

The adaptive Q4 API now accepts an optional `criticalZones` array. Each zone is a circular annulus in model coordinates with `center`, `innerRadius`, `outerRadius`, and a `multiplier >= 1`. Element-centroid membership applies the largest multiplier among overlapping zones. The Dörfler ranking then uses the weighted squared indicator, while the plan separately reports the raw selected-indicator fraction and the number of selected elements inside prioritized zones. The weighting is carried through repeated adaptive cycles and does not change the existing global Dörfler default when `criticalZones` is omitted.

This feature expresses user-defined spatial priority; it is **not** a goal-oriented estimator, does not guarantee that the true error is concentrated in the selected zone, and can select a set with a low fraction of the unweighted global indicator. The 2:1 closure can also add neighboring elements outside the specified annulus. It should therefore be used as an explicit engineering refinement preference and evaluated against independent finite-domain references before any claim of improved accuracy or efficiency. The automated tests verify deterministic weighted selection, invalid-zone rejection, end-to-end refinement, MPC equilibrium, and unchanged default behavior. A first equal-DOF-budget comparison has now been executed for compact and wide Kirsch domains at three base resolutions. Results and limitations are documented in the next section.


### Equal-DOF-budget comparison: global versus critical-zone marking

The first controlled comparison was executed in CI using the same Q4 model, sparse IC(0)-PCG solver (relative tolerance (10^{-9})), stress recovery (SPR), 128×32 reference field, and 48 physical sampling points on the 1.05R ring. For each base mesh, a bounded binary search adjusted the Dörfler target fraction independently for the global and annularly weighted marking strategies. The target was the smaller of the two original one-cycle candidate DOF counts after refinement and 2:1 closure. Because refinement is discrete, exact matching is not always possible.

| Geometry | Base mesh | Target DOFs | Global DOFs | Critical-zone DOFs | Global near-hole RMS error | Critical-zone near-hole RMS error |
|---|---:|---:|---:|---:|---:|---:|
| Compact | 8×2 | 84 | 84 | 84 | 31.96% | 31.96% |
| Compact | 16×4 | 276 | 276 | 276 | 18.55% | 17.37% |
| Compact | 24×6 | 544 | 544 | 544 | 10.04% | 10.17% |
| Wide | 8×2 | 100 | 100 | 100 | 37.37% | 37.37% |
| Wide | 16×4 | 254 | 256 | 254 | 17.09% | 13.66% |
| Wide | 24×6 | 524 | 528 | 524 | 12.37% | 11.51% |

Errors are relative RMS hoop-stress field differences against the 128×32 SPR reference at 1.05R. The wide 16×4 and 24×6 global candidates exceed the target budget by 0.79% and 0.76%, respectively; all other candidates match the target DOFs exactly.

Observations:

- Critical-zone marking reduces the near-hole RMS error in two of six cases: compact 16×4 (about 6.3% relative reduction from the global candidate error) and wide 16×4 (about 20.1% reduction).
- It is marginally worse in compact 24×6 (about 1.3% relative increase) and ties in both 8×2 cases.
- It improves the wide 24×6 result by about 7.0% relative to global marking.
- Taken together, the result is mixed rather than a universal win. The coarse 8×2 models show no benefit, likely because the available refinement pattern is too coarse to express the annular preference effectively.
- The comparison uses a single benchmark family and one near-hole response ring. The fine reference is still a same-family Q4 solution, not an independent exact solution. It cannot establish general superiority, certified accuracy, or transferability to other stress concentrations.

**Engineering decision:** keep global Dörfler as the default and retain critical-zone weighting as an opt-in strategy. The next validation should extend to independent benchmarks (e.g. notched tension, L-shaped re-entrant corner, and layered/material-interface cases), multiple critical-zone definitions, and at least two adaptive cycles. Include force balance, reduced free-DOF residual, mesh quality and actual solve cost in those comparisons. Do not tune the multiplier from this six-case sample alone.


## Multi-cycle global versus critical-zone comparison (2026-11-29)

The benchmark API now includes `runQ4AdaptiveMultiCycleComparison`. It executes two adaptive runs from the same Kirsch base model: global Dörfler marking and opt-in annular critical-zone weighting. Both runs use the same requested marking fraction, solver backend, mesh, loads, material and boundary conditions. The default zone is the annulus from one to two hole radii, with multiplier 2; callers can supply their own zone definitions.

For every completed cycle, the study reports DOFs, elements, solver diagnostics, force balance, free-DOF residual, the hybrid recovery indicator, independent fixed-location Kirsch hoop-stress RMS error, and the SPR-only energy effectivity diagnostic. A one-to-one greedy post-hoc pairing matches global and critical-zone rows by closest DOF count. Each pair reports the fractional DOF gap and relative change in independent stress error. This exposes the remaining budget mismatch rather than labelling approximate pairs as exactly equal-budget.

The comparison does **not** match runtime or memory, and a nearest-DOF pair can have different refinement histories and spatial distributions. It is a within-Kirsch-family experiment; its findings cannot be generalized to Inglis, L-shaped, interface or other benchmark families. Critical-zone weighting remains opt-in unless a broader set of independent tests demonstrates robust benefit.

The new test uses a sparse IC(0)-PCG backend for both strategies and checks pair integrity, finite response metrics and the explicit budget-gap reporting. It intentionally does not assert that either strategy wins.
