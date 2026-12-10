# Q4/Q8 Cook membrane comparison and common-point stress evidence — 2026-11-30

> **Correction 2026-12-10:** The EAS5 values and rankings in the historical sections below predate the engineering-shear transformation correction in commit cd51dd1701f81f0d6973c3c07368dcc3b0b342a2. They are retained for audit history only. The post-correction section at the end of this file is the current EAS5 evidence.

**Repository:** kalaghkocholo/-Civil-Engineering-Solver  
**Branch:** main  
**Initial 25-point numerical evidence:** commit `d68ed92fe1ec504bfb748ee0314b1d1a6aa73063`, [run 46354443984](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46354443984) — success  
**Whole-domain integration, refined Q8 reference and quadrature sensitivity:** [run 46356633403](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403) — success  
**Latest numerical artifact:** [q4-q8-cook-membrane-1b9e4c22f741bd5a9b42a2833593fbcff0de16f8](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403/artifacts/15348538265)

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

Stress is not compared by matching unlike Gauss-point clouds. Each formulation evaluates its own compatible, hybrid or enhanced stress field at the same 25 interior physical points. The points form a 5×5 tensor grid in parent coordinates:

\[
\xi,\eta \in \{0.17,\ 0.33,\ 0.51,\ 0.69,\ 0.85\}.
\]

The physical mapping is:

\[
x=48\xi,\qquad y=44\xi+44\eta-28\xi\eta.
\]

All points are strictly inside the trapezoid and avoid its loaded corners and clamped edge. Q4 standard uses direct compatible displacement-strain recovery; Pian–Sumihara uses its condensed assumed-stress field; EAS5 includes the recovered enhanced strain parameters; Q8 uses its isoparametric displacement field. No nodal stress smoothing or Gauss-point extrapolation is used for these samples.

The finest Q8 solution (18×14, 1,642 nodal DOFs) is used as a **numerical comparison reference only**. It is not an exact 2D elasticity solution, an analytical stress field, or a certified error bound.

### Relative stress-tensor difference to the finest Q8 reference

The metric is the combined 25-sample tensor norm:
\[
e_\sigma =
\sqrt{
\frac{\sum_p[(\Delta\sigma_{xx})^2+(\Delta\sigma_{yy})^2+2(\Delta\tau_{xy})^2]}
{\sum_p[\sigma_{xx,ref}^2+\sigma_{yy,ref}^2+2\tau_{xy,ref}^2]}
}.
\]

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 59.425% | 22.967% | 25.418% | 18.980% |
| 2 | 34.427% | 9.312% | 16.789% | 6.469% |
| 3 | 24.666% | 7.920% | 9.799% | 3.090% |
| 4 | 8.017% | 2.008% | 2.515% | 0.000% |

### Relative von Mises difference to the finest Q8 reference

| Pair | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 30.708% | 15.742% | 14.454% | 10.489% |
| 2 | 17.441% | 6.236% | 10.008% | 4.211% |
| 3 | 9.758% | 4.100% | 5.408% | 0.822% |
| 4 | 3.766% | 1.277% | 1.620% | 0.000% |

The expanded 25-point grid changes the relative Q4 ranking compared with the earlier three-point pilot: at the finest level, Pian–Sumihara is closer than EAS5 to the finest Q8 reference in both the tensor norm (2.008% versus 2.515%) and von Mises norm (1.277% versus 1.620%). EAS5 remains more accurate for the midpoint displacement QoI. This is a concrete demonstration that element ranking depends on the QoI and sampling definition.

### Change between adjacent refinement levels

The following is the relative tensor-norm change across the 25 fixed samples between one mesh level and the next for the same formulation. It is a refinement-sensitivity diagnostic, not an error estimate:

| Transition | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| Pair 1 → 2 | 63.366% | 26.110% | 32.293% | 19.593% |
| Pair 2 → 3 | 33.255% | 9.836% | 13.393% | 7.029% |
| Pair 3 → 4 | 28.524% | 9.454% | 11.282% | 3.090% |

