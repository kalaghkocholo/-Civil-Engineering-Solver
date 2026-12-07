# Civil requirements-to-test traceability matrix

**Baseline:** repository `main`, audited 2026-12-07; latest code evidence baseline `a454eabc0a44030ef988a3dd3629cc12a3e86522` (CI run #2319)  
**Governing sources:** `civil-scientific-engineering-requirements.md`, `civil-verification-validation-qualification-plan.md`, `civil-master-development-roadmap.md`  
**Purpose:** map current 2D truss/CST/Q4 implementation requirements to concrete automated tests and identify where the evidence is incomplete.

## 1. Status and interpretation

Use the exact V&V status vocabulary:

- **Implemented** — source code exists.
- **Verified for stated cases** — named code-verification tests passed.
- **Solution-verified for stated cases** — declared solution-error criteria passed for named QoIs/configurations.
- **Validated for stated use** — physical/experimental comparisons assessed for the stated use.
- **Qualified for intended use** — all declared gates passed for the exact documented scope.
- **Experimental** — controlled evaluation only; not generally qualified.
- **Unsupported** — absent or outside scope.

Coverage labels in this matrix are:
- **Covered:** a named automated test directly exercises the requirement.
- **Partial:** some cases or a subset of the requirement are tested; the full requirement is not met.
- **Gap:** no sufficient automated test or evidence was identified in the audited repository.

A test file's existence is not itself proof that the test executed. The latest ordinary code CI evidence reviewed for this update is [run #2319](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47889352446) on code commit `a454eabc`; TypeScript validation, 770 unit/integration tests passed, 9 tests were intentionally skipped, and the production bundle passed. Earlier CI #2302 remains historical evidence. The S235 workflow [run #48](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276321) also completed its software reproducibility/calibration pipeline. These runs do not upgrade scientific validation or qualification status. Long-running opt-in workflows remain separate evidence and must be cited by their own run and artifact IDs.

## 2. Model definition, persistence and pre-processing

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| MOD-01 | Versioned project schemas and round-trip persistence | `src/project.test.ts` | Covered for listed CESPROJ schemas | Does not establish every future schema migration |
| MOD-02 | Validate finite coordinates, positive material values, IDs and references | `src/project.test.ts`, `src/fem/solver-contract.test.ts` | Covered for tested invalid/valid payload classes | Import compatibility remains schema- and feature-specific |
| MOD-03 | Local project storage lifecycle and failure handling | `src/project-storage.test.ts` | Partial | Real browser/device upgrade, quota, eviction and backup/restore matrix remains open |
| MOD-04 | Mesh generation and connectivity | `src/fem/mesh-generator.test.ts`, `src/fem/polygon-mesh-generator.test.ts` | Covered for implemented generators | CST polygon mesher has no holes/multiple regions; Q4 general mesh is structured rectangular |
| MOD-05 | Mesh quality and invalid-element detection | `src/fem/mesh-quality.test.ts`, `src/fem/q4-mesh-quality.test.ts`, `src/fem/q8-mesh-quality.test.ts` | Covered for named element families and metrics | Quality metrics do not prove solution accuracy |
| MOD-06 | Isoparametric coordinate mapping and Jacobian admissibility | `src/fem/element-mapping.test.ts`, `src/fem/q4-element.test.ts` | Covered for tested mappings and invalid cases | Does not establish all curved/high-order geometry configurations |
| MOD-07 | General CAD/BIM import, geometry healing and semantic mapping | No general import test identified | Gap | Unsupported; do not imply STEP/IGES/IFC/DXF/INP/Nastran interoperability |
| MOD-08 | Natural-language problem input converted to a reviewable engineering model | No end-to-end implementation/test evidence identified in the current audited scope | Gap | Product requirement remains open; no unreviewed inferred model may be solved |
| MOD-09 | Sketch input converted to a reviewable/editable engineering model | No end-to-end implementation/test evidence identified in the current audited scope | Gap | Product requirement remains open; geometry, supports and loads must be confirmed before solve |
| MOD-10 | Guided eight-step FEM workflow from problem definition through report | No complete end-to-end UI acceptance test identified | Gap | The eight-step workflow remains a product target, not a demonstrated current feature |

## 3. Physics and element formulation

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| PHY-01 | 2D truss linear-static formulation and response | `src/solver.test.ts`, `src/fem/typescript-truss-solver-adapter.test.ts` | Covered for stated analytical and adapter cases | Small-model dense solver; no nonlinear/dynamic truss |
| PHY-02 | CST plane-stress element and global assembly | `src/fem/plane-stress-cst.test.ts` | Covered for element matrix, affine patch, reactions and rigid-body detection | Constant strain/stress per triangle |
| PHY-03 | CST plane-strain constitutive response | `src/fem/plane-strain-cst.test.ts` | Covered for constitutive matrix, affine patch and out-of-plane stress | No mixed-pressure/near-incompressible CST treatment |
| PHY-04 | CST body-force and edge-traction integration | `src/fem/plane-stress-body-force.test.ts`, `src/fem/plane-stress-edge-traction.test.ts`, `src/fem/plane-stress-cst.test.ts` | Covered for constant fields and stated resultants | Does not cover arbitrary spatially varying load fields |
| PHY-05 | Q4 bilinear element, Jacobian, Gauss-point state and plane stress/strain | `src/fem/q4-element.test.ts`, `src/fem/plane-stress-q4.test.ts` | Covered for shape functions, affine fields, distortion, stress recovery and invalid geometry | Full 2×2 integration; standard Q4 can shear-lock |
| PHY-06 | Q4 body-force and edge-traction integration | `src/fem/plane-stress-q4.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts` | Covered for constant fields and stated resultants | General nonuniform load interpolation is not established |
| PHY-07 | Q4 plane-strain B-bar response | `src/fem/q4-element.test.ts`, `src/fem/plane-stress-q4.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts`, `src/fem/benchmarks/q4-lame-cylinder.test.ts` | Covered for stated affine, sparse/dense and Lamé cases | Not a universal volumetric-locking cure |
| PHY-08 | Alternative Q4 formulations EAS5 and Pian–Sumihara Q1/PS | `src/fem/q4-eas5.test.ts`, `src/fem/q4-pian-sumihara.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts` | Partial; element/patch and selected benchmark evidence | Experimental and opt-in; no broad nonlinear or severe-distortion qualification |
| PHY-09 | Q8 element/global kernel, dedicated experimental workspace and integration-point results | `src/fem/q8-element.test.ts`, `src/fem/q8-global.test.ts`, `src/fem/benchmarks/q8-patch-test.test.ts`, `src/fem/benchmarks/q8-mms.test.ts`, `src/PlaneStressQ8Workspace.tsx` | Partial; named verification/research cases and workspace dispatch; CI #2319 typecheck/build passed | Experimental; broader distorted-mesh, arbitrary geometry and intended-use qualification remain open |
| PHY-10 | General Q9 production element | No complete Q9 element/assembly/workspace qualification suite identified | Gap | Only named comparison/MMS and quadrature-sensitivity studies exist; no general Q9 solver claim |
| PHY-11 | General 3D, axisymmetric, beam, plate and shell mechanics | No applicable complete family suite identified | Gap | Unsupported |

## 4. Loads, constraints and equilibrium

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| BC-01 | Prescribed displacement and support validation | `src/fem/plane-stress-cst.test.ts`, `src/fem/plane-stress-q4.test.ts`, `src/fem/solver-contract.test.ts` | Covered for named support/reference cases | Does not cover all general constraint equations |
| BC-02 | Q4 hanging-node interpolation constraints | `src/fem/q4-hanging-node.test.ts`, `src/fem/q4-hanging-node-solver.test.ts` | Covered for implemented two-master edge constraints | Not a general arbitrary-row MPC facility |
| BC-03 | Affine offsets and chained Q4 hanging-node constraints | `src/fem/q4-affine-mpc-reference.test.ts` | Partial; focused independent small-system reference | Broader mixed fixed/free, multiple-row and multiplier/reaction recovery remains open |
| BC-04 | Global force and moment equilibrium | `src/fem/equilibrium.test.ts`, CST/Q4 solver and benchmark tests | Covered for stated global residual/resultant checks | Does not replace local equilibrium or physical validation |
| BC-05 | Mechanism, isolated-node and rigid-body diagnostics | CST/Q4 dense and sparse tests; `src/fem/q4-solution-diagnostics.test.ts` | Partial | Not a comprehensive topology + rank + near-zero-mode diagnosis |

## 5. Numerical solver and engine architecture

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| SOL-01 | Dense/sparse solver policy and capacity guards | `src/fem/solver-manager.test.ts` | Covered for configured threshold, explicit selection and limits | Selection remains largely size-policy based |
| SOL-02 | CST sparse PCG path | `src/fem/plane-stress-cst-sparse.test.ts` | Covered for stated dense/sparse agreement and load cases | Jacobi-PCG only; SPD assumption; experimental |
| SOL-03 | Q4 sparse PCG and preconditioner behavior | `src/fem/plane-stress-q4-sparse.test.ts` | Covered for stated IC(0)/Jacobi paths and fallback | SPD only; finite guard; robustness varies by conditioning |
| SOL-04 | Q4 sparse-direct Cholesky and ordering | `src/fem/sparse-cholesky.test.ts`, `src/fem/benchmarks/q4-sparse-direct-verification.test.ts`, `src/fem/benchmarks/q4-sparse-ordering.test.ts`, `src/fem/suitesparse-amd-solver.test.ts`, `src/fem/suitesparse-amd-wasm.worker.test.ts`, `src/fem/suitesparse-amd.browser-smoke.ts`, `wasm/suitesparse-amd/civil_amd_shim.c`, `wasm/suitesparse-amd/build.sh`, `.github/workflows/suitesparse-amd-wasm.yml` | Partial; selected verification and ordering fixtures | Experimental; SuiteSparse AMD 3.3.4 C/WASM ordering passed native/WASM, Node Q4 integration and Chromium Worker in runs [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955) and [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), and [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), plus the fourth full run [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389), artifact 15638557274, and fifth run [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifact 15639105252; both passed 10 Vitest files/56 tests including malformed Worker-request checks; three further full reruns 46939895075, 46940130849 and 46940539221 also passed. Across eight 12×4 Q4 cantilever runs AMD was slower than RCM in six and faster in two; it had more fill in all eight. Graph-only timing advantage was not repeatable. Default remains unchanged. Larger/irregular meshes, memory, deployed CSP/base path and Worker-inclusive total time remain open |
| SOL-05 | Matrix symmetry/SPD/indefinite/nonsymmetric classification | No general assembled-matrix classification test identified | Gap | Required before safe expansion to MINRES/GMRES/LDLᵀ/LU policies |
| SOL-06 | Versioned engine-neutral request/result validation, including declared matrix-class consistency | `src/fem/solver-contract.test.ts`, `src/fem/solver-orchestrator.test.ts` | Covered for tested v1 payloads, recognized capability declarations and completed-result matrix-class consistency | This is response consistency only; no pre-dispatch matrix classifier or SPD certificate |
| SOL-07 | Deterministic engine registry, independent experimental engine/model-capability opt-in, invalid/unsupported preflight, matrix-class declaration validation and failure transparency | `src/fem/solver-orchestrator.test.ts` | Covered for priority, pinning, engine opt-in, experimental Q4 formulation opt-in, invalid-scope rejection before dispatch, valid matrix-class declarations, result/capability consistency and no silent retry; CI #2319 passed | Matrix classification remains engine-internal and unverified as a general service; capability assessment currently reads analysis metadata, not the complete mesh/load/support model |
| SOL-08 | TypeScript adapters, normalized result/provenance and workspace dispatch through common contract/Worker | `src/fem/typescript-solver-adapter.test.ts`, `src/fem/typescript-truss-solver-adapter.test.ts`, `src/fem/q4-contract-result.test.ts`, `src/fem/solver-client.ts`, `src/App.tsx`, `src/PlaneStressWorkspace.tsx`, `src/PlaneStressQ4Workspace.tsx`, `src/PlaneStressQ8Workspace.tsx` | Covered for named adapter paths and UI dispatch; CI #2319 passed | Adapters remain experimental and require explicit opt-in; browser E2E and deployed preview acceptance remain open |
| SOL-09 | Common raw continuum post-processing | `src/fem/solver-postprocess.test.ts` | Covered for entity coverage, integration-point counts and finite raw fields | No implicit nodal stress extrapolation/recovery |
| SOL-10 | Rust/WASM second-engine integration through the common versioned Registry and Worker | `src/fem/rust-q4-wasm-adapter.ts`, `src/fem/rust-q4-wasm-adapter.test.ts`, `src/fem/solver-orchestrator.ts`, `src/fem/solver-client.ts`, `rust/wasm-q4-prototype/src/lib.rs`, `src/q4_bbar.rs`, `src/q4_global.rs`, `src/contract.rs`, `src/fem/benchmarks/rust-q4-mms-cross-engine.test.ts`, `.github/workflows/rust-wasm-q4-prototype.yml` | Partial — Rust Q4 prototype gates P0–P5 are verified for named cases: native sparse LLT/WASM target, Q4 element/global sparse solve, affine patch, rigid-body/energy-mode checks, load integration, contract-v1 adapter, Node and Chromium Worker execution, plane-stress MMS and plane-strain B-bar MMS. Plane-stress L2 errors match TypeScript standard Q4 on four meshes; plane-strain B-bar versus TypeScript standard Q4 is compared by convergence trend/order only. A separate divergence-free B-bar MMS on smoothly warped meshes (`nu=0.30,0.45,0.49,0.499`; 2/4/8/16 divisions) passed Rust run [46956793115](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793115): 38 native tests, locked WASM release, Node Worker and real Chromium Worker; final L2 orders 1.9961–1.9966 and near-incompressible/baseline fine-mesh displacement-error ratio 0.99535. Ordinary CI [46956793059](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793059) passed 629 tests, 7 intentional skips and production build | Registered in the common Solver Registry as an experimental adapter with lower priority; explicit opt-in is required and it is not production-qualified. Production preview/CSP/non-root base path, wider severe/skew/trapezoidal mesh families, independent stress/energy reference comparisons, resource/performance/memory qualification and cancellation semantics remain gates. A separate C/Emscripten SuiteSparse AMD WASM ordering path is outside this Rust row; its native/WASM, Node integration and real Chromium Worker smoke passed run [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), but its Q4 evidence spans eight 12×4 runs; AMD was slower than RCM in six and faster in two, with higher fill in all eight; graph-only timing advantage was not repeatable; it does not justify changing RCM/default ordering |

## 6. Mesh adaptivity and error assessment

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| ADP-01 | Q4 refinement topology and mesh transfer | `src/fem/q4-adaptive-topology.test.ts`, `src/fem/q4-red-refinement.test.ts`, `src/fem/q4-refinement-transfer.test.ts`, `src/fem/q4-red-refinement-transfer.test.ts` | Covered for implemented refinement patterns and transfer | Not a general hp/anisotropic/nonconforming framework |
| ADP-02 | Adaptive solve and verification loop | `src/fem/q4-adaptive-solve.test.ts`, `src/fem/q4-adaptive-verification.test.ts`, `src/fem/benchmarks/q4-adaptive-vs-uniform.test.ts` | Partial; named Q4 studies | Results are case-bounded |
| ADP-03 | Error indicator validity/effectivity | `src/fem/q4-stress-error.test.ts`, `src/fem/stress-jump.test.ts`, `src/fem/stress-recovery.test.ts` | Partial; heuristic indicators and recovery tests | Not a certified upper bound; effectivity across known exact errors and material interfaces remains open |
| ADP-04 | Goal-oriented or guaranteed error estimators | No complete DWR/equilibrated estimator suite identified | Gap | Not implemented |

## 7. Results, reports and reproducibility

| Requirement ID | Requirement | Automated test mapping | Coverage | Remaining boundary |
|---|---|---|---|---|
| OUT-01 | Raw integration-point stress/strain and common result view | `src/fem/solver-postprocess.test.ts`, element and adapter tests | Covered for named CST/Q4/Q8 record structures | Raw values are distinct from recovered/averaged fields |
| OUT-02 | Stress recovery and path extraction | `src/fem/stress-recovery.test.ts`, `src/fem/q4-path-probe.test.ts`, `src/fem/path-probe-export.test.ts` | Partial to covered for implemented algorithms | Recovery is method-dependent; no universal smooth nodal stress field |
| OUT-03 | Reactions, displacement, contours and report display | Workspace integration and solver tests | Partial | No single end-to-end browser acceptance suite identified |
| OUT-04 | Reproducibility manifest with exact inputs, mesh, versions and output hashes | No complete manifest test identified | Gap | Printable report is not a reproducibility package |
| OUT-05 | Browser offline, IndexedDB backup/restore and device lifecycle | `src/project-storage.test.ts` covers limited storage failures | Partial | Browser/device matrix and long-term data migration remain open |

## 8. Verification, validation and qualification separation

| Evidence question | Current evidence | Status |
|---|---|---|
| Code verification | Element identities, Jacobians, patch tests, load integration, solver algebra/contract tests and MMS cases | Verified for stated cases; not exhaustive |
| Solution verification | Selected mesh convergence, observed-order, benchmark QoI, residual, equilibrium and solver sensitivity studies | Solution-verified for named cases only |
| Model validation | S235 Run #48 reproduces the software pipeline, but the same-specimen/same-acquisition spatial hold-out, DIC uncertainty/artifacts and boundary-condition ambiguity do not establish independent validation; CLOVER PMMA remains a screened candidate without file-level/license audit | `insufficient_evidence`; not validated |
| Independent code comparison | Stage H TypeScript↔Rust differential cases and one matched one-element Civil Q4↔CalculiX CPS4 patch passed; multi-element CalculiX and commercial Abaqus/ANSYS parity remain open | Partial / case-bounded; not a substitute for validation |
| Intended-use qualification | Capability qualification register now exists and records per-capability scope and promotion gates; no capability has passed all intended-use gates | Not qualified |

## 9. Priority gaps and acceptance work

Ordered to follow the master roadmap:

1. Maintain the existing capability qualification register and keep it synchronized with this matrix, the benchmark index and the master status register.
2. Audit and improve solver matrix-class diagnostics before adding general indefinite/nonsymmetric algorithms.
3. Close reproducibility gaps: preserve exact model/mesh/options/output hashes and environment metadata in a machine-readable run package.
4. Add an end-to-end browser acceptance suite for project lifecycle, solve, post-processing, report and export.
5. Complete multi-element independent-code comparisons with matched formulations, geometry, boundary conditions, QoIs and post-processing conventions.
6. Plan experimental validation only for a clearly bounded intended use and datasets with provenance and uncertainty; S235 is not an independent validation pass.
7. Continue Q8 distortion and Q9 comparison work only within the documented experimental research scope; do not promote them by test-count alone.
8. Implement and test MOD-08 through MOD-10: natural-language input, sketch-to-model review, and the complete guided eight-step FEM workflow.

## 10. Change control

When implementation changes:
- update the requirement row and linked test path in this matrix;
- update the capability qualification register;
- update `known-limitations.md` and the relevant benchmark evidence document;
- attach actual workflow/run and artifact identifiers where applicable;
- do not convert a skipped opt-in test into a pass;
- do not promote a capability status solely because the ordinary CI build is green.
