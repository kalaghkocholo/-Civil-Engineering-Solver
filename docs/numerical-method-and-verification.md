# Numerical method and verification policy

## Current solver scope

The truss kernel in `src/solver.ts` is a small-model, 2D pin-jointed solver for linear, static, small-displacement, isotropic linear elasticity. A separate experimental CST continuum kernel supports 2D plane stress and plane strain. It uses the direct stiffness method and a dense Gaussian-elimination backend with scaled partial pivoting.

This implementation is a development and verification kernel. It is not yet a general FEM engine and must not be used as the sole basis for safety-critical design decisions.

## Code architecture

- `src/domain/model.ts` defines canonical model entities and SI/domain-level types. It contains no numerical algorithms.
- `src/solver.ts` consumes the domain model and owns the current truss assembly, linear-system solution and response recovery.
- `src/project.ts` owns the persisted CESPROJ document contract and validates external data at import/serialization boundaries.
- UI components consume domain types; they should not become the source of engineering formulas.

This is the first explicit separation of domain data, persistence, numerical analysis and presentation. Additional element families extend the domain through typed entities and analysis definitions rather than adding unrelated fields to the truss kernel.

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
5. Plane-stress and plane-strain CST constant-strain patch tests.
6. Plane-stress plate with a central hole, common-point mesh refinement and comparison with Kirsch's solution away from finite boundaries.
7. Sparse matrix backend and scale/performance tests.

Every new element formulation must have its own analytical tests and documented integration/interpolation assumptions before being exposed as a general capability.

## Known numerical limitation

The truss and dense continuum implementations impose protective limits before allocating dense global matrices (300 translational DOFs). The continuum also has an experimental sparse Jacobi-PCG path with a 10,000-DOF guard; this is not a performance guarantee. This is a protective limit, not a statement that all models below that size are numerically well-conditioned. The dense solver scales poorly with model size and uses a pivot-ratio threshold as a practical singularity/conditioning guard. It does not estimate a formal matrix condition number. Larger models require sparse storage and a suitable direct or iterative solver with preconditioning.


## Experimental CST continuum kernels: plane stress and plane strain

The separate module `src/fem/plane-stress-cst.ts` implements a three-node constant-strain triangle for isotropic linear-elastic plane stress and plane strain. The formulation is selected explicitly and is deliberately isolated from the truss kernel.

For a triangle with signed double area `2A_s`, the constant strain-displacement matrix is

`B = 1/(2A_s) [[b1,0,b2,0,b3,0],[0,c1,0,c2,0,c3],[c1,b1,c2,b2,c3,b3]]`

where `b_i = y_j-y_k` and `c_i = x_k-x_j` under cyclic node indexing. For plane stress, the constitutive matrix is

`D = E/(1-nu²) [[1,nu,0],[nu,1,0],[0,0,(1-nu)/2]]`

and the element stiffness is `k_e = t A B^T D B`, with positive physical area `A=|A_s|`. The signed area in B preserves correct derivatives for either clockwise or counter-clockwise node ordering.

The module assembles a dense global stiffness matrix, applies prescribed in-plane displacements by elimination, solves the free-DOF system, recovers constant element strain/stress and formulation-appropriate stress. For plane strain, the constitutive matrix is

`D = E/((1+nu)(1-2nu)) [[1-nu,nu,0],[nu,1-nu,0],[0,0,(1-2nu)/2]]`.

Plane strain recovers the out-of-plane normal stress `sigma_z = nu (sigma_x + sigma_y)`; its von Mises stress includes all three normal stresses and the in-plane shear stress. Both formulations report support reactions and equilibrium residuals. The dense CST implementation is capped at 300 global DOFs.

### Verification currently included

- Unit right-triangle B-matrix coefficient check.
- Element stiffness symmetry and zero response to rigid translations.
- Degenerate triangle and invalid material rejection.
- Four-triangle constant-strain patch test with an affine displacement field and an interior free node.
- Analytical stress recovery from the plane-stress constitutive matrix.
- Rigid-body mode/singular-system detection.

