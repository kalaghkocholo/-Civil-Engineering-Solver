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
