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
- SuiteSparse AMD 3.3.4 ordering is an explicit opt-in asynchronous C/WASM ordering option for the sparse-direct Q4 path; the existing TypeScript sparse Cholesky kernel still performs factorization and solve. It is not the default and does not silently fall back if its WASM artifact is unavailable. The five-run baseline plus three documentation-triggered full reruns gives eight 12×4 Q4 samples: AMD was slower than RCM in six and faster in two, but had more factor fill in all eight. The timing advantage is not yet repeatable, so the default ordering remains unchanged. Larger/irregular meshes, Worker-inclusive timing and memory qualification remain open.
- The manager counts total nodal translational DOFs (2 × node count) before constraint elimination: dense CST/Q4 is capped at 300 and sparse CST/Q4 PCG at 10,000.
- Q4 sparse-direct Cholesky has an additional 2,000 MPC/Dirichlet-reduced free-DOF cap, enforced by the factorization kernel after assembly and reduction.

The engine manager reports the requested backend, selected backend, DOF count, threshold and reason. It is distinct from the top-level engine registry.

## Failure and fallback policy

The orchestrator does not automatically retry another engine after a numerical failure. Singular/underconstrained models, non-convergence, and backend defects must remain visible. A future fallback policy must be explicit, limited to defined failure classes, and recorded in result provenance.

## Numerical limitations

The current sparse methods are PCG variants and require a suitable symmetric positive-definite reduced stiffness system. They are not general solvers for indefinite or nonsymmetric systems. The policy is based on size, not a condition-number estimate or a proof of PCG suitability. Mesh quality, material contrast, constraints and conditioning still affect convergence.

Dense direct solving is retained as a small-model reference path, not as a claim that it is the best-performing direct method for medium or large systems. A production-scale implementation should evaluate sparse Cholesky/LDLᵀ, GMRES/MINRES and robust AMG/domain-decomposition preconditioners.

## Verification requirements

Engine selection is tested independently from numerical solving. Registry tests cover deterministic selection, experimental gating, explicit engine pinning, response validation, and no silent retry. Numerical qualification remains separate: small Q4/CST patches, Q8 manufactured solutions, benchmark convergence, residual checks, equilibrium, and future cross-engine comparisons are required before production promotion.


## Code-level matrix-class audit (2026-12-02)

The manager's Auto policy is **size-based, not matrix-aware**. It does not inspect the assembled stiffness for symmetry, certify positive definiteness, estimate conditioning, or predict memory/fill before selecting a backend. The routing DOF count is the total nodal count before constraints are eliminated.

CST and Q4 PCG paths contain runtime safeguards (positive diagonal/preconditioner checks, encountered positive-curvature checks and true-residual verification). CST additionally checks rigid-body restraint rank per connected component. These safeguards do not constitute a global SPD proof. Q4 Auto preconditioning may fall back from IC(0) to Jacobi; this is a recorded preconditioner fallback inside PCG, not a change of solver algorithm or engine.

Q4 sparse-direct Cholesky is a no-pivot SPD factorization. It requires positive pivots and is not suitable for symmetric-indefinite or nonsymmetric systems. Its separate 2,000-DOF cap applies to the MPC/Dirichlet-reduced free system; the manager's 10,000-DOF sparse guard applies to total nodal DOFs.

The detailed source audit, diagnostic interpretation and next implementation gates are in [Solver-manager and matrix-class audit](solver-manager-matrix-class-audit-2026-12-02.md).


The contract's `matrixClasses` capability is not a request-time selector: the actual reduced matrix class is determined within the engine after model preparation/assembly. The registry validates the declaration, and the orchestrator validates that a completed result reports a valid class included in the engine's declared capability set. This checks response consistency; it does not prove the reported classification or pre-classify the matrix before dispatch. See [solver contract v1](solver-contract-v1.md) and [the matrix-class audit](solver-manager-matrix-class-audit-2026-12-02.md).
