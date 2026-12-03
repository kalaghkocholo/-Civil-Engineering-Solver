# Civil Scientific & Engineering Requirements

**Status:** Governing product requirements and engineering direction  
**Adopted:** 2026-11-30  
**Repository:** `kalaghkocholo/-Civil-Engineering-Solver`  
**Development rule:** Continue directly on `main`; do not create development branches.  
**Related governing documents:**
- [Verification, Validation & Qualification Plan](civil-verification-validation-qualification-plan.md)
- [Master Development Roadmap](civil-master-development-roadmap.md)
- [Engineering research roadmap](engineering-research-roadmap.md)
- [Numerical method and verification policy](numerical-method-and-verification.md)
- [Known limitations](known-limitations.md)
- [Solver Scope, Engine Selection & Adaptive Error Policy](civil-solver-scope-and-adaptivity-policy-fa.md)

## 1. Product mission

Develop Civil Engineering Solver (Civil) into a dependable, independently assessable computational mechanics application that can solve clearly defined classes of university and engineering problems and produce reproducible, technically defensible evidence.

The practical user goal is that, when an instructor requests analysis using a recognized finite-element program (for example Abaqus, ANSYS, MSC Nastran or another accepted tool), a Civil analysis may be submitted instead **when the instructor permits it and when the exact problem lies within Civil's documented qualified scope**. Civil must provide the model, assumptions, formulation, numerical settings, verification evidence, reference comparisons, limitations and reproducibility package needed for an informed review.

This is a capability-by-capability objective. It is not a claim that Civil currently replaces commercial FEA software, is universally equivalent to it, is certified, or is suitable for safety-critical design.

## 2. Core product principles

1. **Evidence before claims.** A feature is not qualified merely because code exists, a UI exposes it, a solver converges, or another program gives a similar answer.
2. **Intended-use boundaries.** Every qualified capability must state supported physics, geometry, element formulations, loads, constraints, numerical limits and exclusions.
3. **Verification, solution verification and validation are distinct.** They must be separately planned and reported.
4. **Independent references.** Use analytical solutions, manufactured solutions, patch tests, published benchmarks, independent implementations and experimental data as appropriate. Agreement between two codes alone is not proof of truth.
5. **No silent engineering decisions.** Automatic choices must be visible, explainable, recorded and overridable where safe.
6. **Engine neutrality.** Civil owns the engineering model, contracts, orchestration, quality assessment, post-processing and reporting. Numerical engines are replaceable backends.
7. **Reproducibility.** Preserve exact model input, mesh, solver options, versions, tolerances, output data and run provenance.
8. **Honest limitations.** Detect unsupported or out-of-qualified-scope problems and warn or refuse rather than imply confidence.
9. **Local-first execution.** A second engine must not require a third-party hosted website or SaaS. Browser WebAssembly, a local desktop process and an optional Civil-controlled server are possible deployment modes.
10. **No universal best solver or element.** Selection depends on physics, matrix class, mesh, quantity of interest, accuracy and resource constraints.

## 3. Intended users and operating modes

Civil shall support three levels of solver control:

### 3.1 Auto (default)

Civil inspects the model and recommends/selects a compatible analysis formulation and numerical route using explicit capability rules and diagnostics. It must not optimize only for speed.

The decision process should consider:
- a fail-closed preflight check of analysis type, physical scope, dimensionality and supported element family;
- analysis physics and dimensionality;
- material law and kinematic assumptions;
- element family and formulation validity;
- mesh quality and distortion;
- constraint structure and rigid-body modes;
- assembled matrix properties (symmetric/unsymmetric, positive definite/indefinite where established);
- system size, sparsity, estimated memory and available execution resources;
- solver/preconditioner mathematical compatibility;
- convergence and verification requirements.

Every automatic decision must be recorded with a reason, relevant evidence, warnings, engine and version. If the matrix class or model suitability is uncertain, Civil must not guess silently.

### 3.2 Assisted

Civil presents a recommended setup and its rationale. The engineer confirms or modifies it before execution. This is appropriate for teaching, review and engineering workflows where the method itself matters.

### 3.3 Expert

An experienced user can select supported formulations, element options, solver, preconditioner, tolerances, load stepping and adaptivity controls. Civil still validates combinations, explains incompatibilities and records overrides. It must reject mathematically invalid combinations rather than allowing a knowingly unsuitable method.

## 4. Functional requirements

### 4.1 Model definition and pre-processing

