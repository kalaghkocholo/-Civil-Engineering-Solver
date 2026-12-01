# Q8 manufactured-solution stress verification

**Implementation:** `src/fem/benchmarks/q8-mms.ts`, `src/fem/benchmarks/q8-mms.test.ts`  
**Regular-grid status:** five-level numerical evidence completed for plane stress and plane strain at commit `f851b83a3de07fd8db84cfb1153b755b32db3e9a`; see [workflow run 46730892168](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46730892168).  
**Distorted-grid status:** six-level evidence with fixed-amplitude bilinear-angular distortion, nonzero constant body force and nodal-interpolation diagnostics completed at commit `3f1a6fff2d1cf97277d4f9c343c08eacdf208ee4`; see [workflow run 46739754270](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46739754270), artifact `15536709883`.  
**Affine-skew status:** five-level control completed at commit `900367212debb4c30fc5303756be245f8462b248`; see [workflow run 46740450632](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46740450632), artifact `15538551701`.  
**Stiffness quadrature status:** 3×3 versus 5×5 sensitivity completed at commit `e9ce48576d415704c4670c7f972d79fb60586040`; see [workflow run 46741159774](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46741159774), artifact `15537868219`.

## Purpose

The cantilever benchmark compares against a semi-analytical Airy/Saint-Venant far-field field. This MMS benchmark adds an independent exact two-dimensional elasticity solution so that the Q8 displacement-to-stress path can be checked without treating the cantilever approximation as an exact global solution.

## Manufactured solution

Let

```text
phi(x,y) = A * Re((x + i y)^5)
ux       = d(phi)/dx + B*x^2
uy       = d(phi)/dy + C*y^2
A        = 1e-7
B        = 0.25*A
C        = 0.35*A
```

The real part of a complex analytic polynomial is harmonic, so `laplacian(phi)=0`. The manufactured displacement adds a quadratic enrichment `[B*x^2,C*y^2]`, with `B=4A` and `C=4A`. The resulting constant body-force density is derived from the selected constitutive matrix: `bx=-2*B*D11`, `by=-2*C*D22`.

The displacement field is

```text
ux = A * (5*x^4 - 30*x^2*y^2 + 5*y^4) + B*x^2
uy = A * (-20*x^3*y + 20*x*y^3) + C*y^2
```

For plane stress, define `S = E*A/(1+nu)`. The exact stress is

```text
sigma_xx = S*(20*x^3 - 60*x*y^2) + 2*E*(B*x + nu*C*y)/(1-nu^2)
sigma_yy = -S*(20*x^3 - 60*x*y^2) + 2*E*(nu*B*x + C*y)/(1-nu^2)
tau_xy   = S*(-60*x^2*y + 20*y^3)
```

The exact displacement is prescribed on all four boundaries of the unit square. Interior nodes remain unknowns. The constant nonzero body force is applied elementwise; no edge tractions are applied. The model uses homogeneous isotropic material properties and is solved independently in plane stress and plane strain. The displayed closed-form stress expression is the plane-stress case; for both formulations, the implementation computes exact stress from the exact strain and the selected constitutive matrix.

## Error integration

The stress tensor error is integrated element-by-element, using the element's own Gauss points and physical Jacobian. This avoids integrating across discontinuous inter-element stress traces on an unrelated overlay partition. The 7×7 rule is the primary error norm; 3×3 is retained as a quadrature sensitivity diagnostic.

The tensor contraction is

```text
delta_sigma_xx^2 + delta_sigma_yy^2 + 2*delta_tau_xy^2
```

The study reports relative displacement L2, constitutive strain-energy and tensor stress L2 errors, quadrature sensitivity, observed pairwise orders for proportional refinement, equilibrium residuals, solver residual, free-DOF residual, minimum sampled Jacobian determinant and runtime.

## Default mesh sequence and limits

The default sequence is 4×4, 8×8, 12×12, 16×16 and 24×24 Q8 elements. The finest mesh has 1,825 nodes and 3,650 nodal DOFs, below the configured 8,000-DOF solver cap. The mesh family is proportionally refined.

A log-log least-squares fit is emitted as a descriptive trend only. It is not a GCI calculation or proof of an asymptotic regime. No numerical pass/fail conclusion is made until the workflow produces the data and the trend, quadrature sensitivity and equilibrium checks are reviewed.

## Reproduction

```bash
npx vitest run src/fem/benchmarks/q8-mms.test.ts --reporter=verbose --no-color
```

When `RUN_Q8_MMS_STRESS_EVIDENCE=1` is set, the opt-in test emits a line prefixed `Q8_MMS_STRESS_JSON`. The Q8 evidence workflow runs this test together with the cantilever stress evidence test and stores both JSON records and the combined execution log as a workflow artifact. The MMS test currently asserts finite errors, valid mapping, equilibrium and solver residuals; it does not assert a target convergence order before the numerical results have been inspected.

## Limitations

- This verifies the Q8 displacement-to-stress path for a manufactured smooth plane-stress field. It does not validate the cantilever loading model or experimental behaviour.
- The exact solution is polynomial and smooth; it does not exercise singularities, material interfaces, nearly incompressible locking or general distorted meshes. A separate fixed-amplitude bilinear-angular-checkerboard family is the first distorted-mesh extension; it is not evidence for curved-side or random-mesh robustness.
- The independent software cross-check and a justified nonuniform-grid GCI implementation remain future gates.


