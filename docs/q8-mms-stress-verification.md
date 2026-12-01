# Q8 manufactured-solution stress verification

**Implementation:** `src/fem/benchmarks/q8-mms.ts`, `src/fem/benchmarks/q8-mms.test.ts`  
**Regular-grid status:** five-level numerical evidence completed for plane stress and plane strain at commit `f851b83a3de07fd8db84cfb1153b755b32db3e9a`; see [workflow run 46730892168](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46730892168).  
**Distorted-grid status:** six-level evidence with fixed-amplitude bilinear-angular distortion and nonzero constant body force completed at commit `2a1a0a0de58d0b8b7f467573c4684e63b403424e`; see [workflow run 46739065811](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46739065811).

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