### Explicit limitations

This is a first-order CST formulation: strain and stress are constant within each element. Both plane-stress and plane-strain constitutive matrices have analytical patch tests. The application exposes both formulations in the continuum workspace and stores them as separate CESPROJ schema versions (v2 and v3). Axisymmetric or 3D elements, stress averaging/extrapolation, adaptive refinement, nonlinear behavior and general-purpose automatic meshing are not implemented. A patch test verifies consistency for a constant-strain field; it does not by itself establish accuracy for general stress gradients or design use.


## Experimental Q4 continuum kernel: plane stress and plane strain

The separate module `src/fem/q4-element.ts` defines a four-node bilinear isoparametric quadrilateral. The global analysis path is implemented in `src/fem/plane-stress-q4.ts` and is exposed through a dedicated Q4 workspace and a Web Worker task. The element uses the parent square `(xi, eta) in [-1,1]²`, bilinear shape functions, and full 2×2 Gauss integration.

For node order (1,2,3,4) counter-clockwise, the shape functions are

`N1=(1-xi)(1-eta)/4`, `N2=(1+xi)(1-eta)/4`,
`N3=(1+xi)(1+eta)/4`, `N4=(1-xi)(1+eta)/4`.

The isoparametric mapping gives the Jacobian `J = d(x,y)/d(xi,eta)`. Natural derivatives are transformed to physical derivatives using `grad_xy(N) = J^{-T} grad_parent(N)`. The 3×8 strain-displacement matrix contains the normal strains and engineering shear strain. The element stiffness is

`K_e = t ∫[-1,1]² Bᵀ D B det(J) dxi deta`,

evaluated at the four Gauss points with weights equal to one. The same plane-stress and plane-strain constitutive matrices as the CST kernel are used. The implementation checks positive Jacobian determinant at all four parent-square corners and at integration points; inverted, degenerate and folded mappings are rejected.

Q4 element stresses and strains are recovered separately at each Gauss point. Plane strain recovers `sigma_z = nu (sigma_x + sigma_y)` and includes it in the three-dimensional von Mises equivalent stress. The global Q4 solver assembles element matrices, applies prescribed displacements by elimination, recovers reactions from `K u - F`, and reports free-DOF residual and global force balance. Constant edge tractions are integrated consistently along straight Q4 edges; constant body-force density is integrated using the same 2×2 quadrature and Q4 shape functions.

### Q4 verification currently included

- Shape-function partition of unity and derivative completeness.
- Element stiffness symmetry and rigid-translation null response.
- Affine constant-strain recovery at all four Gauss points on rectangular and skewed affine elements.
- Global four-element Q4 patch test with an interior free node and prescribed affine boundary displacement.
- Plane-strain out-of-plane stress recovery.
- Consistent body-force resultant and fourth-edge traction equilibrium checks.
- Rejection of inverted, degenerate and folded element mappings.
- Q4 project schema v4 round-trip and connectivity/material/load validation.
- Structured Q4 rectangular mesh topology and area checks.

### Q4 mesh-quality diagnostics

The module `src/fem/q4-mesh-quality.ts` reports element area, minimum scaled Jacobian at the four Gauss points, edge-length aspect ratio and corner-angle range. A Q4 scaled Jacobian is computed as `det(J)/(|J_xi| |J_eta|)`; it is one for orthogonal parent directions and approaches zero as the mapping becomes locally degenerate. The current warning thresholds (scaled Jacobian below 0.2, aspect ratio above 10, or minimum corner angle below 15 degrees) are diagnostic heuristics only. They are not code-based acceptance criteria and do not establish interpolation accuracy or convergence.

### Q4 limitations

