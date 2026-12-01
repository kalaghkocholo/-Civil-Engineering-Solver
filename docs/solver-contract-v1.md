# Solver Contract v1 — engine boundary and orchestration

## Status

- Contract version: `1`
- Implementation status: initial registry and orchestration layer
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
- normalized result fields and solver diagnostics
- validation before dispatch

Backend-specific classes, pointers, worker objects, and WASM heap views must not cross this boundary.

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

The browser-facing worker client now exposes `executeSolverRequestInWorker`. It accepts the v1 request plus explicit engine-selection options and returns both the selected-engine decision and normalized result. The current continuum engine is experimental, so callers must deliberately pass `{ allowExperimental: true }` to use it. Existing workspace-specific worker tasks remain available and are not silently migrated to the normalized contract until their result consumers can preserve all required post-processing data.

## Data exchange and future backends

- v1 uses plain typed domain data and SI units; do not pass class instances or backend-owned memory.
- Keep large numerical buffers out of JSON where possible. A future binary transport may use typed arrays and explicit ownership/lifetime rules.
- A Rust/WASM adapter should implement the same request/result boundary and own its internal WASM memory.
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

1. **Done:** registry, deterministic capability selection, orchestration, response-envelope checks, worker endpoint, truss and continuum adapters, tests, and this decision record.
2. Migrate the Q4/CST workspace entry points to the versioned contract without losing integration-point post-processing and report data.
3. Separate the operator representation from the algorithm contract where matrix-free or distributed operators require it.
4. Add a Rust/WASM backend as a second implementation and compare against existing TypeScript reference benchmarks.
5. Define native ABI only when a real native backend is selected.
6. Add multi-backend regression, reproducibility, memory, cancellation, and performance qualification.
7. Consider GPU, PETSc, or MFEM only when measured workloads justify the additional runtime/build complexity.

## Explicit non-goals for v1

- no nonlinear, transient, modal, buckling, contact, or 3D support is implied
- no automatic method switching after a failed solve
- no AI/ML authority over numerical acceptance
- no claim of industrial qualification from interface tests alone
