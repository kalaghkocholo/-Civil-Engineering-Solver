# SuiteSparse AMD WebAssembly backend

This directory contains the narrow Civil C ABI wrapper and reproducible build recipe for
SuiteSparse AMD 3.3.4. The upstream implementation is fetched at an immutable commit;
no upstream algorithm source is forked or copied into this repository.

## Pinned toolchain

- SuiteSparse tag: v7.14.1
- SuiteSparse commit: e202a5bcef55f5a780c26830ebd6ff13af193baf
- AMD: 3.3.4
- SuiteSparse_config: 7.14.1
- CMake: 3.31.6
- Ninja: 1.13.2
- Emscripten SDK: 7.0.1
- emsdk repository commit: a7c808831a666cc903fedb906c171a718cd97341
- Emscripten releases toolchain revision in the 7.0.1 manifest: 9146b21a8350e85c9934cf570f7a6ceb7470623b
- Node.js: 26.13.1 in the CI verification workflow
- npm: 10.9.9 in the CI verification workflow
- CMake, Ninja and native C compiler versions are recorded in build metadata
- C ABI integer width: signed 32-bit CSC indices and permutations
- Output: modularized ES module plus adjacent .wasm file

The SuiteSparse v7.14.1 release includes AMD 3.3.4. AMD requires SuiteSparse_config
7.11.0 or later. The build intentionally selects only AMD and SuiteSparse_config; it does
not compile CHOLMOD, METIS, BLAS, LAPACK, Fortran or OpenMP. `BLA_VENDOR=Generic` is passed only to satisfy SuiteSparse_config's optional BLAS-threading metadata path when `SUITESPARSE_REQUIRE_BLAS=OFF`; no BLAS library is found or linked.

## Build and verify

Install the pinned Emscripten SDK and native CMake/Ninja toolchain. The CI-equivalent SDK setup is:

```bash
git clone --filter=blob:none https://github.com/emscripten-core/emsdk.git "$HOME/emsdk"
git -C "$HOME/emsdk" checkout --detach a7c808831a666cc903fedb906c171a718cd97341
"$HOME/emsdk/emsdk" install 7.0.1
"$HOME/emsdk/emsdk" activate 7.0.1
export EMSDK="$HOME/emsdk"
source "$EMSDK/emsdk_env.sh"
export CIVIL_AMD_WORK_DIR=/tmp/civil-amd-build
export CIVIL_AMD_WASM_OUT_DIR="$PWD/public/wasm"
npm run build:amd-wasm
npm run build
```

The generated output includes `suitesparse-amd.mjs`, `suitesparse-amd.wasm`,
`AMD-LICENSE.txt`, `SUITESPARSE_CONFIG-LICENSE.txt`, `THIRD_PARTY_NOTICES.txt` and
`BUILD-METADATA.txt`.

The script:
1. fetches and checks out the exact SuiteSparse commit;
2. builds native static AMD and SuiteSparse_config libraries;
3. compiles and runs the native C ABI smoke test;
4. builds the same upstream libraries for wasm32;
5. links the C wrapper as a modularized ESM WebAssembly module;
6. preserves the upstream AMD license, the SuiteSparse_config BSD license text and third-party notices;
7. runs a Node.js smoke test against the actual generated WASM binary.

The dedicated GitHub Actions workflow additionally runs two opt-in Vitest integration tests:

- a graph-level SPD integration test comparing the real AMD permutation with Natural, RCM and the TypeScript exact-minimum-degree reference;
- a real 12x4 Q4 cantilever benchmark that orders the assembled free-DOF reduced stiffness matrix and compares displacements, reactions, residuals, force balance, factor nonzeros, fill-in and total timings against the same Q4 Natural/RCM/minimum-degree solves; it also exercises the actual AMD WASM module on a separate nonconforming Q4 mesh with a hanging-node MPC.

## Runtime integration

The production Q4 solver exposes an asynchronous managed path. It assembles the Q4 stiffness, transforms affine hanging-node MPCs, eliminates prescribed DOFs, and forms the exact free-DOF reduced matrix once. The AMD Worker orders that reduced matrix; the existing TypeScript sparse Cholesky kernel then factors and solves it. The synchronous manager rejects AMD selection and directs callers to the asynchronous manager API.

The TypeScript client creates a dedicated module Worker. The worker lazily loads
`/wasm/suitesparse-amd.mjs`, copies CSC buffers into WASM memory, calls the checked C ABI,
copies the permutation and AMD_INFO back out, and frees every temporary allocation.
The main thread validates the version, status and permutation bijection before passing
the permutation to sparse Cholesky.

Set `CIVIL_AMD_WASM_OUT_DIR="$PWD/public/wasm"` when building the production app so the
ES module and adjacent WASM binary are emitted directly into Vite public assets.
This backend is
optional and must fail explicitly when the artifact is absent; callers can then select
RCM themselves. There is no silent fallback and no change to the default ordering.

## Safety and evidence boundaries

- The C wrapper validates dimensions, CSC pointer monotonicity and row-index bounds
  before calling AMD.
- All allocations are owned by one WASM call and released in a `finally` block in the
  TypeScript bridge.
- The worker isolates the ordering operation from the UI thread.
- Pthreads are intentionally disabled; this avoids SharedArrayBuffer and COOP/COEP
  deployment requirements until parallel benefit is demonstrated.
- The graph-level integration fixture is not a production Q4 benchmark. A separate real-WASM Q4 cantilever benchmark and a real Chromium module-Worker smoke are wired into the dedicated workflow. The first runner reached SuiteSparse CMake but failed because the upstream no-BLAS path left `BLA_VENDOR` unset; the build now supplies metadata-only `BLA_VENDOR=Generic` while keeping BLAS disabled. Full native/WASM/Node/Q4/Chromium Worker execution passed in [run 46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), artifact [15637094800](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955/artifacts/15637094800), [run 46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), artifact [15638815487](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825/artifacts/15638815487), and [run 46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), artifact [15638936266](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606/artifacts/15638936266), and [run 46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389), artifact [15638557274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389/artifacts/15638557274), and [run 46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifact [15639105252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742/artifacts/15639105252). The fourth and fifth runs passed 10 Vitest files/56 tests including malformed Worker-request checks. On the 12x4 Q4 cantilever AMD median total times were 13.664, 12.405, 9.023, 7.597 and 8.010 ms, versus RCM 10.022, 7.066, 8.983, 8.959 and 4.959 ms; AMD was slower in four runs and faster in one, and it had more factor fill in all runs. The graph-only timing advantage was not repeatable. Keep AMD experimental and do not change the default ordering. The synchronous native-module hook exists only for integration tests/benchmarks; browser application code must use the Worker API.
- AMD's `AMD_LNZ` statistic is an approximate off-diagonal factor estimate, not the
  actual Cholesky factor nonzero count. Use the factorization result for actual counts.
- Do not change the production default ordering until matched Q4 benchmarks establish
  a repeatable reduction in total ordering + factorization + solve cost while preserving
  numerical equivalence and engineering equilibrium.

See `docs/amd-ordering-evaluation.md` for the evaluation protocol and evidence gates.
