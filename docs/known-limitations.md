# Known limitations

**Status:** Living engineering register; reviewed against the repository roadmap on 2026-11-29.  
**Scope:** This document records known limits of the currently implemented repository baseline. It is not a complete safety case, product validation report or certification.

## 1. Current implemented scope

The current executable FEM core is a TypeScript implementation focused on 2D, small-strain, linear-elastic truss and continuum analysis using CST and Q4 elements. It includes dense reference solving, sparse iterative CST/Q4 paths, and an experimental Q4 sparse-direct Cholesky option, with Q4 adaptive refinement and related verification studies.

Implemented benchmark families include circular-hole/Kirsch, elliptical-hole/Inglis, L-shaped re-entrant-corner singularity diagnostics and a two-material interface patch. Their evidence and limitations are recorded in the corresponding benchmark documents and tests.

An experimental Rust/WASM Q4 adapter is registered in the common Solver Registry at lower priority and requires explicit engine selection and opt-in. It is not production-qualified and is not claimed as a conforming production FEM engine. No C++ engine integration, general CAD/BIM workflow or general 3D continuum solver is claimed by this register.

The Rust/WASM Q4 bridge applies a 384 MiB conservative solver working-set preflight, compiles WASM with a verified 512 MiB linear-memory maximum, reports the Worker instance's linear-memory high-water capacity, enforces `maxRuntimeMs` with an active-Worker deadline and bounds outstanding solves to one active plus two queued. These controls passed Rust run [46958011893](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46958011893) and ordinary CI [46959850592](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46959850592). They do not measure JS heap, allocator-used bytes or process RSS, do not impose an OS-level browser-tab cap and do not provide cooperative cancellation inside faer. Multi-size runtime/memory qualification remains open.

## 2. Solver and algebra limitations

- Sparse iterative CST/Q4 backends use PCG variants and are appropriate only for suitably constrained symmetric positive-definite reduced systems.
- Q4 has an experimental sparse-direct Cholesky path selectable explicitly in the Q4 workspace; CST does not yet have a corresponding sparse-direct path. The UI exposes Natural, RCM and a simple exact minimum-degree heuristic; the latter is explicitly experimental and is not production AMD.
- A separate optional SuiteSparse AMD 3.3.4 C/Emscripten WASM ordering module exists with a Worker API; it is not the Rust Q4 solver and is not the default ordering. Native/WASM/Node integration, a real Chromium Worker smoke and five primary 12×4 Q4/graph benchmark executions, plus three documentation-triggered full reruns, passed in runs [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825) and [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), plus [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389) which passed 10 files/56 tests including malformed Worker-request checks. Fifth run [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742) also passed the 10-file/56-test suite and real Chromium Worker smoke. Across eight Q4 samples AMD was slower than RCM in six and faster in two; it had more factor fill in all eight. The graph-only timing advantage was not repeatable. Keep AMD experimental/opt-in. Larger/irregular meshes, Worker-inclusive timing, memory, production CSP/non-root base path and broader repeatability remain open; no production performance ranking is claimed.
- The central solver manager currently uses a size-threshold policy and explicit Q4 algorithm options. Explicit Q4 sparse-direct requests select the sparse backend without requiring a second backend flag; incompatible ordering/preconditioner combinations are rejected. It does not yet classify assembled matrices, estimate conditioning or predict peak memory. It rejects requests exceeding the selected dense/sparse kernel DOF cap before entering the numerical kernel.
- The dense direct path is a small-model/reference route, not a scalable sparse direct implementation.
- General symmetric-indefinite/nonsymmetric methods, robust LDLᵀ, AMG and domain decomposition remain future work.
- A diagonal shift or preconditioner adjustment must not be represented as a general cure for an indefinite or physically singular system.
- Singularity diagnostics are not yet a comprehensive combination of topology/constraint analysis, connected-component checks, rank/factorization evidence and near-zero mode analysis.

## 3. Formulation and physics limitations

