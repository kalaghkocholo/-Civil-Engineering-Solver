# Q8 manufactured-solution verification (MMS)

**Implementation:** `src/fem/benchmarks/q8-mms.ts`, `src/fem/benchmarks/q8-mms.test.ts`  
**Automation:** `.github/workflows/q8-cantilever-stress-evidence.yml`  
**Purpose:** independent verification of the Q8 plane-stress displacement/stress implementation against an exact smooth elasticity field.

## Manufactured field

Let

`\u03c6(x,y)=A Re((x+i y)^5)=A(x^5-10x^3y^2+5xy^4)`

and prescribe the displacement as its gradient:

`u_x=A(5x^4-30x^2y^2+5y^4)`

`u_y=A(-20x^3y+20xy^3)`

The potential is harmonic, so `\u0394\u03c6=0`. For homogeneous isotropic linear elasticity, `u=grad(\u03c6)` satisfies the homogeneous Navier equilibrium equation. The manufactured body force is therefore zero. Exact displacement is prescribed on all four boundaries; interior degrees of freedom are solved by the FEM model.

For plane stress, with `scale=E A/(1+\u03bd)`, the exact stress field is:

`\u03c3_xx=scale(20x^3-60xy^2)`

`\u03c3_yy=-\u03c3_xx`

`\u03c4_xy=scale(-60x^2y+20y^3)`

The implementation uses A=1e-7, E=200 GPa, nu=0.3, thickness=0.1 and a unit square domain. The amplitude keeps the displacements and stresses in a numerically useful range; it does not change the linear verification problem.

## Numerical integration and error

Stress error is integrated element-by-element using each element's own Gauss points and Jacobian. This avoids evaluating a discontinuous inter-element stress field through an arbitrary first-containing-element overlay. The 5×5 rule is the primary error norm; 3×3 is retained as a quadrature sensitivity diagnostic.

The tensor contraction is:

`(\u0394\u03c3_xx)^2+(\u0394\u03c3_yy)^2+2(\u0394\u03c4_xy)^2`

The relative stress L2 error is the square root of the integrated tensor error divided by the integrated exact tensor norm. It is not replaced by a von Mises-only measure.

## Mesh sequence and evidence

The default five-level sequence is 4×4, 8×8, 12×12, 16×16 and 24×24 Q8 elements. The solver uses 3×3 element stiffness integration; stress error is evaluated independently with 3×3 and 5×5 rules. Each row records:

- mesh dimensions, node/element counts and nodal/solver DOFs;
- relative tensor stress errors for both error-integration rules and their difference;
- pairwise observed stress order (only for proportional refinement);
- force and moment balance, solver relative residual and free-DOF residual;
- maximum inverse-mapping residual, minimum sampled Jacobian determinant and elapsed solve time.

A multi-level log-log fit is descriptive. It does not certify asymptotic convergence or provide a GCI by itself. The sequence is intended to expose the actual numerical trend; no universal acceptance threshold is hard-coded.

## Reproduction

From the repository root:

```bash
RUN_Q8_MMS_STRESS_EVIDENCE=1 npx vitest run src/fem/benchmarks/q8-mms.test.ts --reporter=verbose --no-color
```

The opt-in test emits a line prefixed `Q8_MMS_STRESS_JSON`. The dedicated GitHub Actions workflow runs it alongside the six-level cantilever stress study, extracts the JSON and retains the complete log and evidence files as a 90-day artifact.

## Scope and limitations

- This is a verification test for the implemented Q8 plane-stress equations and stress recovery under a smooth manufactured field; it is not experimental validation.
- Exact Dirichlet data are applied on the entire boundary. This isolates the interior approximation from uncertain physical boundary loading.
- The field is polynomial and smooth; it does not test singular stress fields, contact, plasticity, curved geometry or distorted-element robustness.
- The 5×5 integration rule is the reported primary norm. The 3×3 comparison measures sensitivity; neither is assumed exact without numerical quadrature evidence.
- Passing this MMS does not establish that the separate cantilever's approximate Airy/Saint-Venant reference is an exact global solution.
