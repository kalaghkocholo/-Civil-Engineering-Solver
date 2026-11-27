# Numerical method and verification policy

## Current solver scope

The current production code in `src/solver.ts` is a small-model, 2D pin-jointed truss solver for linear, static, small-displacement, isotropic linear elasticity. It uses the direct stiffness method and a dense Gaussian-elimination backend with scaled partial pivoting.

This implementation is a development and verification kernel. It is not yet a general FEM engine and must not be used as the sole basis for safety-critical design decisions.

## Code architecture

- `src/domain/model.ts` defines canonical model entities and SI/domain-level types. It contains no numerical algorithms.
- `src/solver.ts` consumes the domain model and owns the current truss assembly, linear-system solution and response recovery.
- `src/project.ts` owns the persisted CESPROJ document contract and validates external data at import/serialization boundaries.
- UI components consume domain types; they should not become the source of engineering formulas.

This is the first explicit separation of domain data, persistence, numerical analysis and presentation. Future element families should extend the domain through typed entities and analysis definitions rather than adding unrelated fields to the current truss kernel.

## Governing formulation

Each node has two global translational degrees of freedom, (u_x) and (u_y). For a straight truss member with length (L), direction cosines (c=\Delta x/L), (s=\Delta y/L), Young's modulus (E), and area (A), the global element stiffness is

`k_e = (EA/L) [[c², cs, -c², -cs], [cs, s², -cs, -s²], [-c², -cs, c², cs], [-cs, -s², cs, s²]]`.

Element matrices are assembled into the global stiffness matrix. Prescribed zero-displacement degrees of freedom are eliminated, and the reduced system is solved:

`K_ff u_f = F_f`.

Member axial extension is recovered by projection onto the member axis. Axial force and normal stress are `N = EA/L · delta` and `sigma = N/A`.

Support reactions are recovered from the unmodified global equilibrium residual `R = K u - F`.

## Units and assumptions

- Coordinates: m
- Young's modulus: Pa
- Cross-sectional area: m²
- Nodal forces: N
- Displacements: m
- Member axial force: N
- Member normal stress: Pa
- Small displacements and rotations
- Linear elastic, constant E and A per member
- Pin joints; members carry axial force only
- No self-weight unless explicitly represented as nodal loads
- No thermal strain, prestress, geometric nonlinearity, material nonlinearity, dynamics, buckling or contact

## Numerical checks

The solver validates IDs, finite coordinates and loads, positive finite material/section parameters, member references, nonzero member lengths, and singular/ill-conditioned reduced systems. It reports:
- free-DOF residual norm
- global force-balance residual from applied loads plus support reactions

These checks are necessary but not sufficient for engineering validation. A small residual does not prove that the model, boundary conditions, idealization or discretization are physically correct.

## Verification roadmap

1. Axial bar analytical solution — displacement, stress, force and reaction.
2. Inclined/vertical bar analytical cases and sign conventions.
3. Truss patch and multi-member equilibrium benchmarks.
4. Independent comparison against a trusted reference solver.
5. Plane-stress constant-strain triangle patch test.
6. Plane-stress plate with a central hole, mesh refinement and comparison with Kirsch's solution away from finite boundaries.
7. Sparse matrix backend and scale/performance tests.

Every new element formulation must have its own analytical tests and documented integration/interpolation assumptions before being exposed as a general capability.

## Known numerical limitation

The current implementation explicitly caps the model at 300 total translational DOFs (150 nodes) before allocating the dense global matrix. This is a protective limit, not a statement that all models below that size are numerically well-conditioned. The dense solver scales poorly with model size and uses a pivot-ratio threshold as a practical singularity/conditioning guard. It does not estimate a formal matrix condition number. Larger models require sparse storage and a suitable direct or iterative solver with preconditioning.


## Experimental plane-stress CST kernel

The separate module `src/fem/plane-stress-cst.ts` implements a three-node constant-strain triangle for isotropic linear-elastic plane stress. It is deliberately isolated from the truss kernel.

For a triangle with signed double area `2A_s`, the constant strain-displacement matrix is

`B = 1/(2A_s) [[b1,0,b2,0,b3,0],[0,c1,0,c2,0,c3],[c1,b1,c2,b2,c3,b3]]`

where `b_i = y_j-y_k` and `c_i = x_k-x_j` under cyclic node indexing. The plane-stress constitutive matrix is

`D = E/(1-nu²) [[1,nu,0],[nu,1,0],[0,0,(1-nu)/2]]`

and the element stiffness is `k_e = t A B^T D B`, with positive physical area `A=|A_s|`. The signed area in B preserves correct derivatives for either clockwise or counter-clockwise node ordering.

The module assembles a dense global stiffness matrix, applies prescribed in-plane displacements by elimination, solves the free-DOF system, recovers constant element strain/stress and plane-stress von Mises stress, and reports support reactions and equilibrium residuals. The dense CST implementation is capped at 300 global DOFs.

### Verification currently included

- Unit right-triangle B-matrix coefficient check.
- Element stiffness symmetry and zero response to rigid translations.
- Degenerate triangle and invalid material rejection.
- Four-triangle constant-strain patch test with an affine displacement field and an interior free node.
- Analytical stress recovery from the plane-stress constitutive matrix.
- Rigid-body mode/singular-system detection.

### Explicit limitations

This is a first-order CST formulation: strain and stress are constant within each element. It does not yet provide mesh generation, plane strain, axisymmetric or 3D elements, stress averaging/extrapolation, adaptive refinement, sparse storage, nonlinear behavior, or a user-facing continuum workflow. The kernel must pass CI and further independent benchmark comparison before being treated as a verified engineering feature. A patch test verifies consistency for a constant-strain field; it does not by itself establish accuracy for general stress gradients or design use.