- The implemented continuum scope is 2D linear elasticity; it does not imply support for general 3D solids, beams, shells, modal analysis, buckling, transient dynamics, plasticity, geometric nonlinearity, contact or fracture.
- Plane-strain Q4 now uses an element-averaged volumetric B-bar operator in the shared element stiffness and stress-recovery path; affine patch and near-incompressible affine tests cover consistency. This is a targeted volumetric-locking treatment, not a blanket locking cure.
- Standard fully integrated Q4 has a Cook membrane midpoint convergence matrix (2×2 through 30×30) and Timoshenko-reference cantilever diagnostics for L/H=4–40. Optional Pian–Sumihara five-parameter assumed-stress Q1/PS and five-parameter Simo–Rifai EAS5 formulations are now integrated in dense and sparse Q4 solvers; on the tested matrices it reduced the Cook 30×30 midpoint error from 0.690% to 0.114% and the finest L/H=40 cantilever error from 2.562% to 0.067%. This is promising evidence within the tested linear-elastic domain, not proof of universal locking immunity. Q1/PS is not the default. A first near-incompressible plane-strain Lamé cylinder benchmark now shows <0.1% inner/outer radial-displacement error at the finest tested mesh for both standard Q4 B-bar and Q1/PS; standard B-bar was about twice as accurate in that case. Severe mesh distortion, nonlinear robustness and broader topologies remain open. IC(0) failed on larger meshes, while the existing automatic preconditioner path fell back to Jacobi-PCG and converged. Explicit IC(0) remains unsuitable for those larger cases; fallback behavior is recorded in the production evidence. Q1/E4 and Q1/E4T variants (distinct from the implemented EAS5 kernel), incompatible modes, other assumed-strain variants, B-bar/F-bar variants beyond the current plane-strain Q4 path, MITC, Taylor–Hood, higher-order 3D elements and hourglass-controlled reduced integration are not implemented.
- Plane stress and plane strain are distinct physical idealizations; selection requires engineering assumptions and user confirmation.
- A converged linear-elastic result does not establish that the chosen physical model represents the real structure.

## 4. Adaptive mesh and error-estimation limitations

- Global Dörfler marking is the default; critical-zone weighting is an opt-in spatial-priority heuristic, not a goal-oriented estimator.
- The current SPR/recovery and equilibrium-jump estimator is heuristic and is not a certified upper bound on the true discretization error.
- The estimator currently has material-interface limitations; interface terms and recovery across discontinuous material fields require further development.
- Existing adaptive comparisons do not establish universal superiority over uniform refinement or critical-zone weighting.
- A nearest-DOF or tolerance-matched comparison is not identical to equal runtime, equal memory or exact equal DOF.
- Goal-oriented DWR, equilibrated guaranteed estimators, robust effectivity studies, p/hp and anisotropic adaptivity remain future work.
- Singular-point peak stresses at ideal corners/notches are not generally mesh-independent convergence quantities. Use finite-distance or well-defined integral/averaged quantities of interest.

## 5. Benchmark and evidence limitations

- Analytical benchmarks verify selected mathematical behaviours under stated assumptions; they do not by themselves establish experimental validation or design safety.
- The Q4/Q8 Cook membrane comparison includes four near-matched-DOF levels, 25 common physical stress samples, and whole-domain area-weighted tensor L2 and plane-stress energy differences integrated on exact mesh-overlay partitions. The Q8 reference was sensitivity-checked from 18×14 to 24×20 (3,058 nodal DOF); the two fields differ by about 2.4% in integrated tensor L2 and 2.3% in the plane-stress energy norm. Both remain finite numerical references, not exact 2D solutions or certified bounds. The 4×4 overlay integration was checked against 3×3 and 5×5 rules (maximum relative change below 2.4×10⁻⁶ for 3×3→4×4 and below 5.8×10⁻¹⁰ for 4×4→5×5 across the tested fields); this addresses quadrature sensitivity, not reference discretization error. The integrated metrics do not establish design-grade stress accuracy. See `docs/q4-q8-cook-membrane-evidence-2026-11-30.md`.
- Kirsch and Inglis references describe idealized infinite-plate solutions, while numerical studies use finite domains and discretized boundaries. Domain and geometry effects must remain visible.
- Inglis Q4/CST comparisons share mesh nodes and related numerical infrastructure; they are formulation cross-checks, not independent software validation.
- The L-shaped Williams exponent and finite-radius stress trends are diagnostics affected by finite-domain loading, mesh and sampling choices.
- The material-interface patch is an affine verification case; it is not a debonding, imperfect-interface or general interface-adaptivity validation.
- Cross-solver agreement is only as independent as the formulations, discretizations, boundary conditions, references and algebra libraries used.
- Production evidence for multi-cycle Inglis adaptive comparison and achieved-DOF matching must be inspected before claiming those production studies are complete.
- Observed convergence order is diagnostic and only meaningful for valid refinement sequences, comparable models and appropriate positive error measures.

