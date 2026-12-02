# AMD ordering qualification plan

**Status:** the pinned C/WASM build, Worker bridge, generic sparse-Cholesky integration, Q4 benchmark harness and real Chromium Worker smoke are implemented. The dedicated workflow now acquires an Ubuntu runner and installs the pinned Emscripten SDK. Initial executions reached SuiteSparse CMake and failed because the optional no-BLAS configuration left `BLA_VENDOR` unset in upstream `SuiteSparse__blas_threading.cmake`; `build.sh` now supplies metadata-only `BLA_VENDOR=Generic` while BLAS remains disabled. Runs [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389) and [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifacts [15637094800](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955/artifacts/15637094800), [15638815487](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825/artifacts/15638815487), [15638936266](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606/artifacts/15638936266), [15638557274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389/artifacts/15638557274) and [15639105252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742/artifacts/15639105252), passed native/WASM smoke, actual Node integration, Q4 cantilever integration and real Chromium Worker. The first three runs passed 9 Vitest files/53 tests; the fourth and fifth passed 10 files/56 tests including worker-boundary tests. Across five Q4 timing samples AMD was slower than RCM in four and faster in one, while factor fill remained higher in every run; graph-only timings varied across runs. Qualification remains limited to named fixtures; no production/default-ordering promotion is justified.  
**Scope:** symmetric positive-definite reduced Q4 stiffness matrices used by sparse-direct Cholesky.

## 1. Findings

- The current `minimum-degree` implementation in `src/fem/sparse-cholesky.ts` is an exact graph minimum-degree heuristic with explicit clique fill. Its source comment correctly states that it is not AMD. It is computationally expensive and must not be renamed or reported as AMD.
- SuiteSparse provides a separate C package named AMD. The stable SuiteSparse package exposes `amd_order` and `amd_l_order`, accepts compressed-column structure (`Ap`, `Ai`), and returns a symmetric permutation. The AMD routine reads the sparsity pattern, not matrix values; for nonsymmetric structural input it orders the symmetrized pattern (A+A^T).
- The SuiteSparse AMD source declares SPDX `BSD-3-clause`; the stable package's `AMD/Doc/License.txt` confirms the BSD 3-clause conditions. A selected release must still be pinned and its exact license file retained in the repository before vendoring or distributing source/binaries.
- SuiteSparse release v7.14.1 (2026-09-12) lists AMD 3.3.4. Use a tagged stable release rather than the moving `dev` branch for a reproducible integration.
- AMD is a fill-reducing ordering heuristic, not a guarantee that every matrix will have lower fill or lower wall-clock time. Ordering cost must be included separately and in total-solve timing.

## 2. Candidate integration

**Implemented candidate:** SuiteSparse AMD 3.3.4, pinned to SuiteSparse v7.14.1 and compiled as a small C/WASM module exposing only the AMD ordering API. Build and runtime execution remain CI-gated.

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

The C/WASM shim, pinned build recipe, Worker bridge and generic sparse-Cholesky permutation path are implemented. The actual generated SuiteSparse AMD 3.3.4 WASM binary, Node integration, Q4 reduced-system benchmark and real Chromium Worker smoke passed in runs 46936225955, 46936832825 and 46937591606. The remaining qualification scope is broader meshes, production deployment and repeatability; production ordering choices remain unchanged.


## 2.2 Research decision (2026-11-30)

**Selected candidate for this stage: SuiteSparse AMD 3.3.4 from the tagged SuiteSparse v7.14.1 release, compiled to WebAssembly and called from a dedicated Web Worker.** This is a deliberately scoped decision for the current 2D, symmetric-positive-definite Q4/Q8 reduced stiffness matrices and the existing TypeScript simplicial Cholesky path. It is not a claim that AMD is universally the best ordering for every mesh or future matrix class.

Evidence and comparison:

- **AMD:** a mature C implementation specifically designed to reduce fill before symmetric sparse factorization. The current upstream stable release v7.14.1 (2026-09-12) includes AMD 3.3.4. The upstream API accepts CSC structure and returns the permutation in the convention P[k] = original index at new position k. It needs SuiteSparse_config (7.11.0 or later for AMD 3.3.4), but does not require the full CHOLMOD solver, METIS, BLAS or LAPACK. Its BSD-3-Clause license is compatible with the intended integration when the exact notice is retained.
- **METIS nested dissection:** a serious competing candidate, especially as mesh graphs grow and for future 3D problems. CHOLMOD's documented strategy tries AMD first and only attempts METIS when AMD's predicted fill/flop indicators are poor; the smaller factor is retained. This is strong evidence for an adaptive future strategy, not evidence that METIS should be bundled immediately in this browser application.
- **NESDIS:** CHOLMOD's nested dissection followed by constrained minimum degree (CAMD/CSYMAMD). The CHOLMOD guide describes it as typically slower than METIS but often producing better orderings. It is therefore a future high-quality option for larger graphs, at the cost of METIS and additional dependencies.
- **RCM:** retain as a low-cost existing baseline/fallback. Its primary objective is bandwidth/profile reduction, not direct minimization of Cholesky fill; it must remain in the comparison rather than be presumed inferior on every finite-element graph.
- **Current exact minimum-degree heuristic:** retain as a labelled reference only. Its explicit clique-fill implementation is computationally expensive and is not SuiteSparse AMD; never relabel it.
- **CHOLMOD as a complete solver:** not selected for this substep. It would replace much more than ordering and add a larger numerical backend decision. Reconsider a CHOLMOD backend only in the later sparse-direct engine comparison.
- **Eigen and scikit-sparse:** not selected as the browser runtime. Eigen would introduce a separate C++ integration and licensing review; scikit-sparse is a Python/SciPy wrapper, useful for offline cross-checking but not a TypeScript/WebAssembly runtime dependency.

The selection is intentionally conservative: integrate AMD first, measure it against the current methods, and do not change the default ordering until the same-matrix benchmark demonstrates a repeatable reduction in **total solve cost** (not merely factor nonzeros). For very large 2D or future 3D matrices, add METIS/NESDIS only after a separate WASM-size, memory, reliability and performance evaluation. Do not copy CHOLMOD's numeric thresholds blindly: those thresholds are tied to CHOLMOD's own symbolic analysis and factorization cost model.

## 2.3 Selected WebAssembly integration architecture

- Build only the pinned upstream AMD and SuiteSparse_config projects from the SuiteSparse v7.14.1 tag using the official CMake project selection; do not vendor or compile the complete SuiteSparse collection. Disable optional OpenMP, Fortran, Python, BLAS/LAPACK and unrelated packages for this AMD-only module.
- Compile the C wrapper and static AMD library with the Emscripten toolchain. Pin and verify the SuiteSparse tag and Emscripten SDK checkout/version; record CMake, Ninja, native compiler, Node and npm versions. Explicitly export Emscripten `HEAP32` and `HEAPF64` runtime views because current Emscripten no longer exposes heap views by default. Retain the upstream AMD BSD-3-Clause license and the relevant SuiteSparse_config notices.
- Export a narrow C ABI: validated CSC input, dimension, output permutation, status and AMD_INFO. Keep allocation/ownership inside the wrapper where practical, check every allocation and integer conversion, and never expose raw WASM heap pointers to the TypeScript solver.
- Load the generated ES-module glue asynchronously inside a dedicated Web Worker. Run the ordering off the browser UI thread and transfer/copy typed arrays through a versioned message contract. Both the TypeScript memory bridge and the C ABI reject malformed, unsorted, duplicate or structurally asymmetric CSC before calling AMD. A single-threaded WASM module is the initial target.
- Do not enable Emscripten pthreads in this phase: browser pthreads require SharedArrayBuffer and correctly deployed COOP/COEP headers. AMD ordering itself is not a parallel factorization; adding pthread packaging now would increase deployment risk without demonstrated benefit.
- Do not perform an implicit fallback when WASM is unavailable or initialization/ordering fails. The asynchronous AMD solve rejects with the underlying error; the caller may explicitly retry with RCM and report that method. Never silently report an AMD result when the WASM path did not run.

This paragraph records the initial architecture proposal before implementation. The actual native/WASM binary and end-to-end Chromium Worker execution have since passed in runs 46936225955 and 46936832825; remaining qualification gates and measured results are recorded in section 2.7.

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

Do not implement a home-grown algorithm and call it AMD. Keep the current RCM sparse-direct path and IC(0)-PCG baseline unchanged. The pinned SuiteSparse AMD 3.3.4 C/WASM prototype and matched graph/Q4 benchmarks now exist and pass their named execution gates, but the three Q4 runs show AMD slower than RCM in two and nearly tied in one, with consistently higher factor fill; the graph-only timing advantage is not repeatable. Retain AMD only as an explicit experimental option. No solver default changes until Worker-inclusive total-time and memory benefits are repeatable across representative structured and irregular Q4 topologies.

## Sources

- SuiteSparse AMD API and permutation semantics: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/stable/AMD/Include/amd.h
- SuiteSparse AMD BSD-3-Clause license: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/stable/AMD/Doc/License.txt
- SuiteSparse v7.14.1 release and package versions: https://github.com/DrTimothyAldenDavis/SuiteSparse/releases
- AMD 3.3.4 CMake configuration and SuiteSparse_config dependency: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/v7.14.1/AMD/CMakeLists.txt
- AMD 3.3.4 source layout and dependency notes: https://github.com/DrTimothyAldenDavis/SuiteSparse/blob/v7.14.1/AMD/README.txt
- CHOLMOD ordering strategy and AMD/METIS/NESDIS comparison: https://fossies.org/linux/SuiteSparse/CHOLMOD/Doc/CHOLMOD_UserGuide.tex
- Emscripten WebAssembly compilation: https://emscripten.org/docs/compiling/WebAssembly.html
- Emscripten pthread deployment requirements: https://emscripten.org/docs/porting/pthreads.html
- AMD algorithm paper: Amestoy, Davis & Duff (2004), Algorithm 837, https://doi.org/10.1145/1024074.1024081
- Eigen AMD ordering API (alternative C++ route): https://libeigen.gitlab.io/eigen/docs-master/classEigen_1_1AMDOrdering.html


## 2.4 Implemented C/WASM and Worker path (2026-11-30)

The following source files now implement the first end-to-end code path:

- `wasm/suitesparse-amd/civil_amd_shim.c`: C11 ABI wrapper with compile-time guards for both AMD 3.3.4 and SuiteSparse_config 7.14.1, embedded AMD version code and strict CSC pointer, row ordering, and structural symmetry checks.
- `wasm/suitesparse-amd/build.sh`: fetches the exact upstream SuiteSparse commit, builds native and wasm32 static AMD + SuiteSparse_config, runs native and WASM smoke tests, copies license notices and writes toolchain metadata.
- `.github/workflows/suitesparse-amd-wasm.yml`: dedicated native/WASM build and real-WASM integration workflow.
- `src/fem/suitesparse-amd-wasm-runtime.ts`: typed Emscripten memory bridge; allocations are released in a `finally` block and heap views are re-read after the native call to account for memory growth.
- `src/fem/suitesparse-amd-wasm.worker.ts` and `src/fem/suitesparse-amd-wasm.ts`: lazy ES-module loading in a dedicated Worker, transfer of CSC typed-array buffers, request timeout, worker error propagation and explicit disposal.
- `src/fem/suitesparse-amd-solver.ts`: asynchronous generic sparse-Cholesky API; it waits for AMD, validates the result and then solves with the supplied permutation. There is no silent RCM fallback.
- `src/fem/suitesparse-amd-wasm.integration.test.ts`: opt-in integration test that imports the actual generated Emscripten module and compares the resulting solution with Natural, RCM and the exact minimum-degree reference.

The build pins SuiteSparse at commit `e202a5bcef55f5a780c26830ebd6ff13af193baf` and the emsdk repository at commit `a7c808831a666cc903fedb906c171a718cd97341` (tag `7.0.1`). The emsdk manifest separately pins the emscripten-releases toolchain revision to `9146b21a8350e85c9934cf570f7a6ceb7470623b`. The runner now executes the native and Emscripten toolchain; the first CMake failure is recorded in run 46935788347. The unset `BLA_VENDOR` workaround passed in run 46936225955, including native/WASM smoke, Node integration and real Chromium Worker smoke.

The runtime expects `suitesparse-amd.mjs` and `suitesparse-amd.wasm` under the application's public `wasm/` directory. The dedicated workflow uploads those generated artifacts; deployment integration must copy them to that location. If the artifact is missing, the AMD call rejects explicitly and the caller can deliberately select RCM.



## 2.5 Matched graph-level ordering benchmark harness (2026-11-30)

The real-WASM integration test now measures the same 12x12 structured SPD graph Laplacian-plus-identity matrix with Natural, RCM, the current exact minimum-degree heuristic and actual SuiteSparse AMD 3.3.4.

- Ordering stage is timed separately. For AMD this includes lower-row-map to sorted CSC conversion plus the native AMD call; for the TypeScript methods it includes their graph construction and ordering.
- The second stage times permutation application, sparse Cholesky factorization and triangular solves using the precomputed ordering. This stage is intentionally named `permutationFactorAndSolve`, not pure factorization time.
- Total is the sum of the measured ordering and permutation/factor/solve medians. Worker startup and cross-thread message-transfer overhead are excluded from this graph-level harness.
- One warm-up and five measured repetitions are used per stage. The workflow extracts the JSON line into a dedicated artifact.
- Every ordering must produce a bijection and numerically equivalent displacements with relative residual below 1e-11.

The graph harness and Q4 reduced-system benchmark both executed using the actual SuiteSparse AMD 3.3.4 WASM module. Graph fixture: AMD total 2.712 ms versus RCM 4.960 ms, exact minimum degree 6.328 ms and Natural 10.522 ms. This graph result is not a finite-element Q4 matrix; the Q4 benchmark is a separate acceptance gate.



## 2.6 Q4 reduced-system integration (2026-11-30)

The Q4 sparse solver now has a shared assembly/finalization pipeline so AMD does not require assembling the stiffness matrix twice:

- `prepareSparseQ4System` assembles element stiffness, loads, affine hanging-node MPC transformation, Dirichlet elimination and the exact free-DOF reduced matrix once.
- `solveQ4_2DSparseWithSuiteSparseAmd` passes the lower-triangular form of that reduced matrix to the existing dedicated AMD Web Worker, then applies the returned permutation to the same reduced system and runs the existing TypeScript sparse Cholesky factor/triangular-solve kernel.
- `solveQ4WithManagedSolverAsync` exposes the opt-in AMD route through the solver manager. The synchronous manager rejects an AMD request instead of silently choosing another ordering.
- `solveQ4_2DSparseWithAmdOrderingResult` provides a deterministic integration seam for regression tests using a supplied validated permutation. Its unit test uses a synthetic reverse permutation on a nonconforming Q4 mesh with an explicit hanging-node MPC and Dirichlet supports; it does not claim that SuiteSparse AMD executed.
- `solveQ4_2DSparseWithAmdNativeModule` is a synchronous integration/evidence hook for Node tests and benchmarks only. Browser application code must use the asynchronous Worker API.
- Q4 AMD timings expose assembly, reduced-matrix conversion plus ordering, permutation/factor/solve, result recovery and full total time. The native-module evidence hook excludes Worker startup/message-transfer overhead; the asynchronous API includes it in the ordering stage.

A dedicated opt-in Q4 integration test now loads the actual generated SuiteSparse AMD 3.3.4 WASM module and compares Natural, RCM, the exact minimum-degree reference and AMD on the same 12x4 Q4 cantilever. It also executes real AMD on a separate nonconforming Q4 mesh with an explicit hanging-node MPC, verifying the actual MPC/Dirichlet-reduced system. It checks residuals, force balance, displacement/reaction equivalence, factor nonzeros and fill-in, and emits a separate JSON artifact.

**Evidence boundary:** the Q4 API, synthetic-permutation regression, real-WASM Q4 benchmark and actual Chromium Worker smoke executed in run 46936225955. Across five 12×4 cantilever runs, AMD median total times were 13.664, 12.405, 9.023, 7.597 and 8.010 ms, versus RCM at 10.022, 7.066, 8.983, 8.959 and 4.959 ms. AMD was slower in four runs and faster in one; factor nonzeros/fill remained 1607/678 versus RCM 1528/599 in every run. The spread confirms substantial runner/timing variability. Thus these results do not justify changing the default; keep RCM/default policy unchanged. No universal ordering ranking or 3D performance conclusion is claimed.



## 2.7 Worker protocol hardening and lifecycle tests (2026-11-30)

A static review of the browser Worker boundary found that malformed or incomplete `message` events could throw before resolving or rejecting the matching pending request. Such a request would otherwise remain pending until its timeout.

The client now validates the response envelope and request ID, the pinned AMD version, status type, and exact permutation/AMD_INFO buffer sizes before resolving a request. The Worker itself now validates request ID, dimension and ArrayBuffer/CSC buffer lengths before loading the native module; malformed requests return a structured error instead of reaching WASM. A malformed response is treated as a worker protocol failure: the worker is terminated and every in-flight request is rejected, rather than leaving other calls hanging. Unknown IDs are ignored as late responses from requests that have already timed out or been disposed.

Added `src/fem/suitesparse-amd-wasm.test.ts` with fake-Worker tests for concurrent out-of-order replies, malformed response buffers, timeout cleanup, and runtime error propagation, plus `src/fem/suitesparse-amd-wasm.worker.test.ts` for malformed Worker request envelopes and buffer lengths. These are deterministic client-protocol tests; they do not execute the generated AMD WASM binary or validate the upstream AMD algorithm.

The dedicated workflow now uses the `src/fem/suitesparse-amd*.ts` path filter and explicitly runs the worker-side malformed-request tests as well as the client fake-Worker tests. Dedicated runs [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389) and [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742) each passed 10 Vitest files/56 tests, including all three malformed-request boundary tests, actual WASM integration and the real Chromium module-Worker smoke.

## 2.8 Actual build, browser and Q4 evidence (2026-12-02)

Runs [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), artifact [15637094800](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955/artifacts/15637094800), [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), artifact [15638815487](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825/artifacts/15638815487), [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), artifact [15638936266](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606/artifacts/15638936266), [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389), artifact [15638557274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389/artifacts/15638557274), and [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifact [15639105252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742/artifacts/15639105252), all passed the native C build/smoke, Emscripten WASM build/smoke, actual SuiteSparse AMD 3.3.4 ordering in Node and a real Chromium module Worker. The first three runs executed 9 Vitest files/53 tests; the fourth and fifth executed 10 files/56 tests, including worker-boundary validation.

### Q4 12×4 cantilever

| Ordering | Run 46936225955 (ms) | Run 46936832825 (ms) | Run 46937591606 (ms) | Run 46938409389 (ms) | Run 46938764742 (ms) | Factor nonzeros | Fill-in nonzeros |
|---|---:|---:|---:|---:|---:|---:|---:|
| Natural | 17.869 | 27.138 | 28.414 | 23.852 | 15.703 | 2704 | 1775 |
| RCM | 10.022 | 7.066 | 8.983 | 8.959 | 4.959 | 1528 | 599 |
| Exact minimum degree | 13.696 | 19.332 | 19.723 | 13.357 | 12.397 | 1507 | 578 |
| SuiteSparse AMD 3.3.4 | 13.664 | 12.405 | 9.023 | 7.597 | 8.010 | 1607 | 678 |

- AMD displacement and reaction relative differences versus Natural were 5.55e-11 and 6.34e-11; all residual/equilibrium acceptance checks passed.
- On the separate nonconforming 3-element Q4 mesh with one hanging-node MPC, AMD and Natural relative displacement/reaction differences were below 6e-15, relative residual was 1.53e-14, and force imbalance was 1.50e-11 N.
- On the graph-only 144-DOF SPD fixture, AMD/RCM totals were 2.712/4.960 ms, 4.295/3.691 ms, 3.578/3.893 ms, 2.588/4.405 ms and 1.424/2.818 ms across five runs. AMD was faster in four of five graph samples, but this graph fixture is not a finite-element Q4 matrix and does not determine the Q4 ordering policy.
- Two additional documentation-triggered full reruns, [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221), also passed the 10-file/56-test suite, actual WASM Q4/MPC integration and real Chromium Worker smoke. Their Q4 AMD/RCM medians were 8.806/10.178 ms and 11.466/9.360 ms respectively; they are supplemental re-executions after documentation-only changes, not part of the five-run comparison table. They reinforce the mixed timing picture and the consistently higher AMD factor fill.
- Three further documentation-triggered full reruns, [46939895075](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075), [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221), also passed 10 files/56 tests, actual WASM Q4/MPC integration and real Chromium Worker smoke (artifacts [15639476463](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075/artifacts/15639476463), [15638697866](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849/artifacts/15638697866), [15640002509](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221/artifacts/15640002509)). Their Q4 AMD/RCM medians were 18.751/8.052, 8.806/10.178 and 11.466/9.360 ms respectively. Including these three supplemental runs, AMD was slower in six of eight Q4 samples and faster in two; factor fill remained higher in every sample.
- The Q4 cantilever results are mixed on total time: RCM was faster in four runs and AMD in one, but RCM had lower factor fill in every run. The sample is not sufficient to establish a robust winner. Do not promote AMD to default; keep it an explicit optional ordering.

### Build workaround

SuiteSparse 7.14.1's optional no-BLAS configuration still includes `SuiteSparse__blas_threading.cmake`, which expects `BLA_VENDOR` to be defined. The AMD-only build now sets `BLA_VENDOR=Generic` for metadata/compile-definition selection while `SUITESPARSE_REQUIRE_BLAS=OFF`; no BLAS library is found or linked. The first failure and successful workaround are recorded in runs 46935788347 and 46936225955. Upstream issue discussion: https://github.com/DrTimothyAldenDavis/SuiteSparse/issues/1013

### Remaining qualification gates

Production preview/CSP and non-root base-path execution, irregular graph and larger Q4/Q8/3D benchmarks, memory measurement, repeated-run stability across runners, and review of total solve cost remain open. The result above is a single representative Q4 case, not a universal ordering ranking.