The long-term product shall provide:
- versioned project and model schemas;
- explicit unit system and dimensional consistency;
- geometry, material, section, element and mesh entities with stable IDs;
- boundary conditions, multipoint constraints and load definitions;
- load cases, combinations and analysis steps;
- mesh-quality checks and invalid-element detection;
- model connectivity and unconstrained/underconstrained component diagnostics;
- explicit distinction between idealization assumptions and physical input;
- import/export adapters only where their semantics and limitations are documented.

A model imported from CAD/BIM is not automatically a valid FEM model. Geometry healing, idealization, material assignment, meshing and boundary-condition interpretation remain controlled engineering steps.

### 4.2 Physics and analysis scope

The development sequence is evidence-gated. Candidate future families include:
- 2D linear elasticity: plane stress and plane strain;
- axisymmetric linear elasticity;
- 3D solid elasticity;
- beam, plate and shell mechanics;
- modal and eigenvalue analysis;
- linear and nonlinear buckling;
- transient and frequency-domain dynamics;
- material and geometric nonlinearities;
- contact and friction;
- fracture, damage and cohesive models;
- thermal and other coupled multiphysics only after their own requirements and verification plans exist.

Listing a candidate family here does not mean it is implemented or qualified.

### 4.3 Element formulation library

Candidate families include CST/T3, Q4, T6, Q8/Q9, TET4/TET10, HEX8/HEX20, beam, plate and shell elements.

Each formulation requires its own documented:
- interpolation and shape functions;
- DOF layout and coordinate transformations;
- numerical integration rule;
- constitutive assumptions and strain-displacement operator;
- stiffness/mass/geometric-stiffness formulation as applicable;
- stress/strain recovery conventions;
- stability and consistency assumptions;
- locking, hourglass, distortion and zero-energy-mode limitations;
- element-level, patch, convergence and benchmark evidence.

Alternative formulations (for example B-bar, assumed strain, EAS, incompatible modes or reduced integration) are separate formulations with separate evidence. No formulation may be advertised as a universal cure for locking.

### 4.4 Numerical solver infrastructure

The solver manager shall become matrix- and problem-aware. Candidate backends include:
- sparse direct Cholesky for suitable symmetric positive-definite systems;
- symmetric-indefinite LDLᵀ where supported;
- sparse LU for general nonsymmetric systems;
- CG/PCG only for suitable SPD systems;
- MINRES for suitable symmetric-indefinite systems;
- GMRES and related Krylov methods for general systems;
- suitable preconditioners such as Jacobi, ILU, incomplete factorization, AMG and domain decomposition;
- Lanczos/LOBPCG and specialized libraries for eigenproblems;
- Newton-family and safeguarded nonlinear algorithms for nonlinear equilibrium.

Compatibility must be enforced. For example, PCG must not be routed to an indefinite or nonsymmetric system without a mathematically valid reformulation. A diagonal shift must not be presented as a general cure for physical singularity or indefiniteness.

### 4.5 Mesh, adaptivity and error assessment

Civil shall progressively support mesh-quality metrics, local refinement, persistent parent/child topology, nonconforming constraints, h/p/hp strategies and robust transfer of solution fields.

Error indicators must be labeled according to what they actually provide:
- recovery-based indicators (such as SPR/ZZ);
- residual-based estimators;
- equilibrated stress/flux estimators;
- goal-oriented dual-weighted indicators.

An indicator is not a certified error bound unless its mathematical assumptions and bound have been established for the relevant problem. The current Q4 ZZ/SPR-plus-interior-jump indicator is heuristic-only, excludes Neumann boundary residuals, material-interface jumps, body-force equilibrium residuals and data oscillation, and must never be reported as a guaranteed upper bound. Spatial priority weighting is not goal-oriented adaptivity. See the governing [Solver Scope and Adaptivity Policy](civil-solver-scope-and-adaptivity-policy-fa.md).

### 4.6 Results and post-processing

Civil shall own a common post-processing pipeline independent of the selected solver engine. Depending on the qualified analysis family, outputs may include:
- displacement and deformed shape;
- reactions and applied-load resultants;
- strain and stress tensors, principal values and invariants;
- element and integration-point fields, with recovery/interpolation method disclosed;
- beam forces, shell resultants, modal shapes and dynamic histories;
- path, section, time-history and frequency plots;
- mesh and contour visualizations;
- convergence and error-indicator histories;
- comparison plots across meshes, engines, load steps or model variants.