## 6. Product, data and deployment limitations

- A version-1 engine-neutral solver request/model contract and deep validation of 2D truss/CST/Q4 payloads are implemented and tested, including nonzero truss member length and basic CST/Q4 geometry admissibility checks. A second independent conforming engine, long-term migration policy, and fully standardized result interchange across engines are not yet established.
- The current application does not yet provide the complete promised CAD/BIM-to-analysis-model workflow.
- General STEP/IGES, IFC, DXF, Abaqus INP and Nastran import support must be verified per format and supported feature; no broad interoperability claim is made.
- The Rust/WASM Q4 prototype is selected for experimental evaluation only; production qualification is open. A native C++ heavy engine has not been selected or integrated.
- WebGPU rendering, GPU numerical solving, cloud execution and large-scale distributed computing are not established capabilities.
- A complete end-to-end product workflow (model creation/import, mesh, solve, inspect, save/reopen, export and reproducible report) must be assessed separately from the numerical kernel.
- The application includes a manifest and service worker that precaches the Vite build assets and uses IndexedDB for local projects. End-to-end offline startup/update, browser-version coverage, data migration, backup/restore and mobile acceptance still require dedicated browser/device tests.
- Local browser storage requires explicit export/backup and migration safeguards; it must not be treated as permanent archival storage.

## 7. AI and engineering decision limitations

- AI is not a solver, constitutive integrator, verification authority or code-certification engine.
- Any future model/formulation/solver advisory must use deterministic, testable rules and show the evidence, assumptions, limitations and user override path.
- A language model may explain deterministic outputs but must not invent numerical values, silently alter physical assumptions or override computed results.
- Engineering code checks require an explicitly versioned code implementation, defined jurisdiction/scope and independent verification; mentioning a code in the roadmap does not imply support.

## 8. External dependencies and licensing

- MFEM, DOLFINx/FEniCSx, deal.II, PETSc, hypre, MUMPS, CHOLMOD, PARDISO, Gmsh, Netgen, MMG, CGAL, Open CASCADE and visualization libraries are candidates, not approved dependencies.
- Before adoption, review the exact release, license files, transitive dependencies, linking/bundling/distribution model, platform constraints and maintenance status.
- No commercial-distribution compatibility conclusion is made by this document. Obtain qualified legal review where required.

## 9. Claim discipline

Every public capability claim must state its supported formulation and scope. Use the status labels **planned**, **implemented**, **tested** and **validated** precisely. “Validated” must identify the external/experimental evidence and exact use case. Do not use “industrial-grade”, “certified”, “ANSYS/Abaqus equivalent” or safety claims without a separate, defensible body of evidence.

## Architecture and capability gaps identified in the 2026-11-29 review

The following are explicit gaps or future work, not implemented features. The engineering roadmap Sections 14.1–14.9 define the corresponding acceptance gates.

### Solver boundary and multi-engine execution
- The current FEM implementation is TypeScript-centric; there is not yet a demonstrated language-neutral, versioned solver contract with two conforming engines.
- Rust/WASM remains an isolated opt-in prototype, not an integrated production backend. Native C++/external engines remain candidates, not selected or integrated backends.
- The common project/result schema, adapter capability negotiation, migrations, provenance and cross-engine conformance suite remain to be implemented.

### Sparse linear algebra
- Current PCG/IC(0)/Jacobi paths are restricted to admissible SPD systems and have finite size/robustness limits.
- Q4 sparse Cholesky is implemented and CI-tested, but it is experimental and currently offers Natural, RCM and a basic minimum-degree heuristic—not production AMD. It has not been established as a measured, production-supported default.
- No universal sparse direct solver is available for arbitrary matrix classes. Indefinite and nonsymmetric systems need separate factorization/iterative policies and independent tests.
- Solver performance comparisons must include fill-in, peak memory, runtime, residual, equilibrium and QoI error; no method is assumed universally superior.

