# Solver Contract v1 — engine boundary and orchestration

## Status

- Contract version: `1`
- Implementation status: v1 registry, orchestration, worker endpoint, truss adapter, continuum adapter, CST/Q4 workspace migrations and Q8 Worker migration
- Current production posture: TypeScript truss and continuum adapters remain experimental and opt-in
- Branch policy: changes are integrated directly on `main`; no feature branch is required

## Architectural decision

Civil follows three complementary patterns used by mature scientific-computing systems:

1. **PETSc-style uniform solver interface:** a stable request/result boundary separates the analysis caller from a concrete numerical engine.
2. **Ansys-style explicit, explainable selection:** engine choice is capability-based, deterministic, and reported to the caller.
3. **MFEM-style backend extensibility:** the engine boundary does not prescribe CPU, GPU, WASM, native, assembled, or matrix-free implementation details.

These are architectural influences, not claims that Civil implements the full capabilities of those products.

## Four independent layers

1. **FEM formulation and model preparation** — geometry, material, element family, integration, constraints, loading, and assembly/operator construction.
2. **Operator representation** — assembled sparse/dense matrices or future matrix-free operators. This is not the same decision as choosing a solver engine.
3. **Numerical algorithm inside an engine** — direct or iterative methods, ordering, preconditioning, factorization, and convergence control.
4. **Engine orchestration** — capability matching, resource policy, deterministic selection, provenance, and explicit failure reporting.

The existing `solver-manager.ts` remains responsible for the internal dense/sparse algorithm choices of the current TypeScript FEM kernels. The new registry selects an engine; it does not replace or duplicate that manager.

## Version 1 boundary

The existing `solver-contract.ts` is the canonical v1 boundary:

- SI units at the engine boundary
- versioned model and request envelopes
- explicit analysis family and formulation
- requested quantities and numerical tolerances
- DOF/runtime/memory resource limits
- declared engine capabilities
- normalized result fields, integration-point element states, solver diagnostics, and portable solver preferences
- validation before dispatch

Backend-specific classes, pointers, worker objects, and WASM heap views must not cross this boundary.

### Q4 element-formulation semantics

For Q4 requests, the optional `elementFormulation` field identifies the strain-displacement formulation, not the physical plane-stress/plane-strain assumption. The Rust/WASM prototype supports:
- `plane-stress` with `standard` (or `auto`, which resolves to `standard`);
- `plane-strain` with explicitly requested `bbar` only.

The Rust adapter rejects plane-strain requests that omit `elementFormulation: "bbar"`, and every completed result echoes the actual formulation in `results.elementFormulation`. The TypeScript continuum engine declares its Q4 element-formulation capabilities separately and does not claim B-bar support. A request requiring B-bar must not be routed to an engine that has not declared that capability.

## Registry and selection policy

`SolverEngineRegistry` provides:

- unique engine IDs
- immutable capability snapshots at registration time
- optional deterministic priority (lower value wins; engine ID breaks ties)
- enable/disable registration
- explicit engine pinning
- exclusion of experimental engines by default
- capability mismatch reasons for every candidate

`executeSolverRequest` validates the request, selects one eligible engine, invokes it, checks response identity and numerical diagnostics, and attaches selection provenance.

**There is no silent retry after a numerical failure.** A second engine can produce a different numerical path and must not hide a singular model, convergence failure, or backend defect. Any future fallback policy must be explicit, constrained to well-defined failure classes, and visible in the returned provenance.

The current TypeScript truss and continuum adapters declare themselves experimental. They are therefore only selected when the caller explicitly passes `{ allowExperimental: true }`. The truss adapter wraps the existing dense small-model kernel (300-DOF ceiling); the continuum adapter wraps the current CST/Q4/Q8 kernels. This is a safety gate, not a statement that existing verified benchmark cases are invalid.

## Worker execution

The browser-facing worker client exposes `executeSolverRequestInWorker`. The truss, CST, Q4 and Q8 workspaces execute through the versioned Solver Contract and common Worker/Registry path (`solveTrussWithContractInWorker`, `solveCSTWithContractInWorker`, `solveQ4WithContractInWorker` and `solveQ8WithContractInWorker`), respectively. CST carries one constant-strain centroid state per triangle, including its signed Jacobian determinant, physical centroid, stress, strain, area, and equivalent stress. Q4 carries all four Gauss-point states per element, including natural coordinates, Jacobian determinant, physical position, stress, strain, and equivalent stress. Both paths preserve solver selection and diagnostics, then reconstruct their existing workspace result shapes so contour plotting, stress recovery, error estimation, equilibrium checks, and engineering reports remain compatible. The TypeScript truss/continuum engines remain experimental; workspace capability gates require explicit opt-in. The Q8 workspace is present, but the Q8 kernel remains experimental and opt-in. The Registry independently enforces engine and model-formulation maturity before dispatch.

## Data exchange and future backends

- v1 uses plain typed domain data and SI units; do not pass class instances or backend-owned memory.
- Keep large numerical buffers out of JSON where possible. A future binary transport may use typed arrays and explicit ownership/lifetime rules.
- The Rust/WASM Q4 adapter implements the same request/result boundary for the named plane-stress standard-Q4 and plane-strain B-bar cases and owns its internal WASM memory. It is registered in the common Solver Registry at lower priority, remains experimental and requires explicit engine selection plus opt-in; it is not production-qualified. Unsupported features are rejected rather than silently approximated.
- A native C/C++ adapter should use a narrow, versioned ABI with explicit ownership and status codes.
- PETSc/MFEM integration remains a later backend decision after representative benchmark and licensing/build assessment.
- WASI and browser WebAssembly are distinct deployment targets; do not assume a server-side WASI component is directly callable from the browser.