The dense Q4 solver uses direct elimination and is limited to 300 global DOFs. An experimental sparse Q4 backend is implemented in `src/fem/plane-stress-q4-sparse.ts`: it stores the global stiffness in row maps and uses preconditioned conjugate gradients (PCG), with a software guard of 10,000 DOFs. The default preconditioner is zero-fill incomplete Cholesky (IC(0)); its factorization is restricted to the existing lower-triangular sparsity pattern and applies forward/back substitution during each preconditioning step. If an unshifted factor is not sufficiently positive, the implementation retries with documented relative diagonal shifts up to 1e-2 and reports the selected shift; failure after those retries is explicit. Jacobi preconditioning remains selectable through the solver API for comparison or fallback. The Q4 workspace automatically selects dense solving through 300 DOFs and sparse PCG above that threshold, while allowing explicit backend selection. The sparse path supports plane stress/plane strain, nodal loads, constant edge tractions, constant body-force densities, prescribed displacements, reactions and four-point stress/strain recovery. It checks connected-component rigid-body restraints and rejects isolated nodes. Verification compares sparse and dense Q4 displacements, reactions and Gauss-point stresses on a patch; it also solves a 338-DOF affine patch above the dense limit, compares IC(0) against Jacobi and checks edge/body load resultants. These tests establish implementation consistency for the exercised cases, not production-scale performance or universal convergence. PCG requires an adequately restrained positive-definite system; IC(0) can still fail for difficult sparsity/orderings and its diagonal shift is a preconditioner stabilization, not a change to the physical stiffness matrix. Non-convergence is reported rather than silently accepted. The 10,000-DOF limit is a protective software bound, not a performance guarantee. The Q4 workspace still creates structured axis-aligned rectangular meshes and applies a uniform right-edge traction with a fixed left boundary; it is not a general geometry editor or arbitrary-boundary-condition preprocessor. Mixed CST/Q4 meshes, independent comparison against a trusted continuum/reference solver, rigorous 2D elasticity bending validation, energy-norm convergence studies and adaptive refinement remain future work. The current Timoshenko cantilever study is a diagnostic comparison only. Full integration-point output is preserved; the workspace's element colour is only the arithmetic mean of the four Gauss-point von Mises values and is a display summary, not a replacement for the individual integration-point table.

## Continuum post-processing and result interpretation

The continuum workspace exposes the following result fields through `src/fem/plane-stress-postprocess.ts`:

- Nodal displacement components (u_x), (u_y), and magnitude (|u|). These are nodal solver unknowns and are interpolated linearly inside each CST triangle to construct iso-bands.
- Element-constant strains (epsilon_x), (epsilon_y), and engineering shear strain (gamma_{xy}).
- Element-constant stresses (sigma_x), (sigma_y), (	au_{xy}), in-plane principal stresses (sigma_1,sigma_2), and von Mises equivalent stress. For plane strain, the recovered out-of-plane normal stress is also available in element results and is included in the three-dimensional von Mises expression; the principal stress contour fields remain explicitly in-plane.

For each CST element, principal stresses are recovered from the in-plane stress tensor:
`sigma_(1,2) = (sigma_x + sigma_y)/2 +/- sqrt(((sigma_x-sigma_y)/2)^2 + tau_xy^2)`.

Nodal displacement contour bands are generated by clipping the triangle's piecewise-linear scalar field against iso-value intervals. This is interpolation of the displacement solution, not nodal stress averaging. CST strain and stress are constant in each element because the first-order triangle has a constant B matrix; their contour display therefore uses one constant value per element and preserves visible element boundaries.

The deformed mesh is a visualization only. Its automatic amplification maps the maximum displacement to 15% of the model's characteristic span; it does not change solver displacements, loads, geometry, or reported results. The legend reports the amplification factor. Do not interpret amplified geometry as physical scale.

These display features do not increase the underlying numerical verification level. The dense CST kernel is limited to 300 DOFs; an experimental sparse Jacobi-PCG path is available with a 10,000-DOF guard. The finite plate-with-hole benchmark and common-ring sampling study are diagnostic; they do not constitute independent commercial/reference solver agreement or design certification. No safety-critical use is implied.


## Plate with a circular hole: Kirsch benchmark harness