The report must distinguish raw integration-point quantities from extrapolated, averaged, smoothed or nodal-recovered values. Contour appearance must never conceal singularities or unsupported extrapolation.

### 4.7 Engineering report and reproducibility package

Each analysis should produce:
1. engineering report: objective, model, assumptions, materials, loads, supports, mesh, formulation, solver and results;
2. numerical quality report: residuals, force/moment balance, convergence, mesh study, warnings and verification evidence;
3. reproducibility manifest: Civil version, engine and library versions, model/schema version, exact input, mesh, options, execution environment and output hashes;
4. machine-readable result data and plots suitable for independent review.

PDF/report polish is secondary to traceable and correct underlying data.

## 5. Engine architecture requirements

Civil shall use a versioned, engine-neutral model/results contract. The contract must define:
- unit conventions and coordinate systems;
- stable entity IDs and connectivity;
- element types, formulations and local/global DOF ordering;
- boundary conditions, MPC and constraint semantics;
- load definitions and sign conventions;
- material models and state variables;
- stress/strain tensor ordering and shear convention;
- integration-point, element and nodal result locations;
- extrapolation/recovery metadata;
- solver settings, convergence status and diagnostics;
- engine identity, version, capabilities and provenance.

The application must not expose an engine's internal API directly to UI components. A capability registry shall advertise which physics, elements, formulations, solver classes and execution modes each engine actually supports.

### 5.1 Second-engine strategy

Do not rewrite all numerical infrastructure from scratch and do not prematurely commit to a library based only on reputation. Build a controlled prototype and compare at least:
- MFEM;
- deal.II;
- MOOSE (as a framework/reference architecture, not assumed to be a drop-in backend);
- PETSc and hypre as numerical solver infrastructure;
- SLEPc for eigenvalue problems where needed.

The selection study must include a common benchmark suite, accuracy, robustness, memory, performance, maintainability, integration cost, parallel support, local/offline execution, dependency and license review. MFEM is a serious C++ prototype candidate, not a pre-approved universal answer.

### 5.2 Deployment

Supported target modes may include:
- browser Worker + WebAssembly for bounded workloads;
- local desktop/native process for heavier local workloads;
- optional Civil-controlled server for remote or distributed execution.

A third-party external computation website is not a required architectural dependency. Resource thresholds must be benchmark-derived, not guessed.

## 6. Capability status vocabulary

Every capability in the UI and documentation must use one of these states:
- **Implemented:** code exists and basic tests exercise it.
- **Verified for stated cases:** required code-verification evidence passed for named cases.
- **Solution-verified for stated cases:** numerical error and convergence evidence meets declared criteria for named quantities of interest.
- **Validated for stated use:** comparison with relevant physical/experimental observations has been assessed and documented.
- **Qualified for intended use:** all defined acceptance gates for the stated scope have passed and limitations are published.
- **Experimental:** available for controlled evaluation but not a generally qualified capability.
- **Unsupported:** not implemented or explicitly outside scope.

These labels are not interchangeable. Passing ordinary CI does not automatically advance a feature to a higher status.

## 7. Non-functional requirements

- deterministic and reproducible execution where practicable;
- safe input validation and explicit failure modes;
- bounded memory and runtime with cancellation and progress reporting;
- structured diagnostics rather than opaque solver errors;
- testable interfaces and separation of domain, engine, orchestration and presentation;
- numerical precision and tolerance policies documented per analysis family;
- accessibility and understandable engineering terminology;
- license and third-party notice compliance;
- security review for imported projects and any server execution;
- performance benchmarking without sacrificing numerical evidence.

## 8. Out-of-scope claims

Until supported by evidence, Civil must not claim:
- full equivalence to Abaqus, ANSYS or Nastran;
- universal validity for arbitrary structural/mechanical problems;
- certification or regulatory approval;
- safety-critical design suitability;
- experimental validation based only on numerical benchmarks;
- guaranteed error bounds from heuristic indicators;
- scalability based only on theoretical library capability.

## 9. Product success criterion

The primary success criterion is not the number of implemented features. It is the number of clearly bounded engineering problem classes for which Civil can produce a correct, independently checked, reproducible and reviewable analysis package.

A student or engineer should be able to submit a Civil solution when the instructor/client permits the tool and the problem falls within the documented qualified scope. The report must make it possible for the reviewer to inspect the model assumptions, numerical method, verification evidence, reference comparison and limitations.