For this 25-point diagnostic, the adjacent-level sampled tensor change decreases at every transition for all four formulations. This supports improved sampled-field stability with refinement, but does not prove full-field convergence or provide a certified stress error bound.

## Whole-domain integrated stress norms

The 25-point diagnostic is retained for transparent pointwise inspection, but it is no longer the only stress comparison. The study now also computes area-weighted whole-domain differences against the finest Q8 numerical reference.

For each candidate/reference pair, the integration partition is the exact overlay of both structured meshes: the union of their \(\xi\)- and \(\eta\)-mesh breakpoints. This prevents an integration cell from crossing an element boundary in either field. A 4×4 Gauss rule is applied on every overlay rectangle. Both stress fields are evaluated at the same physical quadrature locations through their own element interpolation/recovery. The bilinear geometry Jacobian and thickness are included:
\[
\det J = 48(44-28\xi), \qquad t=1.
\]

The relative tensor (L_2) difference is:
\[
e_{L_2}=\sqrt{\frac{\int_\Omega[(\Delta\sigma_{xx})^2+(\Delta\sigma_{yy})^2+2(\Delta\tau_{xy})^2]\,dA}
{\int_\Omega[\sigma_{xx,ref}^2+\sigma_{yy,ref}^2+2\tau_{xy,ref}^2]\,dA}}.
\]

A second comparison uses the plane-stress compliance-weighted energy norm:
\[
e_E=\sqrt{\frac{\int_\Omega\Delta\boldsymbol\sigma^T\mathbf S\Delta\boldsymbol\sigma\,dA}
{\int_\Omega\boldsymbol\sigma_{ref}^T\mathbf S\boldsymbol\sigma_{ref}\,dA}},
\quad
\mathbf S=\frac{1}{E}
\begin{bmatrix}
1&-\nu&0\
-\nu&1&0\
0&0&2(1+\nu)
\end{bmatrix}.
\]

The artifact records both integrated errors to the finest Q8 reference and integrated changes between adjacent refinement levels for every formulation. The latest numerical run is dedicated workflow [46356106308](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356106308), artifact [15348347670](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356106308/artifacts/15348347670), on commit `da1fabffdeec38ae148de940921e2a8a7cdaebf6`. Full CI run [46356106312](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356106312) also passed.

### Integrated tensor L2 difference to finest Q8 reference

Percent; columns are standard Q4, Pian–Sumihara Q4, EAS5 Q4, Q8.

| Matched level | Q4/Q8 nodal DOF | Standard | Pian–Sumihara | EAS5 | Q8 |
|---|---:|---:|---:|---:|---:|
| 1 | 40 / 42 | 56.71 | 22.33 | 25.52 | 23.38 |
| 2 | 126 / 130 | 30.24 | 11.42 | 14.31 | 10.97 |
| 3 | 338 / 346 | 20.06 | 7.97 | 9.11 | 6.14 |
| 4 | 1682 / 1642 | 8.99 | **4.16** | 4.73 | 0.00 |

### Integrated plane-stress energy difference to finest Q8 reference

| Matched level | Standard | Pian–Sumihara | EAS5 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 57.38% | 22.25% | 24.97% | 23.38% |
| 2 | 30.11% | 11.42% | 13.95% | 10.96% |
| 3 | 19.82% | 7.93% | 8.92% | 6.04% |
| 4 | 8.84% | **4.18%** | 4.70% | 0.00% |

The integrated error to the numerical reference decreases at each matched refinement level for every formulation. Adjacent-level integrated L2 changes also decrease monotonically:
- Standard Q4: 59.20%, 30.80%, 21.19%.
- Pian–Sumihara Q4: 21.80%, 10.56%, 7.94%.
- EAS5 Q4: 26.04%, 12.95%, 9.13%.
- Q8: 21.18%, 9.41%, 6.14%.

At the finest pair, Pian–Sumihara is closer to the finest Q8 stress field than EAS5 in the integrated tensor L2 metric (4.16% vs 4.73%) and energy metric (4.18% vs 4.70%). EAS5 remains closer on the midpoint displacement QoI (0.034% vs 0.129%). This is a direct example of ranking depending on the selected quantity of interest; it is not evidence of a universal winner.

