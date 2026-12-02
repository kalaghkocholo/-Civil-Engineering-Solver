# Solver-manager and matrix-class audit — 2026-12-02

**Scope:** current TypeScript CST/Q4 solver manager, sparse PCG kernels, Q4 sparse-direct Cholesky and the published solver-selection policy.  
**Code inspected:** `src/fem/solver-manager.ts`, `src/fem/plane-stress-cst-sparse.ts`, `src/fem/plane-stress-q4-sparse.ts`, `src/fem/sparse-cholesky.ts`, and their manager/solver verification tests.  
**Decision:** retain current bounded algorithms; do not broaden Auto selection to indefinite/nonsymmetric systems until a matrix-class contract and compatible solver routes exist.

## 1. Actual manager selection logic

The current manager does **not** inspect the assembled stiffness matrix before choosing the backend. It selects by requested backend and the total nodal translational DOF count:

`dofCount = 2 × model.nodes.length`

- Auto selects dense direct when this count is at or below the configured threshold (300 by default).
- Above the threshold, Auto selects the sparse path.
- The threshold cannot exceed 300.
- Explicit dense/sparse requests are honored, then the selected kernel applies its own capacity checks.
- The manager records requested backend, selected backend, DOF count, threshold and a human-readable reason.

This count is made before prescribed DOFs and MPCs are eliminated. It is a conservative capacity-routing value, not the dimension of the final free/reduced system.

The policy does not currently use:
- symmetry defect or matrix structure;
- a positive-definiteness certificate;
- matrix condition estimate;
- material contrast or mesh-quality conditioning indicators;
- estimated factor fill, peak memory or runtime;
- measured solver crossover.

## 2. Capacity limits — distinguish the dimensions

| Path | Limit | Dimension used | Enforcement |
|---|---:|---|---|
| Dense CST/Q4 | 300 DOFs | Total nodal DOFs before constraint elimination | Solver manager before entering dense kernel |
| Sparse CST PCG | 10,000 DOFs | Total nodal DOFs before constraint elimination | Solver manager |
| Sparse Q4 PCG | 10,000 DOFs | Total nodal DOFs before constraint elimination | Solver manager |
| Sparse Q4 direct Cholesky | 2,000 DOFs | MPC/Dirichlet-reduced free-system dimension | Cholesky kernel during factorization, after sparse assembly and reduction |

Therefore, “the sparse backend has a 10,000-DOF limit” is incomplete when describing Q4 sparse-direct Cholesky. The 10,000 limit is the manager's global nodal-DOF guard; Q4 direct Cholesky has an additional 2,000 reduced-free-DOF cap.

These are software capacity guards, not memory estimates or guarantees of numerical convergence below the caps.

## 3. Mathematical compatibility and runtime checks

### CST sparse path

- Uses Jacobi-preconditioned conjugate gradients only.
- Performs a connected-component rigid-body restraint rank check before iteration.
- Rejects non-positive/non-finite reduced diagonal entries.
- Checks the preconditioned residual product and encountered Krylov curvature for positivity.
- Recomputes the true residual before reporting convergence and performs residual replacement when needed.

These are useful safeguards. They do **not** prove that the entire reduced matrix is symmetric positive definite before iteration, and they do not turn PCG into an indefinite/nonsymmetric solver.

### Q4 sparse PCG path

- Supports Jacobi or zero-fill incomplete-Cholesky preconditioning.
- Auto preconditioning attempts IC(0), including its documented preconditioner-only diagonal-shift retries; if IC(0) fails, it retries PCG with Jacobi.
- The fallback reason and selected preconditioner are returned in solver diagnostics.
- PCG checks preconditioner breakdown and non-positive/non-finite curvature encountered along the Krylov sequence, and verifies the true residual before completion.

The IC(0) shift modifies the preconditioner construction, not the assembled physical stiffness matrix. It must not be described as a general diagonal regularization of a singular/indefinite physical model.

This IC(0)-to-Jacobi fallback is a **preconditioner fallback within the Q4 PCG path**. It is not a switch to another solver algorithm or engine. The orchestrator still does not silently retry another engine after a numerical failure.

### Q4 sparse-direct Cholesky

- Consumes the lower-triangular representation of the reduced symmetric stiffness.
- Uses no numerical pivoting.
- Requires positive finite diagonal entries and positive pivots above a scale-relative threshold.
- Rejects non-positive or numerically singular pivots.
- Supports Natural, RCM, a transparent exact minimum-degree heuristic, and a validated precomputed SuiteSparse AMD permutation.

Cholesky success is evidence for the particular factorization and ordering; it is not a general matrix-class service. Indefinite and nonsymmetric systems require other algorithms.

## 4. What the current diagnostics establish — and what they do not