## Numerical acceptance and provenance

A backend may report `completed` only with finite, non-negative residual/runtime diagnostics and `converged: true`. The orchestrator also verifies request/model identity and engine identity/version. It does not certify the physical correctness of a model or replace verification and validation.

The normalized result should preserve:
- selected engine ID and version
- numerical method and matrix class
- residual and force-balance metrics
- iteration count and runtime where available
- explicit failure or stop reason

Engineering verification remains independent: patch tests, manufactured solutions, benchmark comparisons, equilibrium checks, mesh convergence, and cross-engine comparisons are required before promoting a new engine from experimental to production.

## Implementation roadmap

1. **Done:** registry, deterministic capability selection, orchestration, response-envelope checks, worker endpoint, truss and continuum adapters, and Q4 workspace migration with integration-point preservation.
2. **Done:** migrate CST workspace through the versioned contract, preserving its constant-strain element state, solver selection, equilibrium diagnostics, and existing post-processing/report data.
3. **Done:** route Q8 Worker solves through the versioned contract; preserve requested 3×3/5×5 quadrature, boundary quadrature, Jacobian override policy, every Gauss-point state, sparse ordering and factorization diagnostics. An experimental Q8 UI workspace is present; broader geometry, distorted-mesh and intended-use qualification remain open.
4. Separate the operator representation from the algorithm contract where matrix-free or distributed operators require it.
5. **Partially complete:** the isolated Rust/WASM Q4 prototype implements the contract-v1 adapter and has passed named element/global, load, patch, plane-stress/plane-strain B-bar MMS, Node Worker, Chromium Worker and cross-engine convergence checks. Remaining qualification includes deployed CSP/non-root base path, distorted-mesh MMS, independent stress/energy QoI comparisons, measured memory/performance, enforceable resource budgets and cancellation semantics. Do not register it as a production engine until those gates and independent review pass.
6. Define native ABI only when a real native backend is selected.
7. Add multi-backend regression, reproducibility, memory, cancellation, and performance qualification.
8. Consider GPU, PETSc, or MFEM only when measured workloads justify the additional runtime/build complexity.

## Explicit non-goals for v1

- no nonlinear, transient, modal, buckling, contact, or 3D support is implied
- no automatic method switching after a failed solve
- no AI/ML authority over numerical acceptance
- no claim of industrial qualification from interface tests alone

## Shared continuum post-processing

`src/fem/solver-postprocess.ts` projects completed Solver Contract v1 results into a family-agnostic, read-only view for CST, Q4 and Q8:

- common node, displacement and reaction records
- common element topology and material identity
- raw integration-point stress, strain, natural coordinates, Jacobian determinant and physical position
- solver diagnostics, equilibrium metrics, solver details and engine provenance
- common nodal displacement/reaction scalar fields and integration-point stress/strain scalar fields

The view enforces family-specific integration-point counts (one for CST, four for Q4, and nine or twenty-five for Q8), checks entity coverage and finite values, and retains the original point order. It does **not** extrapolate, average, smooth, or recover stresses to nodes. Existing CST/Q4 recovery algorithms remain separate, explicitly labelled operations; Q8 nodal recovery is not implied by this shared projection. Arithmetic element summaries and contour interpolation are also intentionally outside this raw-data adapter until their numerical meaning and discontinuity handling are specified.


## CST and Q4 workspace integration

The CST and Q4 contract-backed solve entry points now retain the original normalized model envelope and completed result envelope alongside the backward-compatible workspace result projection. The common post-processing view is consumed by:

- CST displacement contour values (from normalized nodal DOFs)
- CST element-field contour samples (from the raw centroid integration-point record)
- Q4 Gauss-mode element contour values (an explicitly named arithmetic sample mean over the four raw Gauss-point values)
- a shared raw integration-point inspector in both workspaces
- engineering report tables containing normalized raw integration-point coordinates, Jacobian determinants, stress and strain values

The arithmetic sample mean is a display reduction only. It is not a quadrature-weighted element average, an extrapolated nodal field, or an error estimate. CST/Q4 extrapolation, region-aware averaging and SPR recovery remain separate algorithms with their own method labels and limitations. The shared raw inspector reports SI values and never modifies or replaces those recovery outputs.


## Matrix-class capability enforcement

Version 1 keeps matrix-class selection inside the engine because the actual reduced operator is not known at request construction time. An engine declares the matrix classes it can return in `SolverCapabilities.matrixClasses`; a completed result reports the observed/claimed class in `results.solverDiagnostics.matrixClass`. The registry validates that the declaration is non-empty and uses supported class labels. The orchestrator now rejects a completed result if its reported class is invalid or is not included in that engine's declared capability set.

This is a **result/capability consistency check**, not a pre-dispatch matrix classifier and not proof that the engine's classification is mathematically correct. The current TypeScript adapter declares and reports `spd`; its numerical limitations and runtime checks are documented in [solver-manager matrix-class audit](solver-manager-matrix-class-audit-2026-12-02.md). A future engine that supports additional classes must declare them and provide its own compatible algorithm and verification evidence.


## Matrix-class evidence basis

The `solverDiagnostics.matrixClassBasis` field is additive and optional in contract v1 to preserve compatibility with existing external adapters. Built-in TypeScript continuum and truss adapters now report `formulation-assumption` alongside `matrixClass: "spd"`. This explicitly records that SPD is the expected operator class under the supported linear-elastic formulation and restraint assumptions; it is **not** a global positive-definiteness certificate or an independent structural verification.

The orchestrator validates the basis label when it is present. Reserved labels `factorization-observed` and `structural-verification` must not be used until the corresponding checks are implemented and documented. Engines that do not provide the optional field remain accepted for v1 compatibility, but their evidence basis is unreported and must not be inferred.