### Reference-mesh sensitivity check

To test whether the original 18×14 Q8 reference was itself too coarse, a second, finer isoparametric Q8 solution was added at 24×20:
- original Q8 reference: 1,642 nodal DOF;
- refined Q8 reference: 3,058 nodal DOF (below the 4,000 nodal-DOF benchmark cap);
- integrated difference between the two Q8 stress fields: **2.419% tensor L2** and **2.301% plane-stress energy norm**.

The refined-reference errors are:

| Matched level | Standard Q4 | Pian–Sumihara Q4 | EAS5 Q4 | Q8 at that level |
|---|---:|---:|---:|---:|
| 1 — tensor L2 | 56.74% | 22.32% | 25.48% | 23.46% |
| 2 — tensor L2 | 30.30% | 11.43% | 14.27% | 11.16% |
| 3 — tensor L2 | 20.17% | 8.06% | 9.13% | 6.49% |
| 4 — tensor L2 | 9.00% | **4.04%** | 4.63% | 2.42% |
| 1 — energy | 57.42% | 22.27% | 24.95% | 23.48% |
| 2 — energy | 30.19% | 11.47% | 13.94% | 11.19% |
| 3 — energy | 19.94% | 8.03% | 8.95% | 6.45% |
| 4 — energy | 8.87% | **4.09%** | 4.61% | 2.30% |

The method ranking among the Q4 formulations is unchanged: Pian–Sumihara has the smaller integrated stress difference at the finest Q4 level, while EAS5 has the smaller midpoint displacement error. The original Q8 reference does move by about 2.3–2.4% when refined, so it should not be described as an asymptotically exact stress field. This is a reference-sensitivity check, not a Richardson extrapolation or certified bound.

### Quadrature-order sensitivity

The overlay integration was independently repeated with 3×3, 4×4 and 5×5 Gauss rules for every candidate against the refined Q8 reference. Across all 16 candidate fields, the maximum relative changes were:
- 3×3 versus 4×4: tensor L2 **2.39×10⁻⁶**, energy norm **2.14×10⁻⁶**;
- 4×4 versus 5×5: tensor L2 **5.71×10⁻¹⁰**, energy norm **5.09×10⁻¹⁰**.

This indicates that the reported 4×4 overlay integral is numerically stable with respect to the tested quadrature-order increase for these particular meshes and fields. It does not remove the finite-reference discretization error or establish exact stress accuracy.

The refined Q8 reference solver health was also recorded: 3,058 nodal DOF, 2,976 solver DOF, linear relative residual 1.27×10⁻¹¹, relative force balance 8.51×10⁻¹³ and relative moment balance 2.20×10⁻¹³. The latest quadrature-sensitivity evidence is [run 46356633403](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403), artifact [15348538265](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403/artifacts/15348538265).

Both Q8 fields remain finite numerical references, not exact solutions or certified bounds. These integral metrics reduce dependence on an arbitrarily selected point set, but remain sensitive to reference-mesh resolution and quadrature order; they are not presented as exact stress errors.

## Numerical health

Across all 16 solves:
- maximum relative force-balance residual: 1.10e-12;
- maximum relative moment-balance residual: 2.33e-13;
- maximum free-DOF residual: 1.17e-12;
- maximum linear-solver relative residual: 5.76e-12;
- maximum solved free-DOF dimension: 1,624.

Q4 uses sparse-direct Cholesky; Q8 uses its independent sparse-Cholesky path. All formulations share identical nodal DOFs within each Q4/Q8 mesh pair. Factor nonzeros are implementation-specific and are not treated as a hardware-independent memory comparison.

## Interpretation and limitations