`src/fem/benchmarks/plate-hole.ts` provides a deterministic finite-element benchmark model generator. The domain is a square plate `[-W,W] × [-W,W]` with a central circular hole of radius `a`. A radial structured mesh is generated between the circle and square boundary; each quadrilateral cell is split into two linear CST triangles. Circumferential divisions must be a multiple of eight so the mesh includes the square corners. Radial grading concentrates elements near the hole. The current dense solver limit restricts the generator to at most 150 nodes / 300 DOFs.

The far-field uniaxial tension `sigma_inf` in the x direction is applied through prescribed outer-boundary displacements from the uniform plane-stress field:
`u_x = sigma_inf x / E`, `u_y = -nu sigma_inf y / E`.
The circular boundary is traction-free; no artificial nodal loads are applied to the hole boundary.

For the infinite plate with a circular hole, the Kirsch polar stresses are:
`sigma_rr = sigma_inf/2 (1-a²/r²) + sigma_inf/2 (1-4a²/r²+3a⁴/r⁴) cos(2 theta)`,
`sigma_theta_theta = sigma_inf/2 (1+a²/r²) - sigma_inf/2 (1+3a⁴/r⁴) cos(2 theta)`,
`tau_rtheta = -sigma_inf/2 (1+2a²/r²-3a⁴/r⁴) sin(2 theta)`.
At the hole boundary, `sigma_theta_theta(a,theta)=sigma_inf(1-2 cos(2 theta))`; the maximum tensile hoop stress is `3 sigma_inf` at theta = 90 degrees.

The benchmark UI compares the FEM hoop stress in a selected near-hole CST element, transformed from Cartesian stress at that element's centroid, with the Kirsch analytical stress evaluated at the same centroid. This avoids comparing a finite-area element stress directly with a boundary-only analytical value. The finite square domain and prescribed far-field displacement still differ from the infinite-plate assumptions, and the polygonal hole boundary and CST discretization introduce errors.

### Current verification status

The benchmark tests verify the Kirsch boundary extrema, polar stress formula at the hole boundary, generated mesh connectivity/orientation, exact prescribed far-field boundary displacement, a coarse-model solve, residual equilibrium and finite centroid comparison values. The default three-resolution study (8×3, 16×4 and 24×5 circumferential/radial divisions) is also executed by an automated test. It solves all three meshes in the dense verification range (64, 160 and 288 DOFs respectively) and compares hoop stress with the Kirsch analytical field at the same 16 physical points on a fixed sampling ring (r = 1.25 m), reporting RMS and maximum relative error. The common sampling locations provide a consistent pointwise diagnostic across meshes. The test checks finite, non-negative error metrics and mesh-size progression; it deliberately does not assume monotonic error reduction. This remains a sampled stress-field study, not an energy-norm, goal-oriented or Richardson-extrapolation convergence proof. The finite-boundary effect and independent comparison against a trusted reference solution remain open verification tasks.


## Sparse CST backend: Jacobi-preconditioned conjugate gradients

`src/fem/plane-stress-cst-sparse.ts` adds a second assembly/solution path. The global stiffness matrix is stored as sparse row maps; the reduced free-DOF system is solved with preconditioned conjugate gradients (PCG) using the diagonal (Jacobi) preconditioner. For each iteration:
`alpha_k = (r_k^T M^-1 r_k)/(p_k^T K p_k)`,
`u_(k+1)=u_k+alpha_k p_k`,
with the standard preconditioned residual and direction updates. The solver stops on the relative residual tolerance or returns an explicit non-convergence/breakdown error.

The backend:
- applies prescribed displacements by free-DOF elimination, including nonzero values; the continuum editor now exposes both UX and UY prescribed values in millimetres, converted to SI metres before storage/solution;
- computes reactions from the assembled sparse residual;
- checks element/material/node/load/support data, isolated nodes and rigid-body restraint rank per connected component;
- reports iteration count and relative residual;
- has a protective cap of 10,000 DOFs (5,000 nodes).

This is an SPD iterative solver. It is not suitable for indefinite systems, and the Jacobi preconditioner is not expected to be optimal for highly ill-conditioned meshes or large material contrasts. The cap is a software guard, not a performance promise. A failure to converge is reported rather than silently returning an approximate solution.

