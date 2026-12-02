# Second-engine technology screening — 2026-12-02

**Decision type:** architecture screening and prototype recommendation, not production-engine adoption.  
**Project constraints:** preserve the versioned solver contract; keep the TypeScript implementation as the reference; work directly on main; no branches; avoid unnecessary CI runs; do not promote experimental kernels to production.

## 1. Executive decision

Proceed with an **isolated Rust + WebAssembly feasibility prototype using faer for sparse linear algebra**, while retaining **MFEM as the future native/HPC candidate**. Do not integrate either as a production engine yet.

The first prototype should independently implement one bounded Civil use case — standard Q4, 2D linear elasticity, plane stress — and exchange plain contract-v1 request/result data with the existing TypeScript orchestrator. It must not merely call the TypeScript element or assembly kernels. The Rust implementation should own Q4 element evaluation, sparse assembly, constraint reduction, solve, Gauss-point result recovery and numerical diagnostics.

Why this sequence:
- Rust/WASM fits the browser-first product and the existing engine-neutral adapter boundary.
- faer supplies sparse factorization options that directly address the current no-pivot Cholesky / SPD-only limitations: sparse LLᵀ, LDLᵀ/LBLᵀ variants, sparse LU and AMD ordering are documented.
- A single Q4 plane-stress case keeps the prototype small enough to compare against the current TypeScript Q4 baseline without opening a new physics family.
- MFEM is a stronger broad finite-element platform for later native/high-performance work, but its C++ build and native dependencies make it a less direct first browser/WASM spike.

This is a **prototype recommendation**. WASM compatibility, runtime, binary size, numerical agreement and complete license/dependency inventory remain unverified in this repository.

## 2. Candidate comparison

| Candidate | What it provides | Advantages for Civil | Main costs/risks | Screening decision |
|---|---|---|---|---|
| Rust + faer | Linear-algebra library, not a FEM discretization package | Pure Rust; sparse LLᵀ and LBLᵀ/LDLT paths, sparse LU and AMD ordering; MIT license; can be compiled toward the browser WASM target | Civil must implement and verify its own Q4 element/assembly/constraints; wasm32 target compatibility and feature configuration must be tested; default parallel features are not appropriate to assume on browser WASM | **First feasibility prototype** |
| MFEM 4.10 | General C++ finite-element discretization library | High-order elements, nonconforming AMR, assembled/matrix-free operators, PCG/MINRES/GMRES and integrations with SuiteSparse/hypre/PETSc; BSD-3-Clause | C++ toolchain and external solver integration; browser/WASM deployment is not the straightforward path; larger integration surface | **Preferred future native/HPC candidate** |
| deal.II 9.8 | Broad C++ finite-element library | Mature finite-element abstractions; expanded mixed-mesh support and GPU/matrix-free improvements | Large source/dependency/build surface; dual licensing requires careful per-file and distribution review | Keep as research alternative; not first prototype |
| PETSc 3.26 | General linear/nonlinear solver infrastructure (KSP/PC), not a FEM element library | Broad sequential/parallel, direct/iterative and matrix-free operator support; useful for robust solver algorithms | Does not replace Civil's FEM formulation, meshing, loads, constraints or post-processing; native integration and packaging cost | Consider as a solver layer for a future native engine, not as the first standalone FEM engine |

## 3. Technical basis

### 3.1 Rust and faer

The current faer documentation describes sparse Cholesky-family factorization and sparse LU/QR modules. Its sparse Cholesky interface includes LLᵀ and LDLᵀ paths and examples using AMD ordering. The project is MIT-licensed; its current documentation links the upstream repository on Codeberg, so dependency pinning and source-of-truth checks must use the upstream project rather than assume the GitHub mirror is authoritative.

Important WASM caveat: Rust's wasm32-unknown-unknown target supports core/alloc and the standard library, but std::thread::spawn panics on this target. faer 0.24.4 enables Rayon and sparse-linalg by default. The prototype therefore uses faer 0.24.4 with default features disabled and explicitly enables only std and sparse-linalg; this keeps the sparse algorithms while excluding Rayon. The ABI smoke uses wasm-bindgen 0.2.130. A browser Worker can isolate the computation without requiring Rust threads. Native and WASM builds, Node Worker ABI smoke and a real Chromium module-Worker Q4 contract solve now pass; deployed CSP and non-root base-path checks remain separate qualification gates.

Prototype dependency configuration (not a production dependency): faer = 0.24.4 with default-features disabled and features std + sparse-linalg; wasm-bindgen = 0.2.130. The first successful workflow generated and archived Cargo.lock. A manual copy into the repository failed Cargo checksum verification and was reverted; the workflow-generated artifact remains the authoritative P0 lockfile. Commit an exact lockfile before production-engine adoption.