## Completed regular-grid numerical evidence

The five-level evidence artifact contains separate plane-stress and plane-strain JSON records. The observed log-log fits were approximately:

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement relative L2 | 3.003 | 3.004 |
| Constitutive strain-energy norm | 2.002 | 2.002 |
| Tensor stress relative L2 | 2.002 | 2.001 |

These are descriptive rates for this exact smooth manufactured field and regular mesh family. They are not universal Q8 rates, a GCI, or experimental validation. The 3×3 versus 7×7 norm comparison is quadrature sensitivity for the same computed solution, not a comparison of two stiffness formulations.


## Distorted-mesh evidence extension

The companion research and test specification is [Q8 distorted-mesh research and verification plan](q8-distorted-mesh-research-and-verification-plan.md). The first added family is a fixed-amplitude bilinear-angular checkerboard proxy with straight midside nodes and fixed physical boundaries. Its six-level evidence is emitted separately as `Q8_MMS_DISTORTED_JSON` and extracted to `q8-mms-distorted-stress.json`. This study is deliberately kept separate from the regular-grid JSON and its convergence fit.


## Strengthened nonzero-body-force distorted-grid evidence

The current manufactured field uses `B=C=4A), with `A=1e-7`. The six-level fit results for the bilinear-angular-checkerboard family are:

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement relative L2 | 2.7380 | 2.7403 |
| Constitutive strain-energy norm | 1.6205 | 1.6175 |
| Tensor stress relative L2 | 1.6150 | 1.6070 |

The exact constant body-force densities recorded in the artifact are `(-175824.18, -175824.18)` for plane stress and `(-215384.62, -215384.62)` for plane strain, in the model's consistent force-per-volume units. All error sequences were monotone; the minimum scaled Jacobian was 0.8824, the maximum sampled mapping-Jacobian condition number was 1.6667, and no poor elements were flagged. Force balance and solver residuals remained small. These are descriptive fits, not proof of the asymptotic order.


## Nodal interpolation versus Galerkin FEM error

The same exact field is sampled at the Q8 nodes and reconstructed with the Q8 shape functions. This nodal interpolant is evaluated independently at 7×7 Gauss points and compared with the exact field. The Galerkin FEM solution and nodal interpolant therefore have separate displacement, strain-energy and tensor-stress errors and separate log-log fits.

| Nodal-interpolant metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement L2 fitted order | 2.2340 | 2.2340 |
| Strain-energy fitted order | 1.3065 | 1.3065 |
| Tensor stress fitted order | 1.3065 | 1.3065 |

For the final 24×24 to 32×32 refinement, nodal-interpolant energy/stress pairwise order was approximately 1.016, while Galerkin FEM energy/stress pairwise orders were approximately 1.329/1.301 (plane stress) and 1.315/1.268 (plane strain). The FEM errors were smaller than the nodal-interpolant errors; this is possible because nodal interpolation is not the best approximation in the energy norm. FEM/interpolant ratios are diagnostic only and are not Céa constants or certified effectivity indices.


## Affine-skew control evidence

The affine-skew family uses `x'=x+0.25y`, `y'=y`. Five-level fitted orders:

| Metric | Plane stress | Plane strain |
|---|---:|---:|
| Displacement L2 | 3.0014 | 3.0020 |
| Strain-energy norm | 2.0006 | 2.0004 |
| Tensor stress L2 | 2.0002 | 1.9997 |
| Nodal-interpolant strain-energy | 2.0069 | 2.0065 |

The error sequences were monotone. Minimum scaled Jacobian was 0.9701, maximum mapping-Jacobian condition number was 1.2832, and no poor elements were flagged. The affine control retains the regular-grid orders, supporting the distinction between affine skew and non-affine angular distortion.


## Stiffness quadrature sensitivity

On identical fixed-amplitude bilinear-angular meshes (8×8, 16×16 and 24×24), the maximum relative difference between 3×3 and 5×5 stiffness solutions was 0.01624% for displacement L2, 0.0001222% for strain-energy norm and 0.004521% for tensor stress L2. This limited study supports numerical similarity for the tested smooth linear-elastic MMS and `delta_x=delta_y=0.20`; it does not establish universal sufficiency of 3×3 integration.


## Controlled-random corner-distortion evidence

Seeded random family: seed `20261202`, per-coordinate corner offsets bounded by `±0.06h`, fixed square boundary, straight midsides, five levels from 4×4 to 24×24. Evidence: commit `40ac4a39aa5ee8e727cf9850036b558deaadca1a`, [workflow run 46742584541](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46742584541), artifact `15538482470`.

| Fitted order | Plane stress | Plane strain |
|---|---:|---:|
| FEM displacement L2 | 2.9695 | 2.9678 |
| FEM strain-energy | 1.9788 | 1.9790 |
| FEM tensor stress L2 | 1.9790 | 1.9796 |
| Nodal-interpolant displacement L2 | 2.9616 | 2.9616 |
| Nodal-interpolant strain-energy | 1.9732 | 1.9726 |
| Nodal-interpolant tensor stress L2 | 1.9720 | 1.9711 |

All errors decreased monotonically. Minimum scaled Jacobian was 0.9706, maximum mapping-Jacobian condition number 1.2783, poor-element count zero, and all mappings were valid. The maximum solver relative residual was 1.72e-15. These results apply to this one deterministic seed and mild amplitude only; they are not a statistical characterization of random meshes.