The refined 32×6 circular-hole benchmark uses 448 DOFs and exercises the sparse path; the small dense solver remains capped at 300 DOFs. Automated tests compare sparse and dense solutions on an affine patch, verify equilibrium on a 338-DOF rectangular model, check rigid-body/isolated-node rejection, and solve the refined hole benchmark. The continuum workspace now offers both dense and sparse solver selection, and all FEM solves plus Kirsch benchmark/convergence tasks are dispatched to a dedicated Web Worker so the main UI thread is not occupied by the numerical loop. The worker request client uses request IDs, rejects failed requests, and ignores stale solve results when the model changes during an analysis. Stronger preconditioning, worker cancellation/progress reporting, performance profiling and broader verification remain required before exposing larger models as general-purpose workflows.


## CST mesh quality diagnostics

`src/fem/mesh-quality.ts` computes per-element area, minimum/maximum interior angle, normalized triangle quality and an edge/altitude aspect ratio. The normalized quality is
`q = 4 sqrt(3) A / (l1² + l2² + l3²)`,
which is 1 for an equilateral triangle and tends toward 0 for a degenerate/sliver triangle. The aspect ratio reported is `longestEdge²/(2A)`; it is 2/sqrt(3) for an equilateral triangle and increases as the element becomes more elongated.

The UI reports the minimum quality, minimum angle and number of elements flagged by the heuristic `minimum angle < 15 degrees OR q < 0.15`. This is a diagnostic warning threshold, not a universal acceptance criterion from a design code. Mesh quality is only one part of discretization quality; convergence, element formulation, geometry approximation, boundary conditions and result recovery must also be assessed. The quality module does not automatically repair or reject poor elements.


## Consistent edge-traction loading

The continuum model optionally accepts constant global traction components `(t_x,t_y)` on a selected straight edge of a CST element. Traction is force per area (Pa = N/m²); the equivalent consistent nodal load for a straight edge of length `L` and element thickness `h` is

`f_A = f_B = (L h / 2) [t_x, t_y]^T`.

The total applied resultant is `L h [t_x,t_y]`. Both dense and sparse assembly paths include this load vector in equilibrium accounting. Edge numbering follows the element connectivity: 0 = local nodes 1–2, 1 = 2–3, and 2 = 3–1. Components are global Cartesian directions, not local normal/tangential values. The current editor allows selecting any element edge; it does not yet automatically distinguish exterior boundary edges from interior shared edges. Users must therefore ensure the selected edge represents the intended loaded boundary and avoid unintended duplicate loads on shared edges.

The analytical one-edge test checks the total support reaction against the exact integrated resultant in both solver paths. This verifies load integration and global equilibrium for that case; broader traction orientation, curved-boundary approximation and mixed boundary-condition verification are still required.


## Constant element body-force density

The continuum model also accepts optional per-element body-force density records `(b_x,b_y)` in N/m³. For a constant body-force density over a CST triangle of area `A` and thickness `h`, the consistent nodal force at each of the three nodes is `f_i = b A h / 3`. The global resultant is `b A h`. Both dense and sparse solvers assemble this contribution into the global RHS and include its resultant in the global force-balance check.

The UI exposes global X/Y body-force density in kN/m³. This supports equivalent gravity loading when the user supplies `b = rho g`; the current material definition does not yet store mass density or automatically generate self-weight. CESPROJ v2 (plane stress) and v3 (plane strain) accept an optional `bodyForces` array for backward compatibility with earlier continuum files. Tests verify equal nodal integration on a triangle, reaction equilibrium and dense/sparse agreement. Spatially varying body-force fields and inertia/dynamic mass terms are not implemented.


## Printable engineering report output