1. This is one classical plane-stress benchmark. It includes 25 interior point diagnostics and a whole-domain integrated comparison, but neither is an exact stress-field error estimate.
2. The 23.9642 displacement value is a canonical benchmark target, not a full independent 2D reference solution.
3. The finest Q8 solution is a numerical comparison reference only. Because the reference is itself a finite-element solution, the reported differences are not exact errors or certified bounds.
4. The 25 samples do not establish boundary-layer accuracy, singularity behavior, or mesh-independent maximum stress.
5. Adjacent-level stress changes are diagnostics; no formal stress convergence order is claimed for these nonuniform mesh-pair ratios.
6. DOF gaps range from 2.31% to 4.76%. Runtime and peak memory are not benchmarked.
7. This evidence is numerical verification for this fixture, not experimental validation, code compliance, safety certification or design approval.
8. EAS5 remains opt-in; neither EAS5 nor Q8 is promoted as the universal default.

## Reproduction

\`\`\`bash
npx vitest run src/fem/benchmarks/q4-q8-cook-membrane.test.ts
\`\`\`

The dedicated GitHub Actions workflow stores the JSON numerical record and raw Vitest log as a 90-day artifact.


## Post-correction EAS5 evidence — 2026-12-10

The EAS5 enhanced-strain Voigt transformation was corrected in commit cd51dd1701f81f0d6973c3c07368dcc3b0b342a2. The tensor relation is now converted consistently to engineering shear, matching the compatible Q4 B matrix and the constitutive matrix. The Cook/Q8 study was rerun on the corrected code:

- Workflow: [48449119092](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48449119092)
- Artifact: [16354739575](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48449119092/artifacts/16354739575)
- Commit under test: cd51dd1701f81f0d6973c3c07368dcc3b0b342a2
- Result: success.

### Corrected displacement comparison

Relative absolute error in loaded-edge midpoint displacement against 23.9642:

| Pair | Standard Q4 | Pian–Sumihara Q4 | Corrected EAS5 Q4 | Q8 |
|---|---:|---:|---:|---:|
| 1 | 32.598% | 6.840% | 6.883% | 5.201% |
| 2 | 8.850% | 1.138% | 1.140% | 1.068% |
| 3 | 3.794% | 0.5575% | 0.5577% | 0.414% |
| 4 | 0.7845% | 0.128895% | 0.128903% | 0.1221% |

At the finest pair, Pian–Sumihara and corrected EAS5 differ in midpoint displacement error by less than 0.00001 percentage point. The earlier apparent EAS5 advantage (0.034%) is not reproducible after the engineering-shear correction and must not be used.

### Corrected whole-domain stress differences to refined Q8

Percent; the Q8 reference is the 24×20 mesh. These remain numerical comparisons to a finite-element reference, not exact stress errors.

| Pair | Standard Q4 tensor L2 | Pian–Sumihara tensor L2 | Corrected EAS5 tensor L2 | Q8 at that level |
|---|---:|---:|---:|---:|
| 1 | 56.740% | 22.324% | 22.716% | 23.46% |
| 2 | 30.301% | 11.429% | 11.458% | 11.16% |
| 3 | 20.170% | 8.061% | 8.070% | 6.49% |
| 4 | 9.000% | 4.0435% | 4.0438% | 2.419% |

| Pair | Standard Q4 energy | Pian–Sumihara energy | Corrected EAS5 energy | Q8 at that level |
|---|---:|---:|---:|---:|
| 1 | 57.415% | 22.266% | 22.609% | 23.48% |
| 2 | 30.188% | 11.466% | 11.480% | 11.19% |
| 3 | 19.938% | 8.027% | 8.031% | 6.45% |
| 4 | 8.869% | 4.0856% | 4.0853% | 2.301% |

### Updated interpretation

1. Corrected EAS5 and Pian–Sumihara are nearly coincident for Cook midpoint displacement over all four matched-DOF pairs.
2. Pian–Sumihara is marginally closer to the refined Q8 reference in tensor L2 at the finest Q4 pair (4.0435% vs 4.0438%); energy differences are effectively tied at displayed precision.
3. No universal winner is established. The prior large EAS5 displacement advantage was an artifact of the pre-correction shear transformation.
4. The standard Q4 baseline and Q8 results are unchanged by this EAS5-only correction.
5. The 30-degree frame-invariance unit test was added separately; its CI result is tracked in the general CI run after the test-placement correction.

Until the corrected EAS5 element-level independent reference and refreshed locking/cantilever evidence are complete, EAS5 remains experimental and opt-in.