### Affine multipoint constraints
- Nonzero prescribed support displacements and affine hanging-node interpolation are implemented in the CST/Q4 paths.
- Dense Q4, sparse PCG Q4 and sparse-direct Q4 now have a connected, loaded chained-hanging-node regression that compares displacements and generalized reactions and checks force balance.
- Evidence covers the tested two-link hanging-node topology only. It does not prove every possible constraint graph, arbitrary affine MPC system, or every reaction-recovery configuration.

### Q4 locking and formulation robustness
- Plane-strain Q4 has an element-averaged volumetric B-bar operator in stiffness assembly and stress recovery, with affine patch and near-incompressible algebraic-consistency tests. This is targeted volumetric-locking treatment, not a general proof of locking reduction.
- A Timoshenko-reference cantilever matrix now covers L/H=4, 10, 20 and 40 with three aspect-ratio-controlled mesh levels each, alongside a Cook midpoint convergence study. These diagnostics expose the standard Q4's remaining bending sensitivity; they do not establish a locking-free formulation or substitute for an EAS/incompatible-mode comparison.
- Shear-locking treatment (for example, an independently verified assumed-strain/EAS formulation) remains open. EAS/incompatible modes and hourglass-controlled reduced integration are not advertised as implemented.
- Plane-stress and plane-strain near-incompressible behaviour require separate evidence.

### Physical model and formulation decisions
- Physical model selection, element/formulation selection and solver selection must remain separate.
- A complete deterministic, explainable and overrideable selector with admissibility tests is not yet established. Geometry alone is insufficient to infer physical assumptions.

### Meshing and interoperability
- The current mesh/refinement implementation is not a general-purpose CAD/volume mesher.
- Gmsh, Netgen, MMG and CGAL are evaluation candidates with different roles; none is declared integrated or licensed for redistribution until technical and license reviews are complete.

### Product workflow, offline use and security
- Truss, CST and Q4 workspaces provide model editing, supported meshing, solving, contour/probe inspection, local IndexedDB save/reopen, project import/export and engineering reports. This is a meaningful 2D workflow, but not a complete CAD/BIM-to-analysis workflow or a general-purpose model editor.
- A PWA manifest, service worker and app-shell caching are present. Full offline acceptance across browser/device combinations, cache migration and storage-quota failure recovery still require dedicated testing; local browser storage is not an archive.
- Project imports have a 20 MB limit and schema/geometry validation. Comprehensive security hardening (including deployment headers/CSP, dependency monitoring and adversarial file testing) is not yet established.
- WebGPU visualization is distinct from GPU solving. Neither is implied by current browser rendering.
- Image interpretation must not silently create or modify engineering inputs; user confirmation is required.
- Code checks, MATLAB-like console, broad uncertainty quantification and digital-twin features are later capabilities, not current claims.

### Scope boundary
- Near-term target remains verified 2D linear elasticity and a usable end-to-end workflow.
- 3D, nonlinear material/geometric response, contact, fracture, dynamics, multiphysics, GPU solving and distributed computation are future extensions with separate acceptance evidence.
- Passing numerical verification tests does not establish experimental validation, regulatory compliance, or safety-critical certification.

## Implementation checkpoint — solver contract and adapter

CI-verified implementation now includes a version-1 language-neutral solver contract and an experimental TypeScript continuum adapter for 2D linear-static CST/Q4. Runtime validation, SI declaration, capability checks, resource-budget checks and normalized result/diagnostic structures are present. This does **not** establish multi-engine integration: no second independent backend has passed conformance yet.

The TypeScript adapter currently declares SPD matrix support and a 10,000-DOF capability ceiling for the supported continuum kernels. It advertises only displacement, reaction, stress, strain and equilibrium quantities; unsupported requested quantities are rejected. It does not support truss through this adapter, 3D, nonlinear analysis, or indefinite/nonsymmetric matrix classes. Runtime limits and memory limits are rejected when the engine cannot guarantee them; elapsed runtime is reported, but peak memory is not measured and hard runtime cancellation is not implemented.

The central solver manager now exposes the existing Q4 sparse-direct Cholesky path through explicit configuration. The kernel supports Natural, RCM and a simple exact minimum-degree heuristic (not AMD), is capped at 2,000 MPC-reduced free DOFs, and is not the automatic default. Sparse PCG retains its separate 10,000 global-DOF cap. CST remains on its current sparse iterative path. Comparative runtime/memory evidence is still required before changing default selection.