After a successful solve, each workspace exposes a `Print / Save PDF` action. It opens the browser's native print dialog using an A4 print stylesheet and a report built from the active model/result state. The report includes model inputs, material and boundary-condition data, nodal results, element/member results, reactions and numerical residuals, plus formulation assumptions and explicit experimental-scope warnings. In the browser print dialog, select the system's PDF destination (or the platform's Save as PDF workflow) to create the PDF file.

This is browser print-to-PDF, not a server-side PDF renderer. Pagination and font/layout behavior depend on the browser and operating system; users should inspect the generated pages before sharing or relying on the report. Contour images and full solver logs are not embedded in this first report version.


## Plane-strain CST formulation

The same three-node CST kinematics are now available with a plane-strain constitutive matrix. For isotropic linear elasticity:
`D = E/((1+nu)(1-2nu)) [[1-nu, nu, 0], [nu, 1-nu, 0], [0, 0, (1-2nu)/2]]`.
The in-plane strain vector remains `[epsilon_x, epsilon_y, gamma_xy]`; out-of-plane strain is constrained to zero. The recovered out-of-plane normal stress is `sigma_z = nu (sigma_x + sigma_y)`.

Von Mises stress is evaluated using the full three-dimensional stress state:
`sigma_vm = sqrt(0.5[(sigma_x-sigma_y)^2+(sigma_y-sigma_z)^2+(sigma_z-sigma_x)^2] + 3 tau_xy^2)`.
Plane stress uses `sigma_z=0` and reduces to the familiar plane-stress expression. The UI exposes the formulation selector, reports `sigma_z`, and adds an out-of-plane stress contour field. The in-plane principal stress contours remain explicitly labelled as in-plane values.

CESPROJ v2 remains the plane-stress document format. Plane-strain projects use CESPROJ v3; import, export and IndexedDB project listing recognize both. The dense and sparse CST backends share the formulation-specific constitutive matrix and worker execution path. Tests include constitutive coefficient checks, an affine constant-strain patch test, out-of-plane stress recovery, 3D von Mises verification and dense/sparse solution agreement. Plane strain is still linear, isotropic, small-strain and small-displacement only.


## Structured rectangular CST mesh generation

The continuum editor includes a deterministic structured mesh generator for an axis-aligned rectangle of width (W) and height (H), divided into (n_x 	imes n_y) rectangular cells. Each cell is split into two counter-clockwise three-node CST triangles, with cell diagonals alternating to reduce a globally aligned diagonal bias. The generator creates ((n_x+1)(n_y+1)) nodes and (2n_xn_y) elements, assigns the selected existing material, and checks positive dimensions, integer subdivisions and a 5,000-node generator guard.

The generated geometry is a simple rectangular domain only. It does not create holes, curved boundaries, arbitrary CAD geometry, boundary-layer grading or adaptive refinement. Replacing the current mesh clears the previous nodal loads, supports, edge tractions and body-force assignments; the material library is retained. Users must reapply and verify all boundary conditions after mesh generation. The generator's triangle orientation, area conservation and mesh-quality output are covered by automated tests.


## Printable engineering analysis report

When a continuum solution is available, the workspace exposes a Print / Save PDF action. It renders a dedicated print stylesheet and report containing the active formulation, units, solver backend/iterations/residuals, global force balance, mesh-quality diagnostics, materials, nodes, elements, nodal loads, prescribed displacements, edge tractions, body-force densities, displacement/reaction tables, CST stress/strain results, and any active Kirsch benchmark or mesh-study comparison. The browser's native print dialog is used; the user selects Save as PDF where supported. This is a browser print-to-PDF workflow rather than a server-generated PDF file. Page breaks, fonts and save behavior depend on the browser and operating system.


## Q4 bilinear quadrilateral global solver

`src/fem/q4-element.ts` implements the four-node bilinear isoparametric element with full 2×2 Gauss integration and inverse-transpose Jacobian mapping. The dense global solver is limited to 300 DOFs. The experimental sparse backend uses PCG with shifted IC(0) preconditioning by default (Jacobi remains an API option), with a 10,000-DOF software guard. It supports plane stress/plane strain, prescribed displacements, nodal loads, constant edge tractions, constant body-force densities, reactions and four-point stress/strain recovery.

The Q4 workspace supports structured rectangular meshes, post-processing, worker execution and CESPROJ schema v4. Tests include an affine constant-strain patch on a distorted multi-element mesh, element-level skewed patch behavior, dense/sparse agreement, edge/body-load resultants, and solver stability checks. These checks establish the tested formulation behavior, not universal mesh convergence or design-code validity.

Q4 post-processing now allows the displayed element contour quantity to be selected from von Mises stress, Cartesian normal/shear stress, and normal/engineering-shear strain. Each displayed Q4 element value is the arithmetic mean of its four 2×2 Gauss-point values; the underlying per-Gauss-point values remain available in the results table and report. This element-mean contour is a visualization summary, not a nodal extrapolation, stress recovery procedure, or replacement for the integration-point results. Stress values are displayed in MPa and strain values in microstrain (με). Changing the contour field does not alter the solved state.

Q4 meshing in the general workspace remains limited to structured rectangles. The circular-hole Q4 mesh is a dedicated verification benchmark, not a general CAD mesher. Mixed CST/Q4 topology, curved high-order geometry, holes in the interactive geometry editor, adaptive refinement and safety-critical certification are not implemented.

## Q4 circular-hole benchmark against Kirsch analytical solution

`src/fem/benchmarks/q4-kirsch.ts` generates a radially mapped annular Q4 mesh around a circular hole, with a square far-field boundary. The outer nodes receive the affine displacement field for remote uniaxial plane stress. The sparse Q4 solver is run and the recovered Gauss-point stresses are transformed to hoop stress and compared with the independent infinite-plate Kirsch analytical solution.

The convergence study uses the same physical sampling radius and sample count across multiple angular/radial mesh resolutions. Each sample records its selected element and Gauss-point index, physical coordinates and actual radius. It reports RMS and maximum relative hoop-stress differences, DOFs, PCG iterations/residual, solve time, free-DOF residual and normalized global force-balance residual (resultant divided by `2 × halfWidth × thickness × farFieldStress`). It deliberately does not require monotonic error reduction.

This benchmark is more independent than a dense-versus-sparse self-comparison, but it is not an exact finite-domain comparison: the outer square boundary is finite and receives remote affine displacement, the circular hole is represented by straight-sided Q4 facets, and the nearest integration-point stress is used rather than extrapolating to the physical sample location. The reported differences therefore include domain truncation, geometric approximation, sampling and discretization effects. It is an analytical verification diagnostic, not proof of general convergence or design-code certification.

## Q4 cantilever bending diagnostic

`src/fem/benchmarks/q4-cantilever.ts` generates a rectangular plane-stress cantilever, fixes the complete left edge and applies a uniform consistent vertical traction over the right edge. The reported response is the absolute vertical displacement at the free-end centreline node. The reference is the one-dimensional Timoshenko beam estimate

`delta = P L^3/(3 E I) + P L/(kappa G A)`,

with `A = thickness × height`, `I = thickness × height^3/12`, `G = E/[2(1+nu)]` and default shear correction `kappa = 5/6`. This is a beam approximation, not an exact two-dimensional elasticity solution. Finite end effects, plane-stress continuum behavior, Q4 shear locking and discretization error remain in the comparison; the study does not claim a certified convergence rate.

Each resolution reports mesh size, DOFs, tip deflection, relative difference from the Timoshenko estimate, global force balance, free-DOF residual, solver iterations/residual, elapsed wall time, and a structural stiffness nonzero upper bound. The reported numeric payload lower bound counts 8-byte coefficients plus 4-byte column indices per structural nonzero; it excludes JavaScript Map/object and row-storage overhead and must not be read as measured heap usage. The benchmark uses a relative PCG tolerance of 1e-8 for sparse runs. Tests exercise both the dense and sparse paths but deliberately do not assert monotonic error reduction: bending response must be measured across aspect ratios and mesh refinements rather than presumed to converge monotonically.


## Simple polygon CST meshing

`src/fem/polygon-mesh-generator.ts` supports ordered simple polygon boundaries, including concave profiles, using deterministic ear-clipping triangulation. Clockwise input is normalized to counter-clockwise orientation. The generator checks finite coordinates, zero-length consecutive edges, degenerate/collinear profiles and self-intersection/touching boundaries. Optional uniform midpoint refinement subdivides each triangle into four while sharing edge midpoint nodes, preserving conformity. Safety guards currently limit input to 500 boundary vertices, 5 refinement levels, 5,000 nodes and 10,000 triangles.

The CST workspace exposes polygon vertex entry as one `x,y` pair per line, material assignment and refinement-level selection. Mesh generation replaces the active geometry and clears all existing loads and supports; these must be reapplied. The mesher currently supports one simple polygon only: holes, multiple disconnected regions, curved CAD boundaries, local size fields and automatic boundary-condition tagging are not supported. The generated boundary node IDs are retained by the mesh generator, but the current workspace still requires users to assign supports and loads explicitly.

Tests cover a concave L-shaped profile, clockwise normalization, area conservation, shared-node refinement, solver-ready model construction, invalid materials, self-intersections and degenerate profiles.


## Q4 path-probe extraction

The Q4 Results Explorer supports a straight path defined by two physical model coordinates and samples a separately selected result field (displacement components/magnitude, stress components/equivalent stress, or strain components) at evenly spaced points. Each sample is mapped into candidate element natural coordinates by Newton iteration on the bilinear isoparametric geometry. Samples that do not lie inside an element remain explicit gaps; the path routine does not extrapolate outside the mesh.

Displacement components and magnitude are evaluated with the Q4 shape functions from the solved nodal displacement degrees of freedom. Stress and strain are stored at the four 2×2 Gauss points, not at nodes. For a continuous visualization curve, the path probe reconstructs a bilinear scalar field through those four Gauss-point values in natural coordinates, preserving the solver's integration-point ordering. This reconstruction is explicitly a post-processing visualization/recovery operation: it is not the raw integration-point result, nodal extrapolation, nodal averaging, or a substitute for the four-point result table. The raw Gauss-point values remain the authoritative element integration-point output. A path crossing element boundaries may show changes in the reconstructed field because adjacent elements have independent integration-point states.

The extraction module validates finite endpoints and sample counts (2–1001), uses element-relative physical tolerances and scale-aware Jacobian checks, and reports the number of samples inside/outside the mesh and the recovery method. Tests cover affine displacement interpolation, Gauss-point ordering, the center reconstruction, out-of-domain gaps, invalid inputs and very small SI-scale geometries. This first implementation supports straight Q4 paths only; curved paths, arbitrary polylines, path selection by CAD edge, CST path extraction and exportable path-data tables remain future work.


## CST path-probe extraction

The CST Results Explorer supports a straight path defined by two physical coordinates and a separately selected displacement, stress or strain field. Each sample is located with barycentric coordinates in the triangular mesh. Displacement components and magnitude are interpolated linearly from the three nodal displacement degrees of freedom. CST strain and stress use the element's constant recovered value, so element-to-element jumps are retained rather than smoothed with nodal averaging. Samples outside all elements remain explicit gaps and are never extrapolated.

The extraction validates finite endpoints, sample count (2–1001), element connectivity, non-degenerate triangle geometry and finite results. The chart reports the recovery method and inside/outside sample counts. Straight paths only are supported in this first version; polylines, curved paths, automatic CAD-edge selection and exportable probe tables remain future work.


## Path-probe CSV export

Both CST and Q4 Results Explorers can export the current straight-path samples as UTF-8 CSV. Each row retains the SI value and also includes a separately scaled display value (mm, MPa or microstrain as appropriate), physical sample coordinates, distance along the path, element ID when inside the mesh, path endpoints, field name and recovery method. Outside-mesh samples are retained with blank values and an explicit false inside-mesh flag; no extrapolated values are fabricated. Text cells are quoted and spreadsheet-formula prefixes in user-controlled labels or element IDs are neutralized. The CSV is a data export, not a replacement for the raw CST element result or Q4 Gauss-point result tables.
