# AMD ordering qualification plan

**Status:** the TypeScript adapter boundary and its contract tests are implemented; the pinned SuiteSparse C/WASM module, sparse-Cholesky integration, and matched AMD benchmark remain pending.  
**Scope:** symmetric positive-definite reduced Q4 stiffness matrices used by sparse-direct Cholesky.

## 1. Findings

- The current `minimum-degree` implementation in `src/fem/sparse-cholesky.ts` is an exact graph minimum-degree heuristic with explicit clique fill. Its source comment correctly states that it is not AMD. It is computationally expensive and must not be renamed or reported as AMD.
- SuiteSparse provides a separate C package named AMD. The stable SuiteSparse package exposes `amd_order` and `amd_l_order`, accepts compressed-column structure (`Ap`, `Ai`), and returns a symmetric permutation. The AMD routine reads the sparsity pattern, not matrix values; for nonsymmetric structural input it orders the symmetrized pattern (A+A^T).
- The SuiteSparse AMD source declares SPDX `BSD-3-clause`; the stable package's `AMD/Doc/License.txt` confirms the BSD 3-clause conditions. A selected release must still be pinned and its exact license file retained in the repository before vendoring or distributing source/binaries.
- SuiteSparse release v7.14.1 (2026-09-12) lists AMD 3.3.4. Use a tagged stable release rather than the moving `dev` branch for a reproducible integration.
- AMD is a fill-reducing ordering heuristic, not a guarantee that every matrix will have lower fill or lower wall-clock time. Ordering cost must be included separately and in total-solve timing.

## 2. Candidate integration

**Preferred candidate for a future native/WASM adapter:** SuiteSparse AMD 3.3.4, pinned to a tagged SuiteSparse release and compiled as a small C/WASM module exposing only the AMD ordering API.

Expected adapter contract:
1. Input: reduced symmetric sparsity pattern in validated CSC form, dimension and index width.
2. Output: permutation (p), inverse permutation (p^{-1}), status and AMD statistics.
3. Cholesky path: form (P K P^T), permute the right-hand side (P f), factor/solve, then recover (x=P^T y).
4. Validate that the permutation is a bijection over ([0,n)), all indices are in range, and the returned ordering is deterministic for a fixed version/configuration.

The adapter must be independent of the numeric Cholesky implementation. AMD computes an ordering; it does not replace factorization.

**Not selected for production integration at this point:**
- `scikit-sparse` is a Python/SciPy wrapper and is useful as an external research/reference route, not as a browser TypeScript runtime dependency.
- Eigen exposes `AMDOrdering` and `SimplicialLLT`; this is a plausible C++ engine candidate, but it introduces Eigen's separate MPL-2.0 licensing review and does not provide a reason to replace the current TypeScript solver before a native-engine decision.
- The project's existing exact minimum-degree heuristic is retained only as a labelled comparison baseline.


## 2.1 Implemented adapter boundary (2026-11-30)

`src/fem/suitesparse-amd-adapter.ts` now defines a deliberately narrow, version-pinned boundary for SuiteSparse AMD 3.3.4:

- Converts the solver's lower-triangular sparse row maps into a sorted, duplicate-free, structurally symmetric CSC pattern for `amd_order`.
- Omits diagonal entries and numerical zeros because AMD orders the graph pattern rather than matrix values.
- Enforces the signed 32-bit index/nonzero limits for the planned `amd_order` interface.
- Requires the native/WASM shim to identify itself as exactly version 3.3.4.
- Validates status, output length, permutation bijection, inverse permutation and the optional 20-entry `AMD_INFO` array.
- Exposes selected AMD diagnostics without treating estimated factor nonzeros as measured Cholesky fill.

`src/fem/suitesparse-amd-adapter.test.ts` uses a contract stub to test CSC construction, invalid inputs, version pinning, permutation validation, status propagation and statistics decoding. These tests validate the TypeScript boundary only; the stub is not the SuiteSparse algorithm and does not constitute a real AMD execution.

The next substep is to build and check in a reproducible SuiteSparse AMD 3.3.4 C/WASM shim with its exact BSD-3-Clause license, then connect the returned permutation to the sparse Cholesky solve and the existing ordering benchmark. Until that is done, production ordering choices remain Natural/RCM/exact-minimum-degree as currently implemented.

## 3. Benchmark protocol

Compare these ordering paths on the *same assembled reduced matrices*:
- Natural;
- RCM;
- current exact minimum-degree heuristic (labelled exactly as such);
- SuiteSparse AMD 3.3.4.

For every matrix, record:
- matrix dimension, input nonzeros and graph/topology descriptor;
- ordering runtime, factorization runtime, triangular-solve runtime and total time separately;
- Cholesky factor nonzeros and fill-in;
- peak resident memory where the runner can measure it, plus ordering workspace if available;
- factor and solve relative residuals;
- free-DOF residual, normalized global force and moment balance;
- displacement/reaction differences and predeclared quantities of interest;
- permutation validation and solver exit status.

Use at least the existing five structured sizes and both affine-patch/cantilever fixtures, then add an irregular/unstructured graph before drawing a default-ordering conclusion. Run one warm-up and at least five measured repetitions. Keep runner, compiler, WASM/native target, version and build flags in the artifact.

## 4. Acceptance gates

1. Unit tests: identity, path, star, disconnected, dense-row and small mesh graphs; valid CSC with sorted/unsorted and duplicate input handling according to the wrapper contract; 32-bit boundary checks.
2. Permutation tests: bijection, inverse correctness, (P K P^T) symmetry and numerical equivalence after solution unpermutation.
3. Numeric tests: SPD fixtures solve successfully; relative residual (le 10^{-8}); normalized force/moment equilibrium (le 10^{-8}); QoI difference (le 10^{-6}) against the unpermuted baseline on well-conditioned fixtures.
4. Performance tests: ordering time and total solve time both reported. AMD is not promoted merely because fill-in decreases.
5. Packaging/license: exact upstream release pinned; BSD-3-Clause notice and disclaimer included; no upstream endorsement implied; generated WASM binary reproducibly built in CI.

## 5. Decision

Do not implement a home-grown algorithm and call it AMD. Keep the current RCM sparse-direct path and IC(0)-PCG baseline unchanged. The next AMD task is a pinned SuiteSparse AMD prototype and a matched ordering benchmark, preferably as a separate adapter. No solver default changes until the benchmark shows a repeatable total-time or memory benefit across representative topologies.

## Sources

- SuiteSparse AMD API and permutation semantics: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/stable/AMD/Include/amd.h
- SuiteSparse AMD BSD-3-Clause license: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/stable/AMD/Doc/License.txt
- SuiteSparse releases and package versions: https://github.com/DrTimothyAldenDavis/SuiteSparse/releases
- AMD algorithm paper: Amestoy, Davis & Duff (2004), Algorithm 837, https://doi.org/10.1145/1024074.1024081
- Eigen AMD ordering API (alternative C++ route): https://libeigen.gitlab.io/eigen/docs-master/classEigen_1_1AMDOrdering.html