The current MPC implementation already handles nonzero prescribed support displacements in CST and Q4. Dense Q4, sparse PCG and sparse-direct Q4 now have a connected, loaded chained-hanging-node regression that compares displacements and generalized reactions and checks force balance. This evidence covers the tested two-link topology; it does not prove every possible constraint graph or arbitrary affine MPC system.

Latest verified code checkpoint: commit `9ca95c4ed0ea9dda4ff98c682c425ab16cb7151a`, CI workflow run `46295545655` completed successfully. It reports 56 test files passed, 338 tests passed and 3 intentionally gated production-evidence tests skipped, a successful production build, and zero npm audit vulnerabilities.


## Latest sparse-ordering benchmark scope

The Q4 sparse-ordering benchmark now includes both an affine patch verification model and a loaded cantilever model with a clamped left edge and distributed right-edge traction. It compares Natural, RCM and the current minimum-degree heuristic on identical meshes, performs one warm-up solve per ordering, and reports repeated-sample median/minimum/maximum elapsed time, factor nonzeros, fill-in, residuals, force balance and solution differences. The CI test uses one measured repetition for runtime control; production performance conclusions require multiple repetitions and retained raw results. The benchmark remains an ordering comparison, not evidence that Cholesky is superior to PCG or that the minimum-degree heuristic is AMD.


## Q4 plane-strain B-bar implementation status

The shared Q4 element kernel now applies an element-averaged volumetric strain-displacement operator for plane-strain stiffness assembly and Gauss-point recovery. The same operator is used by dense and sparse Q4 solves and exact natural-coordinate stress evaluation, so reported states remain consistent with the assembled formulation. The current regression evidence checks a distorted-element volumetric B-bar identity, an affine patch at nu=0.4999, dense/sparse agreement near incompressibility, and consistency between Gauss-point and exact natural-point stress recovery. These tests establish algebraic consistency for those cases only; they do not quantify locking reduction against an independent reference solution or establish robustness for arbitrary distortion. Shear locking in bending-dominated problems remains unresolved and requires a separate benchmark/formulation decision.

The separate experimental Rust/WASM Q4 B-bar implementation now also has a divergence-free quadratic MMS on one smoothly warped mesh family (warp amplitudes +0.08/-0.06), with `nu=0.30, 0.45, 0.49, 0.499` and 2/4/8/16 divisions. Rust run [46956793115](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793115) passed 38 native tests, WASM release, Node Worker and real Chromium Worker; the fine-mesh displacement-error ratio at `nu=0.499` relative to `nu=0.30` was 0.99535 and observed final L2 orders were approximately 2.0. This supports the stated divergence-free test family only; it does not establish universal locking immunity, severe-distortion robustness, or independent-software validation.


## Solver contract validation scope

The version-1 solver boundary validates SI envelope metadata, analysis/formulation selection, node IDs and finite coordinates, material bounds, element connectivity and references, nonzero truss member length, CST area, Q4 orientation/convexity, nodal loads/supports, and optional edge/body actions for the current 2D truss/CST/Q4 payloads. Capability declarations include supported result quantities; unsupported quantities and unguaranteed runtime/memory ceilings are rejected rather than silently ignored. The adapter passes requested relative tolerance to sparse kernels, reports relative and absolute residuals, checks force imbalance and returns explicit failed result envelopes for numerical execution errors. This is input-contract validation, not a proof that the model is physically well-posed, sufficiently constrained, dimensionally consistent beyond the declared SI convention, or suitable for a real structure. Engine-specific numerical checks and independent adapter conformance tests remain required.


## Solver-manager capacity guard

The managed CST/Q4 entry points now reject an explicit or automatic backend selection when the model's full nodal DOF count exceeds that backend's declared kernel cap (dense: 300; sparse: 10,000). This is intentionally conservative because it counts all nodal DOFs before constraints are eliminated. It is a kernel-capacity guard, not a memory estimator or a claim that every model below the cap is solvable or well-conditioned.


## Reproducible dependency installation

The repository now commits `package-lock.json`, pins direct dependencies and the npm package-manager version, and uses `npm ci` in the main CI and benchmark workflows. The dependency-lock verification workflow runs `npm ci` and `npm ls --depth=0`. This fixes nondeterministic dependency resolution in CI; dependency upgrades still require deliberate package/lockfile changes and full regression verification.


## Sparse-direct versus PCG verification