References:
- [faer sparse Cholesky module](https://docs.rs/faer/0.24.4/faer/sparse/linalg/cholesky/index.html)
- [faer crate documentation and feature flags](https://docs.rs/faer/0.24.4/faer/)
- [faer project repository](https://codeberg.org/sarah-quinones/faer)
- [Rust wasm32-unknown-unknown target limitations](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html)
- [Rust and WebAssembly / wasm-bindgen / wasm-pack documentation](https://rustwasm.github.io/docs.html)

### 3.2 MFEM

MFEM 4.10 is a current C++ finite-element library with arbitrary high-order finite-element meshes/spaces, nonconforming adaptive refinement, and serial-to-parallel/GPU paths. Its documented linear solver set includes PCG, MINRES, GMRES and SuiteSparse support; the project repository declares BSD-3-Clause. This makes it attractive as a broad native engine when Civil is ready for more element families and larger systems.

References:
- [MFEM project and capabilities](https://mfem.org/)
- [MFEM 4.10 release/download page](https://mfem.org/download/)
- [MFEM 4.10 code documentation](https://docs.mfem.org/4.10/index.html)
- [MFEM repository license and solver overview](https://github.com/mfem/mfem)

### 3.3 deal.II and PETSc

deal.II 9.8 was released in August 2026 and reports expanded mixed-mesh support and improved GPU/matrix-free functionality. Its licensing is dual: Apache-2.0 with LLVM Exception and LGPL-2.1-or-later, with file-specific notices to be respected. PETSc KSP provides a unified interface to sequential/parallel, direct/iterative and matrix-free linear-operator solves, but it is a solver framework rather than an FEM discretization engine.

References:
- [deal.II 9.8 release](https://dealii.org/current_release/download/)
- [deal.II 9.8 software paper and license description](https://doi.org/10.1515/jnma-2026-0118)
- [PETSc KSP manual](https://petsc.org/main/manual/ksp/)

## 4. Proposed prototype boundary

Prototype ID: RUST-WASM-Q4-PS-01

### Included

- **Implemented experimentally:** independent Q4 plane-stress element stiffness kernel plus sparse global assembly and prescribed-displacement elimination/solve using faer LLT. The global kernel supports standard plane stress, nodal loads and prescribed nodal displacements; it returns displacements, support reactions, residual, strain energy and force/moment balance. A two-element, six-node affine patch with nonzero prescribed values passes in [workflow 46836102450](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836102450), artifact [15583030647](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836102450/artifacts/15583030647).
- **Implemented experimentally:** contract-v1 JSON request/result adapter exported through wasm-bindgen; it maps standard Q4 plane-stress SI requests to the native global solver and is exercised inside a Node Worker. **Still to implement:** actual browser runtime/CSP qualification of the Worker bridge, body-force/edge-traction integration, global MMS/cross-engine comparison, resource qualification and explicit experimental registry entry.
- P0 native/WASM build and P0b Node Worker ABI smoke are complete. The Node Worker now calls both the sparse LLT probe and the global Q4 contract-v1 JSON adapter. P0c real Chromium Worker execution is complete for the Vite-served public WASM module; production CSP and non-root base-path qualification remain open.
- No arbitrary MPC/hanging-node support is planned for the first spike.

### Excluded

- Q4 EAS5/Pian–Sumihara, B-bar, Q8/Q9, CST and truss.
- General MPC/hanging nodes, adaptive refinement, contact, nonlinear response, modal/dynamic analysis and 3D.
- Automatic fallback to TypeScript after a numerical failure.
- Claim of production speed, universal sparse robustness or engineering qualification.

## 5. Prototype verification gates

| Gate | Required evidence | Acceptance rule |
|---|---|---|
| P0 — native/WASM build | Native cargo test and wasm32-unknown-unknown release build of the sparse LLT smoke crate | Passed: native test, WASM release build and no-Rayon feature check in run [46832031626](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626); artifact [15580278712](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626/artifacts/15580278712), expires 2027-01-01 |
| P0b — Node Worker ABI | Generate wasm-bindgen JS glue and call the sparse probe plus global Q4 contract adapter from an isolated Node Worker thread | Passed in [run 46841015636](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636), artifact [15583597880](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636/artifacts/15583597880). The worker checks the known sparse solution/residual and a one-element Q4 affine tension result envelope, displacements and Gauss-point stresses |
| P0c — browser Worker integration | Load the generated web-target module in the app's dedicated module Worker and execute contract-v1 Q4 requests | Bridge implemented in `src/fem/rust-q4-wasm.ts` and `src/fem/rust-q4-wasm.worker.ts`; timeout/error/disposal and response validation tests added. Real Chromium module Worker loaded the generated web-target module and executed the contract-v1 Q4 affine case, checking displacements, stresses and integration points in [run 46843741371](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741371), artifact [15584309457](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741371/artifacts/15584309457). TypeScript validation, unit/integration tests and production bundling passed in [CI run 46843741603](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741603). **Still open:** deployed CSP and non-root base-path qualification; the browser smoke used the Vite development server. |
| P1 — element verification | Q4 shape-function partition, derivative/Jacobian identities, stiffness symmetry, positive energy and invalid geometry/material rejection | Passed and re-run in [run 46841015636](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636), artifact [15583597880](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636/artifacts/15583597880): nodal interpolation, shape/derivative identities, Jacobian validation, stiffness symmetry, positive energy, three rigid-body modes, analytic stiffness row and invalid geometry/material checks |
| P2 — element affine patch | One-element affine displacement field; recover constant Gauss-point strain/stress and consistent nodal internal forces with zero resultant/moment | Passed and re-run in [run 46841015636](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636), artifact [15583597880](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636/artifacts/15583597880); the two-element global patch is separately covered by P3 |
| P3 — global sparse assembly and solve | Assemble two adjacent Q4 elements, eliminate nonzero prescribed displacements, solve the reduced sparse SPD system, recover nodal displacement/reactions, four Gauss-point strain/stress states per element and check residual, energy consistency plus force/moment balance | Passed and re-run with body/edge load extensions in [run 46844715748](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46844715748), artifact [15586625464](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46844715748/artifacts/15586625464). The two-element patch checks nodal displacements, reactions, Gauss-point strain/stress, energy consistency and equilibrium. Constant body-force density is integrated with Q4 shape functions and 2×2 Gauss points; constant edge traction is integrated consistently on all four straight edges. Tests verify resultant force and moment for each edge and body-force case. Numeric hardening rejects load-accumulation overflow and non-finite global residual/diagnostics. Scope remains standard plane stress |
| P4 — contract-v1 JSON adapter | Parse a versioned SI Q4 request, execute the independent Rust global solve and return the standard result envelope through wasm-bindgen | Passed adapter tests for plane-stress standard Q4 and explicit plane-strain B-bar, nodal loads, constant edge tractions, constant body forces, prescribed displacements and requested displacement/reaction/stress/strain/energy/equilibrium outputs. Contract tolerance range and unique-quantity validation are aligned with TypeScript and negative-tested. Rust rejects unsupported Q4 formulations, ordering overrides, edge pressure, and caller-supplied `maxMemoryBytes`/`maxRuntimeMs` before starting the solve because these limits cannot yet be enforced internally. Verified with 34 native tests, locked WASM release build, Node Worker and Chromium Worker in [run 46936970960](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936970960) |
| P5 — MMS and cross-engine qualification | Same Q4 manufactured-solution mesh sequence and QoIs used by TypeScript; compare raw numerical results | Passed for plane-stress standard Q4 and plane-strain B-bar on 2/4/8/16 divisions. Plane-stress relative L2 errors match TypeScript to about 3.8e-13 relative; observed order is 2.00000000000163. Plane-strain B-bar observed order is 1.9999999999996316; cross-engine comparison is intentionally limited to monotone error reduction, equilibrium and convergence order because the TypeScript reference uses standard Q4, not B-bar. Rust runs [46845771676](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46845771676) and [46848253943](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46848253943); cross-engine CI [46930314752](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46930314752). Distorted-mesh MMS and independent stress/energy QoI comparisons remain open |
| P5 — solver cross-check | Same model, mesh, material, loads, constraints and tolerances in TypeScript and Rust | Compare displacement vector, reactions, Gauss-point stress/strain, residual and force/moment balance |
| P6 — benchmark | Cook membrane after P1–P5 pass | Same geometry and QoI definitions; report warm-up and repeated medians; no post-hoc tolerance changes |
| P7 — resource behavior | WASM binary size, load time, wall time, peak linear memory if measurable, cancellation behavior | Record actual measurements; do not infer peak memory from elapsed time |
| P8 — contract conformance | Request/result validation, unsupported features, malformed inputs, failed factorization | Explicit errors and no silent retry or result substitution |
| P9 — release decision | Reproducible artifact, source/dependency hashes, license notices, test results | Remains experimental until a separate qualification review approves the exact scope |

## 6. Data exchange and numerical conventions

- Contract values remain SI.
- Rust/WASM owns its internal sparse matrix and factorization memory; only plain request/result data cross the JavaScript boundary.
- Use explicit array/object serialization; do not expose Rust pointers or faer types to TypeScript.
- Preserve node/element IDs and deterministic ordering in result arrays.
- Do not silently average Gauss-point stresses into nodal stresses.
- Residual and equilibrium conventions must match the TypeScript adapter exactly.
- The prototype reports matrixClass = spd only after the selected factorization succeeds; this remains a numerical-path classification, not a universal proof for all possible operators.

## 7. Go / no-go decision

**Go:** continue the isolated Rust/WASM Q4 prototype as an experimental second-engine path. Native element/global solve, plane-stress and plane-strain B-bar MMS, TypeScript cross-engine convergence checks, contract-v1 adapter, pinned Rust 1.100.1, read-only lockfile workflow, Node Worker and real Chromium development-server Worker all pass for the named fixtures. Remaining gates are deployed Preview/Production CSP and non-root base path, distorted-mesh MMS, independent stress/energy QoI comparisons, measured memory/performance, enforceable resource budgets and cancellation semantics. Keep the engine out of the production registry until these gates and an independent qualification review pass.

**No-go:** do not add the crate to the production application bundle, change the default engine, migrate the TypeScript solver, or add additional element families until P0–P9 are evidenced.

**Fallback decision:** if faer cannot compile and execute reliably for wasm32-unknown-unknown without unsupported threading/OS assumptions, stop the browser path and reassess a native MFEM/PETSc engine rather than forcing an unstable WASM port.

## 8. Review and maintenance

- Keep direct crate versions, the Rust compiler (`rust-toolchain.toml`, 1.100.1), and the committed `Cargo.lock` pinned. CI uses `contents: read`, asserts that the lockfile is tracked and unchanged, and runs all Cargo commands with `--locked`; Rust run [46936970960](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936970960) verified the pinned toolchain and both Worker targets.
- Generate and review a complete third-party license inventory before distribution.
- Verify the upstream faer repository location and release source at dependency-update time.
- Keep this prototype isolated from production solver paths until acceptance gates pass.
- Update the capability register and evidence index after each gate; do not promote the Rust engine based on compilation alone.


### P0 execution record — 2026-12-02

The isolated crate's native sparse-LLT probe and wasm32 release build passed in the first workflow run [46830894398](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46830894398) and were revalidated with a regenerated lockfile in [run 46832031626](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626). The latest artifact [15580278712](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626/artifacts/15580278712) contains the generated Cargo.lock and a 404,734-byte WASM binary; the feature-tree check passed with faer Rayon disabled. A manual lockfile transcription attempt failed checksum verification in runs 46831482910 and 46831637123; the copied file was removed and the workflow returned to generating the lockfile. The native TypeScript CI at the original P0 code commit passed in [run 46830894347](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46830894347).

**Scope qualification:** this closes the native sparse probe and WASM compilation subgates only. A browser Worker load/call smoke test remains outstanding, so P0 as defined in the gate table is not yet fully closed. A repository lockfile was trialled, but the locked build exposed a transcribed transitive checksum mismatch; the repository reverted to generating and retaining the exact lockfile as a workflow artifact until a verified, reproducible pinning procedure is established.


## P1 implementation and execution record — 2026-12-02

The isolated Rust crate now contains independent Q4 bilinear shape functions, natural-coordinate derivatives, physical-gradient/Jacobian evaluation and 2×2 Gauss integration for the 8×8 isotropic plane-stress element stiffness. Geometry validation checks the four reference corners and four integration points against a scale-relative positive-Jacobian threshold.

**Passed:** native tests, WASM release build, wasm-bindgen Node wrapper, isolated Node Worker call and no-Rayon feature check in [workflow 46834918083](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46834918083); ordinary project CI passed in [run 46834918052](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46834918052). The retained artifact is [15581591888](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46834918083/artifacts/15581591888); its target WASM module is 405,790 bytes with SHA-256 `1257f5e1441de49e50dd6e5193ba0b597a494324cb387aacd7fc958473dd27d5`.

Tests cover partition of unity, natural derivative sums, Jacobian mapping identities, stiffness symmetry, positive energy for a non-rigid deformation, reversed/degenerate/folded geometry and invalid material parameters. P1 is closed for this bounded element kernel only. P2 affine patch verification, global assembly, constraints, loading, solve/result recovery and browser Worker execution remain open. No production engine integration is implied.


## P2 affine patch implementation checkpoint — 2026-12-02

A one-element rectangular Q4 affine-displacement patch test has been added. All eight nodal displacements are prescribed from a linear affine field, giving analytically constant `epsilon_xx`, `epsilon_yy` and engineering `gamma_xy`. The test checks the strain recovered at all four Gauss points, the resulting plane-stress tensor, the consistent nodal reaction/internal-force vector against closed-form rectangular-element integrals, and global force/moment balance. This is a one-element element-level patch check; it is not a multi-element patch or a free-DOF global solve. P2 remains **pending CI execution** until native tests and WASM compilation pass.
