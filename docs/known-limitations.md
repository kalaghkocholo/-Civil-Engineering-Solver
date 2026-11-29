# Known limitations

**Status:** Living engineering register; reviewed against the repository roadmap on 2026-11-29.  
**Scope:** This document records known limits of the currently implemented repository baseline. It is not a complete safety case, product validation report or certification.

## 1. Current implemented scope

The current executable FEM core is a TypeScript implementation focused on 2D, small-strain, linear-elastic continuum analysis using CST and Q4 elements. It includes dense reference solving for small models and experimental sparse iterative paths, with Q4 adaptive refinement and related verification studies.

Implemented benchmark families include circular-hole/Kirsch, elliptical-hole/Inglis, L-shaped re-entrant-corner singularity diagnostics and a two-material interface patch. Their evidence and limitations are recorded in the corresponding benchmark documents and tests.

No second production FEM engine, Rust/WASM engine, C++ engine integration, general CAD/BIM workflow or general 3D continuum solver is claimed by this register.

## 2. Solver and algebra limitations

- Current sparse iterative backends use PCG variants and are appropriate only for suitably constrained symmetric positive-definite reduced systems.
- The existing solver-selection policy is primarily size-threshold based. It does not yet perform comprehensive matrix-class, definiteness, conditioning or memory-budget analysis.
- The dense direct path is a small-model/reference route, not a scalable sparse direct implementation.
- Sparse direct Cholesky/LDLᵀ, general indefinite/nonsymmetric methods, AMG and domain decomposition are future work unless a specific implementation is separately documented.
- A diagonal shift or preconditioner adjustment must not be represented as a general cure for an indefinite or physically singular system.
- Singularity diagnostics are not yet a comprehensive combination of topology/constraint analysis, connected-component checks, rank/factorization evidence and near-zero mode analysis.

## 3. Formulation and physics limitations

- The implemented continuum scope is 2D linear elasticity; it does not imply support for general 3D solids, beams, shells, modal analysis, buckling, transient dynamics, plasticity, geometric nonlinearity, contact or fracture.
- Q4 locking behaviour, especially volumetric/shear locking and distorted-mesh sensitivity, requires dedicated formulation-specific assessment before broad performance claims.
- Mixed formulations, EAS, B-bar/F-bar, MITC, Taylor–Hood, higher-order 3D elements and hourglass-controlled reduced integration are not assumed implemented merely because they appear in the long-term roadmap.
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
- Kirsch and Inglis references describe idealized infinite-plate solutions, while numerical studies use finite domains and discretized boundaries. Domain and geometry effects must remain visible.
- Inglis Q4/CST comparisons share mesh nodes and related numerical infrastructure; they are formulation cross-checks, not independent software validation.
- The L-shaped Williams exponent and finite-radius stress trends are diagnostics affected by finite-domain loading, mesh and sampling choices.
- The material-interface patch is an affine verification case; it is not a debonding, imperfect-interface or general interface-adaptivity validation.
- Cross-solver agreement is only as independent as the formulations, discretizations, boundary conditions, references and algebra libraries used.
- Production evidence for multi-cycle Inglis adaptive comparison and achieved-DOF matching must be inspected before claiming those production studies are complete.
- Observed convergence order is diagnostic and only meaningful for valid refinement sequences, comparable models and appropriate positive error measures.

## 6. Product, data and deployment limitations

- A versioned, engine-neutral canonical model/result schema and stable multi-engine adapter contract are not yet established.
- The current application does not yet provide the complete promised CAD/BIM-to-analysis-model workflow.
- General STEP/IGES, IFC, DXF, Abaqus INP and Nastran import support must be verified per format and supported feature; no broad interoperability claim is made.
- A production Rust/WASM lightweight engine and a C++ heavy engine have not yet been selected or integrated.
- WebGPU rendering, GPU numerical solving, cloud execution and large-scale distributed computing are not established capabilities.
- A complete end-to-end product workflow (model creation/import, mesh, solve, inspect, save/reopen, export and reproducible report) must be assessed separately from the numerical kernel.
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