A separate regression now compares sparse-direct Cholesky against PCG on a loaded Q4 cantilever with active free DOFs, plus affine structured patches at multiple mesh sizes. The loaded cantilever comparison uses a 1e-9 direct residual acceptance and 1e-8 PCG residual acceptance because the observed floating-point residuals differ by solver and conditioning; both solutions are checked for equilibrium and agreement in displacements/reactions. This is a numerical cross-check within the same codebase, not independent solver validation or a performance winner claim.


## Cook membrane benchmark probe correction

The Cook membrane regression monitors the vertical displacement at the **upper-right corner C** of the loaded edge, consistent with the canonical benchmark description. It no longer substitutes the loaded-edge midpoint for that corner. The Q4 convergence regression compares the 2×2, 4×4, 8×8 and 16×16 results against a published standard-Q4 sequence (11.80, 18.29, 22.08, 23.43) with a 1.0 displacement-unit absolute band, checks monotonic convergence, and requires the finest result to be within 1.5% of the 23.9642 reference. The comparison sequence is from Kherfi, Guerraiche & Zouggar, “Assessment of an Assumed Strain-based Quadrilateral Membrane Element,” Engineering, Technology & Applied Science Research, 12(5), 2022, Table V (pp. 9302–9309); that table reports standard-Q4 tip deflections 11.80, 18.29, 22.08 and 23.43 for 2×2 through 16×16 meshes and a reference 23.9652. The code also checks against the widely reported 23.9642 benchmark value. This remains a verification regression for one mesh family and one material/BC configuration, not proof of general shear-locking immunity.


## Q4 manufactured-solution verification