| Diagnostic | Establishes | Does not establish |
|---|---|---|
| Per-component rigid-body restraint rank check | Tested 2D rigid-body modes are restrained for the component model | Full matrix rank or absence of every internal mechanism/zero-energy mode |
| Positive diagonal checks | No non-positive/non-finite diagonal was encountered | Positive definiteness of the full matrix |
| PCG positive-curvature checks | Encountered Krylov directions had positive finite curvature | A global SPD certificate for all directions |
| IC(0) positive-pivot checks | The chosen incomplete factorization could be constructed with the configured shifts | Physical stiffness positive definiteness or model validity |
| Sparse Cholesky positive pivots | The selected no-pivot factorization completed for that ordering | Suitability for indefinite/nonsymmetric matrices or universal conditioning |
| Algebraic residual and force/moment balance | The computed algebraic solution satisfies the reported numerical checks | Small discretization error, correct physical idealization or validation against reality |

## 5. Verified policy tests and evidence

- `src/fem/solver-manager.test.ts`: threshold routing, explicit backend requests, capacity guards, incompatible Q4 algorithm options, PCG and Cholesky manager routes, AMD asynchronous requirement.
- `src/fem/plane-stress-cst-sparse.test.ts`: CST dense/sparse agreement, loads, rigid-body and iterative-control rejection.
- `src/fem/plane-stress-q4-sparse.test.ts`: Q4 dense/sparse agreement, IC(0)/Jacobi behavior, Cholesky path, plane strain, constraints and mechanism rejection.
- `src/fem/sparse-cholesky.test.ts`: factorization and ordering kernel tests.
- `src/fem/benchmarks/q4-sparse-solver-comparison.test.ts` and `q4-sparse-ordering.test.ts`: selected SPD performance/ordering fixtures.
- Production interpretation: [Q4 solver evidence review](production-evidence-review-2026-11-29.md).

The tests and production fixtures establish behavior only for the stated models and matrix paths. They do not qualify a universal sparse solver.

## 6. Required next engineering increments

1. Define a typed matrix/operator structural summary that distinguishes known symmetry from unverified symmetry and records how the evidence was obtained.
2. Add explicit solver compatibility rules for SPD, symmetric-indefinite and nonsymmetric systems; do not infer matrix class solely from element family or DOF count.
3. Add synthetic and FEM-derived test matrices covering SPD, singular, indefinite and nonsymmetric cases, with expected acceptance/rejection behavior.
4. Separate “preflight evidence” from “factorization/iteration outcome”; report uncertainty rather than claiming a proof where no proof exists.
5. Add robust sparse LDLᵀ and/or LU only after theory, pivoting, failure semantics and benchmark fixtures are defined.
6. Keep PCG restricted to supported SPD cases; do not automatically route a PCG breakdown to an incompatible method.
7. Extend performance studies to include memory where measurable, achieved reduced DOFs, fill, iterations, residual, equilibrium and predeclared QoIs.

No code algorithm was changed by this audit. The current bounded solver routes remain in place while the compatibility contract is designed.


## 7. Contract capability consistency checkpoint

The v1 contract already declares `SolverCapabilities.matrixClasses` and reports `solverDiagnostics.matrixClass`, but before the follow-up hardening the registry only validated that the capability field was an array and the orchestrator did not validate the returned matrix class. The request itself has no pre-dispatch matrix-class field, correctly reflecting that the reduced operator is not known until engine model preparation/assembly.

The follow-up implementation is committed as `edba753b34e10281f5bab95af397a183d98911dd`; CI [46830301448](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46830301448) passed TypeScript validation, unit/integration tests and production bundling. It:
- requires at least one recognized matrix-class capability at engine registration;
- rejects unknown capability labels;
- checks that every completed result reports a recognized matrix class declared by that engine;
- returns an explicit `invalid-solver-engine-response` failure when the declaration and result disagree.

This closes a contract-consistency gap only. It does not add matrix classification, positive-definiteness certification or new numerical algorithms. Those remain the next solver-architecture tasks.


## 8. Matrix-class evidence provenance

The built-in TypeScript continuum and truss adapters previously emitted `matrixClass: "spd"` without recording whether this was observed or assumed. They now add the optional v1 field `matrixClassBasis: "formulation-assumption"`. The label describes the expected operator class for the supported linear-elastic formulation under adequate restraint and valid material assumptions; it does not certify positive definiteness of the assembled/reduced matrix.

The orchestrator validates recognized basis labels when supplied. The field remains optional in v1 for external-adapter compatibility. `factorization-observed` and `structural-verification` are reserved vocabulary only; no built-in solver currently claims either. The next step, if required, is an actual independent symmetric/positive-definiteness verification mechanism with defined scaling and failure semantics.
