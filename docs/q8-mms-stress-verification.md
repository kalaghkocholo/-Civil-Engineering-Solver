# Q8 manufactured-solution stress verification

**Implementation:** `src/fem/benchmarks/q8-mms.ts`, `src/fem/benchmarks/q8-mms.test.ts`  
**Status:** implementation and automated assertions committed; numerical execution evidence is pending CI availability.

## Purpose

The cantilever benchmark compares against a semi-analytical Airy/Saint-Venant far-field field. This MMS benchmark adds an independent exact two-dimensional elasticity solution so that the Q8 displacement-to-stress path can be checked without treating the cantilever approximation as an exact global solution.

## Manufactured solution

Let

```text
phi(x,y) = A * Re((x + i y)^5)
u(x,y)   = grad(phi)
A        = 1e-7
```

The real part of a complex analytic polynomial is harmonic, so `laplacian(phi)=0`. For homogeneous isotropic linear elasticity, `u=grad(phi)` satisfies the homogeneous Navier equilibrium equations; the exact body-force density is zero.

The displacement field is

```text
ux = A * (5*x^4 - 30*x^2*y^2 + 5*y^4)
uy = A * (-20*x^3*y + 20*x*y^3)
```

For plane stress, define `S = E*A/(1+nu)`. The exact stress is

```text
sigma_xx = S * (20*x^3 - 60*x*y^2)
sigma_yy = -sigma_xx
tau_xy   = S * (-60*x^2*y + 20*y^3)
```

The exact displacement is prescribed on all four boundaries of the unit square. Interior nodes remain unknowns. No body forces or edge tractions are applied. The model uses homogeneous isotropic material properties and the plane-stress formulation.

## Error integration

The stress tensor error is integrated element-by-element, using the element's own Gauss points and physical Jacobian. This avoids integrating across discontinuous inter-element stress traces on an unrelated overlay partition. The 5×5 rule is the primary error norm; 3×3 is retained as a quadrature sensitivity diagnostic.

The tensor contraction is

```text
delta_sigma_xx^2 + delta_sigma_yy^2 + 2*delta_tau_xy^2
```

The study reports relative tensor L2 stress error, quadrature sensitivity, observed pairwise stress order for proportional refinement, equilibrium residuals, solver residual, free-DOF residual, inverse-map residual, minimum sampled Jacobian determinant and runtime.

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
- The exact solution is polynomial and smooth; it does not exercise singularities, material interfaces, nearly incompressible locking or distorted meshes.
- The independent software cross-check and a justified nonuniform-grid GCI implementation remain future gates.