A quadratic plane-stress manufactured solution is now included for Q4: the exact displacement field is prescribed on the full boundary and its analytically derived constant body force is applied element-wise. Relative L2 displacement error is integrated independently with a 3×3 Gauss rule (not the element's 2×2 stiffness rule), and the observed order is checked over 2×2, 4×4, 8×8 and 16×16 structured meshes. The expected second-order L2 displacement convergence is verified; the coarse case also cross-checks dense and sparse-direct displacements and reactions. This is an analytical manufactured-solution verification of the implemented plane-stress Q4 path, not an independent-code comparison, experimental validation or proof for distorted meshes/other formulations.


## CST manufactured-solution verification

A quadratic plane-stress manufactured solution now also verifies the CST path. The exact displacement is prescribed on the full boundary, and its analytically derived constant body force is applied element-wise. Relative L2 displacement error is integrated with a degree-four six-point triangle quadrature rule, then observed convergence is checked across 2×2 through 16×16 structured meshes. The expected second-order L2 displacement trend is verified, and the 4×4 case cross-checks dense and sparse CST displacements and reactions. Together with the Q4 manufactured-solution test, this provides analytic verification evidence for both implemented continuum element families in one plane-stress case each. It does not establish plane-strain, distorted-mesh, arbitrary-material-interface, experimental or independent-software validation.


## Constraint and tolerance input hardening

The versioned solver request now rejects relative residual and relative force-balance tolerances outside the open interval (0, 1); absolute residual tolerances remain finite-positive. Q4 hanging-node interpolation weights must both lie strictly inside (0, 1) and sum to one, so extrapolative or endpoint-degenerate MPC data cannot silently enter the reduced system. Both dense and sparse Q4 solvers also verify that the constraint's stored slave coordinate and weighted master-edge interpolation match the actual mesh node coordinates within a scale-aware geometric tolerance; self-reference and degenerate master edges are rejected before reduction.


## Plane-strain manufactured-solution verification

The CST manufactured-solution study now runs for both plane stress and plane strain using the corresponding constitutive Lamé parameter and analytically derived constant body force. The Q4 study does the same for plane stress and plane strain with the currently implemented volumetric B-bar operator. Both formulations show the expected second-order L2 displacement trend over the tested structured mesh sequence, and dense/sparse results are cross-checked at a coarse mesh. This broadens analytical verification coverage beyond plane stress; it does not establish shear-locking resistance, arbitrary distorted-mesh behaviour, or independent-software/experimental validation.


## User-facing formulation risk notices

The Q4 workspace now explicitly warns that the current full-integration bilinear element can shear-lock in bending-dominated/slender cases and that EAS/incompatible-mode or hourglass-controlled selective reduced integration is not yet available. The CST workspace displays a near-incompressibility warning for plane-strain models when any material has `nu >= 0.45`; this threshold is a screening heuristic, and the report records that no mixed-pressure/B-bar CST formulation is implemented. These notices disclose known limitations; they do not mitigate the underlying numerical effects.


## Global moment equilibrium diagnostic

Dense and sparse CST/Q4 results now include a global planar moment balance about the global origin, computed from the consistently assembled external nodal force vector and the full nodal residual (including support and MPC constraint forces). The versioned TypeScript adapter exposes the absolute residual in N·m when equilibrium is requested. Unit tests cover the moment sign/resultant, and the Cook plus CST/Q4 manufactured-solution regressions check force and moment residuals. This is a global equilibrium diagnostic; it does not replace local equilibrium checks, reaction interpretation, or independent verification.


## Production evidence workflow automation

Three dedicated GitHub Actions workflows are configured for the production-only tests:
- `inglis-benchmark.yml`: paired adaptive mesh/domain evidence for the Inglis ellipse;
- `inglis-dof-budget.yml`: achieved-DOF candidate sweep and one-to-one matching;
- `q4-sparse-ordering.yml`: repeated Natural/RCM/minimum-degree sparse-Cholesky measurements on affine-patch and loaded-cantilever fixtures.

They support manual dispatch and run on relevant pushes to `main`. Their JSON evidence artifacts are retained for 90 days (the ordering workflow also retains its log on failure). The first production executions have now been reviewed: Inglis adaptive run 46296856071, two-cycle achieved-DOF run 46297085574, and Q4 ordering run 46297085604. The first Q4 ordering attempt (46296856094) timed out at Vitest's 5-second default after producing its numerical JSON; the production test timeout was raised to 60 seconds and the rerun passed. The ordinary CI run 46297085720 also passed with 57 test files and 340 tests passed, 3 intentionally gated production tests skipped, a successful production build and zero npm audit vulnerabilities. Detailed metrics, artifact IDs and interpretation are in docs/production-evidence-review-2026-11-29.md. The sparse-ordering benchmark does not measure peak memory or compare Cholesky against PCG.

## Affine Q4 hanging-node MPC offsets — implemented, limited scope

The Q4 hanging-node constraint type now supports optional per-component displacement offsets in metres. Dense Q4, sparse-PCG Q4 and sparse-direct Q4 recursively accumulate offsets through chained two-master edge constraints and assemble the affine reduced right-hand side as `Tᵀ(F − K g)`. Full displacements are recovered as `Tq + g`; prescribed slave values are checked against the offset-inclusive interpolation. A loaded two-link nonzero-offset regression checks backend agreement, constraint satisfaction and equilibrium diagnostics.

This does **not** provide a general MPC facility for arbitrary master counts, arbitrary DOF coefficient rows or general constraint matrices. It also does not return individual Lagrange multipliers; reported reactions are generalized reactions at prescribed independent DOFs. An independently assembled small-system reference and broader mixed fixed/free, multiple-row and reaction-recovery evidence remain outstanding. Do not claim general MPC validation from this implementation.

## Solver-manager matrix-class audit — 2026-12-02

A code-level audit of `solver-manager.ts`, the CST/Q4 sparse kernels and sparse Cholesky confirms that Auto selection is based on total nodal DOFs, not assembled-matrix classification. PCG has positive-diagonal and encountered positive-curvature safeguards, and CST checks rigid-body restraint rank per connected component; these checks are not a global SPD proof. Q4 Auto preconditioning may fall back from IC(0) to Jacobi within the same PCG algorithm, with the reason recorded. This is not a cross-solver or cross-engine fallback.

Capacity dimensions must be distinguished:
- Dense CST/Q4 manager guard: 300 total nodal DOFs.
- Sparse CST/Q4 PCG manager guard: 10,000 total nodal DOFs.
- Q4 sparse-direct Cholesky: additional 2,000 MPC/Dirichlet-reduced free-DOF cap, checked during factorization after assembly/reduction.

Sparse Cholesky is a no-pivot SPD factorization and is not a symmetric-indefinite or nonsymmetric solver. No matrix condition estimate, general matrix-class detector or peak-memory predictor is currently available. See [solver-manager matrix-class audit](solver-manager-matrix-class-audit-2026-12-02.md) and [solver selection policy](solver-selection-policy.md).
