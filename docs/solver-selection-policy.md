# Solver selection policy

## Scope

Civil separates **engine selection** from **the numerical algorithm selected inside an engine**.

This policy currently covers the versioned FEM engine boundary and the existing 2D linear-elastic CST/Q4/Q8 kernels. It does not select engines for nonlinear material/geometric analysis, contact, modal/dynamic analysis, buckling, mixed formulations or 3D elements.

## Stage 1 — engine selection

The `SolverEngineRegistry` selects among registered engines by declared capabilities:

- Contract version, analysis type, element family, formulation, dimension and requested output quantities must match.
- Actual model DOFs must fit both the request budget and the engine's declared capacity.
- A requested runtime or memory ceiling is accepted only when the engine declares a compatible limit.
- Experimental engines are excluded by default and require explicit opt-in.
- An explicit engine ID pins selection to that engine; it does not silently substitute another engine.
- Lower numeric priority wins; ties are resolved by engine ID for deterministic behavior.
- Every candidate retains its capability mismatch reasons.

The current TypeScript continuum adapter is experimental and remains opt-in until broader verification and qualification are complete.

## Stage 2 — numerical algorithm selection inside the TypeScript engine

The existing `solver-manager.ts` continues to select the current FEM kernel algorithm:

- At or below the configured threshold (default 300 DOFs), use the dense direct kernel.
- Above the threshold, use the experimental sparse iterative kernel.
- The threshold is configurable but cannot exceed the existing 300-DOF dense-kernel limit.
- Explicit dense and sparse requests are honored; the selected kernel enforces its own hard size limit.
- Q4 sparse supports PCG and sparse-direct Cholesky; PCG supports the configured preconditioner.
- SuiteSparse AMD ordering is asynchronous and is only used with the sparse-direct Q4 path.
- Sparse backends currently have a 10,000-DOF guard.

The engine manager reports the requested backend, selected backend, DOF count, threshold and reason. It is distinct from the top-level engine registry.

## Failure and fallback policy

The orchestrator does not automatically retry another engine after a numerical failure. Singular/underconstrained models, non-convergence, and backend defects must remain visible. A future fallback policy must be explicit, limited to defined failure classes, and recorded in result provenance.

## Numerical limitations

The current sparse methods are PCG variants and require a suitable symmetric positive-definite reduced stiffness system. They are not general solvers for indefinite or nonsymmetric systems. The policy is based on size, not a condition-number estimate or a proof of PCG suitability. Mesh quality, material contrast, constraints and conditioning still affect convergence.

Dense direct solving is retained as a small-model reference path, not as a claim that it is the best-performing direct method for medium or large systems. A production-scale implementation should evaluate sparse Cholesky/LDLᵀ, GMRES/MINRES and robust AMG/domain-decomposition preconditioners.

## Verification requirements

Engine selection is tested independently from numerical solving. Registry tests cover deterministic selection, experimental gating, explicit engine pinning, response validation, and no silent retry. Numerical qualification remains separate: small Q4/CST patches, Q8 manufactured solutions, benchmark convergence, residual checks, equilibrium, and future cross-engine comparisons are required before production promotion.
