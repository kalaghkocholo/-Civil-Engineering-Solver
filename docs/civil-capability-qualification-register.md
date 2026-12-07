# Civil capability qualification register

**Register version:** 1.0  
**Review date:** 2026-12-07; code baseline `a454eabc0a44030ef988a3dd3629cc12a3e86522`, CI run #2319 passed  
**Branch:** `main`  
**Authority:** Scientific & Engineering Requirements, V&V & Qualification Plan, Master Development Roadmap, Known Limitations and Requirements-to-Test Traceability Matrix.

## 1. Purpose and rules

This register defines the current capability boundary and the evidence required before Civil makes stronger engineering claims. Each record applies only to its stated physics, formulation, numerical settings, mesh family, quantities of interest (QoIs) and intended use.

No capability in this initial register is declared **Qualified for intended use**. The project currently has code-verification and selected solution-verification evidence, but no controlled experimental validation campaign establishing a general structural-design intended use. The S235 software benchmark is reproducible in CI, but its scientific evidence remains `insufficient_evidence` for independent physical validation.

The exact status vocabulary is:

- **Implemented**
- **Verified for stated cases**
- **Solution-verified for stated cases**
- **Validated for stated use**
- **Qualified for intended use**
- **Experimental**
- **Unsupported**

A green CI run establishes software/build health for the tested commit. It does not automatically advance a capability's engineering status.

## 2. Register summary

| Capability ID | Capability | Current status | Bounded intended use | Promotion blocked by |
|---|---|---|---|---|
| TRUSS-2D-LS | 2D pin-jointed linear-static truss | Verified for stated cases | Educational/small-model analysis of explicitly idealized axial-member systems | Broader independent comparison, report/reproducibility qualification |
| CST-2D-PS | CST plane stress | Solution-verified for stated cases | 2D small-strain isotropic linear elasticity for the named patch/MMS/benchmark configurations | Broader distorted-mesh and independent-code evidence; intended-use approval |
| CST-2D-PE | CST plane strain | Solution-verified for stated cases | 2D small-strain isotropic plane-strain configurations in named tests | Near-incompressible formulation, broader benchmark and independent comparison |
| Q4-2D-PS | Standard fully integrated Q4 plane stress | Solution-verified for stated cases | Named affine/MMS/Cook/Kirsch/Inglis and other documented configurations | Locking-sensitive cases, wider mesh/geometry coverage, independent comparison |
| Q4-2D-PE-BBAR | Q4 plane strain with element-averaged volumetric B-bar | Solution-verified for stated cases | Named affine/MMS and Lamé-cylinder configurations | Broader topology/distortion/material evidence and independent comparison |
| Q4-ALT | Q4 EAS5 and Pian–Sumihara Q1/PS | Experimental | Controlled comparison only; explicit user selection | Broader distortion, topology, near-incompressibility, robustness and independent evidence |
| CST-PCG | Sparse CST PCG | Experimental | Controlled sparse-solver evaluation for admissible SPD reduced systems | Robust preconditioning, larger-scale memory/performance and broader solver verification |
| Q4-PCG | Sparse Q4 PCG | Experimental | Controlled evaluation for admissible SPD reduced systems | Conditioning robustness, broader fallback tests and resource qualification |
| Q4-CHOL | Sparse Q4 Cholesky | Experimental | Explicit comparison path for supported SPD systems | Production-grade ordering/factorization, resource and wider numerical evidence |
| Q4-AMD-ORDERING | SuiteSparse AMD 3.3.4 C/Emscripten WASM ordering | Experimental | Explicit optional ordering for supported SPD Q4 reduced matrices | Worker-inclusive performance and memory, irregular/larger meshes, production CSP/non-root deployment, repeated-run qualification; eight 12×4 Q4 runs show mixed timing (AMD slower in six, faster in two) but higher fill in every run, so no default promotion |
| Q4-ADAPT | Q4 refinement and adaptive solve utilities | Implemented; verified for stated topology/transfer cases; SPR + residual v2 estimator remains heuristic-not-certified | Controlled h-refinement and marking studies only; no certified accuracy claim | Data oscillation, equilibrated stress reconstruction, reliability constants, MMS/effectivity/efficiency studies, broader interface/boundary/load cases, QoI-specific validation |
| Q8-2D | Q8 continuum kernel and dedicated workspace | Experimental | Research/benchmark runs through the documented kernel and contract-backed Worker API; explicit experimental opt-in | Complete distorted-mesh evidence, broader geometry, solver/post-processing and intended-use qualification |
| Q9-MMS | Q9 MMS/quadrature comparison kernel | Experimental | Named Q9 MMS and 3×3/5×5 sensitivity studies only | Complete Q9 element/assembly/loads/mesh-quality/post-processing/project/UI qualification |
| SOLVER-V1 | Versioned solver contract, scope preflight, UI capability gates, per-family algorithm declaration and experimental opt-in enforcement | Verified for stated scope/selection cases; all registered numerical adapters remain experimental | Fail-closed analysis-scope classification; deterministic selection; workspace opt-in; independent engine/model-formulation opt-in enforced before dispatch | Full model classification for loads/constraints/mesh classes, browser E2E/deployed-preview acceptance, cross-engine conformance and intended-use qualification |
| PROJECT-IO | CESPROJ schemas and local project persistence | Implemented; verified for stated schema cases | Local save/open/import/export for supported versions | Browser/device lifecycle, migration, backup/restore and offline acceptance |
| REPORT-RAW | Shared raw post-processing and printable reports | Implemented; partially verified | Inspection of documented raw result fields and printable reports | End-to-end report acceptance and machine-readable reproducibility manifest |
| VALIDATION-2D | Experimental/physical validation of 2D continuum models | Unsupported / not established | None claimed | Controlled physical dataset, uncertainty, model-discrepancy and validation-domain review |
| FEM-3D-NL | General 3D and nonlinear analysis families | Unsupported | None claimed | Separate formulation, implementation and qualification programs |

## 3. Individual qualification records

### TRUSS-2D-LS — 2D pin-jointed linear-static truss

- **Status:** Verified for stated cases.
- **Intended use:** Educational and research analysis of small, explicitly idealized 2D pin-jointed systems in which members carry axial force only.
- **Excluded use:** Frame action, bending, shear deformation, geometric/material nonlinearity, dynamics, buckling, contact, fatigue, design-code checks and safety-critical decisions.
- **Physics/model:** Small-displacement, linear-elastic, constant member properties; SI units.
- **Element/formulation:** Existing 2D axial truss member.
- **Solver:** Dense direct TypeScript kernel; small-model capacity limit applies.
- **Evidence:** `src/solver.test.ts`, `src/fem/typescript-truss-solver-adapter.test.ts`, `src/fem/solver-contract.test.ts`.
- **Acceptance gates:** Analytical axial and inclined-member cases; displacement/member force/stress/reaction checks; equilibrium and singular-system rejection; matched independent reference case; reproducible report.
- **Known limitations:** Small dense kernel; no general frame or continuum behavior.
- **Open anomalies/risks:** A full independently configured reference-solver comparison and end-to-end report qualification are not recorded in this register.
- **Owner/reviewer:** Civil project; technical reviewer TBD.
- **Promotion decision:** Keep at “Verified for stated cases” until the missing evidence and intended-use review are complete.

### CST-2D-PS — CST plane stress

- **Status:** Solution-verified for stated cases.
- **Intended use:** Named 2D small-strain isotropic linear-elastic plane-stress configurations supported by the CST workspace and documented tests.
- **Excluded use:** Plane strain, near-incompressible mixed formulations, curved/high-order geometry, local stress-gradient accuracy claims, nonlinear response, 3D and safety-critical design.
- **Physics/model:** Isotropic linear elasticity; plane stress; small strain/displacement; constant thickness per element.
- **Element/formulation:** Three-node constant-strain triangle; one constant strain/stress state per element.
- **Solver:** Dense direct reference path and experimental sparse Jacobi-PCG path; 300-DOF dense and 10,000-DOF sparse guards.
- **Evidence:** `src/fem/plane-stress-cst.test.ts`, `src/fem/plane-stress-cst-sparse.test.ts`, `src/fem/plane-stress-body-force.test.ts`, `src/fem/plane-stress-edge-traction.test.ts`, `src/fem/benchmarks/cst-manufactured-solution.test.ts`, `src/fem/benchmarks/material-interface-patch.test.ts`.
- **Acceptance gates:** Element identities and stiffness properties; affine patch; body/edge-load integration; plane-stress MMS with declared QoIs and observed order; equilibrium; distorted-mesh study; independent-code comparison.
- **Known limitations:** Piecewise constant stress/strain; no CST sparse-direct backend; recovery/averaging is a separate operation.
- **Open anomalies/risks:** The MMS evidence does not establish accuracy for arbitrary stress gradients, arbitrary distorted meshes or physical prediction.
- **Owner/reviewer:** Civil project; technical reviewer TBD.
- **Promotion decision:** Keep case-bounded; do not claim general CST qualification.

### CST-2D-PE — CST plane strain

- **Status:** Solution-verified for stated cases.
- **Intended use:** Named 2D small-strain isotropic plane-strain configurations in the documented patch and MMS tests.
- **Excluded use:** Near-incompressible behavior requiring a mixed/assumed-pressure treatment; 3D solids; nonlinear and safety-critical analyses.
- **Physics/model:** Isotropic linear plane strain with out-of-plane normal stress recovery.
- **Element/formulation:** Three-node constant-strain triangle.
- **Solver:** Dense direct and experimental sparse PCG.
- **Evidence:** `src/fem/plane-strain-cst.test.ts`, `src/fem/plane-stress-cst-sparse.test.ts`, `src/fem/benchmarks/cst-manufactured-solution.test.ts`.
- **Acceptance gates:** Plane-strain constitutive checks; affine patch; out-of-plane stress and von Mises recovery; plane-strain MMS; equilibrium; broader material/mesh cases; independent reference.
- **Known limitations:** No B-bar or mixed-pressure CST formulation.
- **Open anomalies/risks:** Near-incompressible locking sensitivity is not resolved by the current CST formulation.
- **Owner/reviewer:** Civil project; technical reviewer TBD.
- **Promotion decision:** Case-bounded solution verification only.

### Q4-2D-PS — Standard fully integrated Q4 plane stress

- **Status:** Solution-verified for stated cases.
- **Intended use:** Named plane-stress affine, MMS, Cook membrane, Kirsch/Inglis and other documented Q4 configurations.
- **Excluded use:** General shear-locking-sensitive bending claims, arbitrary severe distortion, nonlinear mechanics, 3D and safety-critical design.
- **Physics/model:** Isotropic linear elasticity, small strain, plane stress.
- **Element/formulation:** Four-node bilinear isoparametric Q4, full 2×2 Gauss integration.
- **Solver:** Dense direct; experimental sparse PCG; experimental sparse-direct Cholesky.
- **Evidence:** `src/fem/q4-element.test.ts`, `src/fem/plane-stress-q4.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts`, `src/fem/benchmarks/q4-manufactured-solution.test.ts`, `src/fem/benchmarks/q4-cook-membrane.test.ts`, `src/fem/benchmarks/q4-kirsch.test.ts`, `src/fem/benchmarks/q4-inglis-ellipse.test.ts`, `src/fem/benchmarks/q4-cantilever.test.ts`.
- **Acceptance gates:** Shape/Jacobian identities; affine and distorted patch; plane-stress MMS; mesh convergence with predeclared QoIs; load integration; force/moment balance; locking diagnostics; independent-code comparison.
- **Known limitations:** Fully integrated bilinear Q4 can shear-lock in slender/bending-dominated cases; stress is retained at four Gauss points before any separate recovery operation.
- **Open anomalies/risks:** The tested Cook and cantilever studies do not establish universal behavior across arbitrary topologies and distortions.
- **Owner/reviewer:** Civil project; technical reviewer TBD.
- **Promotion decision:** Keep case-bounded; preserve standard Q4 as the default only within documented scope.

### Q4-2D-PE-BBAR — Q4 plane strain with B-bar

- **Status:** Solution-verified for stated cases.
- **Intended use:** Named plane-strain affine/MMS and near-incompressible Lamé-cylinder configurations.
- **Excluded use:** Universal near-incompressibility or volumetric-locking claims; nonlinear, severe-distortion and general 3D use.
- **Physics/model:** Isotropic linear plane strain.
- **Element/formulation:** Bilinear Q4 with element-averaged volumetric B-bar operator.
- **Solver:** Dense direct and experimental sparse paths.
- **Evidence:** `src/fem/q4-element.test.ts`, `src/fem/plane-stress-q4.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts`, `src/fem/benchmarks/q4-manufactured-solution.test.ts`, `src/fem/benchmarks/q4-lame-cylinder.test.ts`; production evidence review in `docs/production-evidence-review-2026-11-29.md`.
- **Acceptance gates:** B-bar operator consistency; plane-strain MMS; near-incompressible analytical benchmark; multiple mesh levels; solver/equilibrium checks; independent reference comparison.
- **Known limitations:** Targeted volumetric treatment only; not a universal cure for all locking or distortion issues.
- **Open anomalies/risks:** Lamé evidence uses polygonal quarter-annulus geometry and is not nonlinear pressure-vessel validation.
- **Owner/reviewer:** Civil project; technical reviewer TBD.
- **Promotion decision:** Case-bounded solution verification only.

### Q4-ALT — EAS5 and Pian–Sumihara Q1/PS

- **Status:** Experimental.
- **Intended use:** Controlled formulation comparison and explicitly selected research runs.
- **Excluded use:** Automatic default selection, universal locking-immunity claims, nonlinear and broad severe-distortion claims.
- **Evidence:** `src/fem/q4-eas5.test.ts`, `src/fem/q4-pian-sumihara.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts`, Cook/cantilever/Lamé comparison sections in `docs/production-evidence-review-2026-11-29.md`.
- **Acceptance gates:** Independent element theory review; rectangular/skew/distorted patch; plane-stress and plane-strain behavior; near-incompressible and bending-dominated benchmark matrix; mesh/tolerance sensitivity; independent implementation comparison.
- **Known limitations:** Current comparisons cover selected linear-elastic mesh families only; no universal timing or robustness winner is established.
- **Open anomalies/risks:** Wider topology, severe-distortion and nonlinear robustness evidence remains absent.
- **Owner/reviewer:** Civil project; formulation reviewer TBD.
- **Promotion decision:** Retain explicit opt-in; do not promote to default.

### CST-PCG, Q4-PCG and Q4-CHOL — sparse solver routes

- **Status:** Experimental.
- **Intended use:** Controlled solution of supported, sufficiently constrained SPD reduced systems within documented DOF limits.
- **Excluded use:** Indefinite/nonsymmetric systems, arbitrary singular systems, universal large-scale performance claims.
- **Evidence:** `src/fem/solver-manager.test.ts`, `src/fem/plane-stress-cst-sparse.test.ts`, `src/fem/plane-stress-q4-sparse.test.ts`, `src/fem/sparse-cholesky.test.ts`, `src/fem/benchmarks/q4-sparse-direct-verification.test.ts`, `src/fem/benchmarks/q4-sparse-ordering.test.ts`, `src/fem/benchmarks/q4-sparse-solver-comparison.test.ts`.
- **Acceptance gates:** Explicit matrix-class compatibility; independent factorization/solver checks; dense/sparse agreement; residual and equilibrium criteria; failure/fallback transparency; memory and runtime benchmarking on representative models; capacity and conditioning study.
- **Known limitations:** PCG requires SPD compatibility. Q4 Cholesky is experimental. General LDLᵀ, LU, MINRES, GMRES and AMG routes are not implemented.
- **Open anomalies/risks:** Manager selection is not yet a comprehensive matrix-aware classification system; resource caps are software guards, not performance qualification.
- **Owner/reviewer:** Civil project; numerical linear algebra reviewer TBD.
- **Promotion decision:** Keep experimental; do not broaden solver eligibility without mathematical compatibility tests.

### Q4-AMD-ORDERING — SuiteSparse AMD 3.3.4 C/WASM ordering

- **Status:** Experimental; verified for the named native/WASM and browser-Worker fixtures.
- **Intended use:** Explicit opt-in fill-reducing ordering of symmetric positive-definite Q4 reduced stiffness matrices before the existing TypeScript sparse Cholesky factor/solve.
- **Excluded use:** Default ordering, general sparse factorization backend, indefinite/nonsymmetric matrices, 3D performance claims or production solver qualification.
- **Evidence:** Dedicated workflow [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), artifact [15637094800](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955/artifacts/15637094800): native C and WASM smoke, actual SuiteSparse AMD 3.3.4 Node integration, 12×4 Q4 cantilever, nonconforming Q4/MPC case and real Chromium module-Worker smoke. A second execution is recorded in [run 46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), artifact [15638815487](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825/artifacts/15638815487); a third run [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), artifact [15638936266](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606/artifacts/15638936266), also passed. The fourth run [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389), artifact [15638557274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389/artifacts/15638557274), passed 10 Vitest files/56 tests including malformed Worker-request validation and real Chromium Worker smoke. The fifth run [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifact [15639105252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742/artifacts/15639105252), also passed the 10-file/56-test suite and real Chromium Worker smoke. Three additional documentation-triggered full reruns [46939895075](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075), [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221) also passed.
- **Observed result:** Across five primary 12×4 Q4 cantilever runs, AMD median total times were 13.664, 12.405, 9.023, 7.597 and 8.010 ms versus RCM 10.022, 7.066, 8.983, 8.959 and 4.959 ms. Three additional documentation-triggered reruns produced AMD/RCM medians 18.751/8.052, 8.806/10.178 and 11.466/9.360 ms. Across all eight runs AMD was slower in six and faster in two, but had more factor nonzeros/fill than RCM in all eight (1607/678 versus 1528/599). The graph-only timing advantage varied across runs. Keep RCM/default policy unchanged.
- **Acceptance gates:** Worker-inclusive total timing; multiple Q4 sizes and irregular topologies; peak memory and WASM/JS memory; production CSP and non-root base path; cross-run stability; exact numerical equivalence and engineering equilibrium.
- **Known limitations:** Browser smoke exercises ordering in a real Worker but not a full Q4 solve in that Worker. The Q4 benchmark invokes the actual WASM module in Node and uses the same TypeScript Cholesky numeric kernel for all orderings. No cooperative cancellation or enforceable memory budget is provided by this ordering module.
- **Owner/reviewer:** Civil project; sparse numerical ordering reviewer TBD.
- **Promotion decision:** Keep experimental/opt-in. Do not promote AMD or change the default ordering from the current evidence.

### Q4-ADAPT — Q4 refinement and adaptive solve

- **Status:** Refinement/topology/transfer utilities are implemented and verified for stated cases. The current estimator v2 is explicitly **heuristic-not-certified**.
- **Intended use:** Controlled h-refinement and Dörfler marking studies for supported Q4 topologies. The combined indicator is a ranking/marking aid, not a measured bound on solution error.
- **Excluded use:** Guaranteed upper bounds, certified accuracy, general hp/anisotropic adaptivity, goal-oriented optimization, robust near-incompressible estimates and guaranteed effectivity.
- **Evidence:** `src/fem/q4-adaptive-refinement.test.ts`, `src/fem/q4-adaptive-topology.test.ts`, `src/fem/q4-adaptive-solve.test.ts`, `src/fem/q4-adaptive-verification.test.ts`, `src/fem/q4-refinement-transfer.test.ts`, `src/fem/q4-red-refinement-transfer.test.ts`, `src/fem/q4-stress-error.test.ts`, `src/fem/q4-residual-error.ts`, `src/fem/benchmarks/q4-adaptive-vs-uniform.test.ts`, `src/fem/benchmarks/q4-inglis-adaptive-study.test.ts`.
- **Estimator identity:** `q4-zz-spr-residual-v2`; result fields include `evidenceStatus=heuristic-not-certified`, `guaranteedUpperBound=false`, and machine-readable omitted terms.
- **Implemented contributions:** ZZ/SPR recovered-versus-Gauss stress energy; element equilibrium/body-force residual using bilinear interpolation of Gauss stresses; same-material interior traction jumps; traction jumps across material interfaces; and Neumann boundary traction residuals. The UI displays each contribution separately.
- **Residual scaling and boundary semantics:** Practical `h_K/h_e` scaling with `1/E` weighting is heuristic and has no proved reliability constant. A boundary traction not explicitly listed is treated as zero natural traction. Prescribed displacement components at both edge endpoints are excluded from the corresponding Neumann residual component; concentrated nodal-load singularities are not resolved by this estimator.
- **Known omissions:** Singularity/data-oscillation treatment, locally equilibrated `H(div)` stress reconstruction, computable reliability constants and proof of a guaranteed upper bound. The interpolated Gauss stress is not an equilibrated stress field.
- **Adaptive acceptance semantics:** `accuracyAssessment` can report `heuristic-target-reached`, `stopped-before-heuristic-target` or `response-stability-not-met`; `errorBoundCertified` is always false. A target indicator or stable global response is not proof of local stress accuracy.
- **Next estimator program:** (1) add data oscillation and load/material projection terms; (2) compare against exact manufactured errors and independent references across regular/distorted meshes, loads, supports and material interfaces; (3) study equilibrated H(div)-conforming stress reconstruction and local Neumann patch problems; (4) derive/verify computable reliability constants and assumptions before any guaranteed-bound claim; (5) qualify QoI-specific estimators separately, including DWR for goal-oriented quantities and singularity-aware stress treatment.
- **Acceptance gates:** Parent/child topology invariants; conservative/consistent field transfer; estimator reliability/efficiency and effectivity; boundary/interface/body-force residuals; data oscillation; near-incompressible robustness; singular QoI behavior; comparison to uniform refinement under matched accuracy and resource budgets.
- **Owner/reviewer:** Civil project; adaptivity reviewer TBD.
- **Promotion decision:** Keep adaptive refinement for controlled studies; current estimator may guide marking only. Do not claim certified adaptive error control until mathematical assumptions, constants, implementation and independent tests are reviewed.

### Q8-2D — Q8 continuum kernel

- **Status:** Experimental.
- **Intended use:** Controlled research and benchmark comparisons through the documented kernel/Worker API.
- **Excluded use:** General-purpose UI capability, broad production plane-stress/plane-strain claims, design use.
- **Evidence:** `src/fem/q8-element.test.ts`, `src/fem/q8-global.test.ts`, `src/fem/benchmarks/q8-patch-test.test.ts`, `src/fem/benchmarks/q8-mms.test.ts`, `docs/q8-distorted-mesh-research-and-verification-plan.md`; relevant evidence workflows and artifacts are linked from that plan.
- **Acceptance gates:** Complete element/assembly and load tests; controlled distortion families and multi-seed studies; stiffness/error quadrature sensitivity; mesh convergence; post-processing and serialization; matched independent-code cases.
- **Known limitations:** Dedicated Q8 UI workspace exists; it remains experimental, with arbitrary geometry and complete distorted-mesh/solver qualification still open.
- **Open anomalies/risks:** Distortion response is geometry-family dependent; the GCEE proposal is not a certified a-posteriori estimator.
- **Owner/reviewer:** Civil project; higher-order element reviewer TBD.
- **Promotion decision:** Retain experimental status.

### Q9-MMS — Q9 comparison kernel

- **Status:** Experimental.
- **Intended use:** Named MMS and stiffness-quadrature sensitivity comparisons only.
- **Excluded use:** General Q9 production solving or user-facing capability claims.
- **Evidence:** Code commit `d5dd298802b7a07106a379a545043d7d36453a96`; CI run [46751860419](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860419); evidence workflow [46751860421](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860421); details in the V&V plan Section 10.1.
- **Acceptance gates:** Dedicated Q9 element, assembly, body/edge-load, mesh-quality, post-processing, project serialization, contract, UI and independent comparison coverage.
- **Known limitations:** Current evidence is limited to the named MMS kernel and two mesh families.
- **Open anomalies/risks:** General Q9 solver contract and workspace are not established.
- **Owner/reviewer:** Civil project; higher-order element reviewer TBD.
- **Promotion decision:** Do not advertise as a general Q9 solver.

### SOLVER-V1 — Engine-neutral solver contract

- **Status:** Interface and fail-closed scope/algorithm selection verified for stated cases; current numerical adapters remain experimental.
- **Intended use:** Versioned request/result boundary, pre-solve physics-scope assessment and deterministic engine selection for declared 2D kernels.
- **Excluded use:** Claim of a production second engine, automatic fallback after numerical failure, or support for physics not declared by the adapter.
- **Evidence:** `src/fem/solver-contract.test.ts`, `src/fem/solver-orchestrator.test.ts`, `src/fem/typescript-solver-adapter.test.ts`, `src/fem/typescript-truss-solver-adapter.test.ts`, `src/fem/q4-contract-result.test.ts`, `src/fem/solver-postprocess.test.ts`, `src/fem/solver.worker.ts`, `docs/solver-contract-v1.md`.
- **New preflight behavior:** `assessSolverModelScope` classifies the requested analysis as implemented-case-bounded, experimental, unsupported or invalid before dispatch. Unsupported analysis types/families/dimensions return `unsupported-analysis-scope` and invalid definitions return `invalid-analysis-scope` without invoking an engine. The Worker exposes `assess-solver-scope` for preflight use before solve.
- **Algorithm gate:** `SolverCapabilities.solverAlgorithms` declares algorithms per element family. Explicit preferences not declared by an engine are rejected during registry selection rather than failing inside an incompatible adapter.
- **Selection outcomes:** `selected`, `experimental-opt-in-required`, `unsupported`, `engine-disabled`, `engine-not-registered`.
- **Acceptance gates:** Complete physics-model capability coverage for supported loads/constraints/mesh classes and output quantities; browser E2E and deployed-preview acceptance; contract stability and schema migration policy; cross-engine contract tests; matched benchmark comparison; cancellation/resource/provenance tests; dependency/license review; intended-use qualification.
- **Known limitations:** The Registry now integrates TypeScript Truss, TypeScript Continuum and Rust/WASM Q4 adapters. All declare experimental maturity; the Rust adapter is lower priority and requires explicit opt-in, so this is not a production-qualified second engine. The workspace capability gate is present for Truss, CST, Q4 and Q8; it separates engine maturity from model-formulation maturity. Registry selection independently enforces opt-in for experimental engines and experimental model formulations. Preflight scope classification is based on analysis metadata; it is not yet a full physics-model classifier and does not replace mesh, load, support, matrix-conditioning or structural-stability checks.
- **Open anomalies/risks:** Operator representation and algorithm contract are not yet fully separated for matrix-free/distributed cases. Rust/WASM prototype P0–P4 gates passed in run 46841015636 (artifact 15583597880): native sparse LLT, wasm32 build, no-Rayon feature check, Q4 element and rigid-body tests, analytic stiffness-row reference, one- and two-element affine patches, sparse global solve, reactions, residual/equilibrium, Gauss-point stress/strain recovery, contract-v1 JSON adapter and Node Worker execution. Body-force and all-four-edge traction integration passed in run 46844715748 (artifact 15586625464); real Chromium Worker execution passed in run 46843741371. Plane-stress MMS passed in run 46845771676 (artifact 15586536541), and plane-strain B-bar MMS passed in run 46848253943 (artifact 15588005358). The cross-engine ordinary CI run 46930314752 passed 614 tests and 7 intentionally gated skips; it compares plane-stress errors directly and plane-strain convergence orders without claiming equivalence between B-bar and standard Q4. The full-domain Jacobian and committed Cargo.lock are verified by Rust workflow 46935220132 (33 native tests, locked wasm32 release build and Chromium Worker). Contract tolerance/quantity parity and the local locked browser build script are verified by Rust workflow 46935491360 (34 native tests, WASM build, Node Worker and Chromium Worker); artifact 15637301972 retains the generated WASM/bindings and lockfile. The compiler/action pin was verified by Rust workflow 46936970960 (Rust 1.100.1, 34 native tests, WASM release and both browser jobs). Ordinary CI 46936971054 passed 620 tests with 7 intentional skips and the production build. Production CSP/non-root base-path, broader severe-distortion families, independent stress/energy QoI comparison, measured resource/performance qualification and cooperative cancellation semantics remain gates. The Rust bridge enforces a 384 MiB conservative working-set ceiling beneath a verified 512 MiB WASM linear-memory maximum, reports WASM linear-memory high-water capacity, applies a Worker runtime deadline and bounds the queue to one active plus two waiting requests; Rust run [46958011893](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46958011893) and CI [46959850592](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46959850592) passed. This is not a browser-tab/OS RSS cap; JS heap and allocator-used memory are not measured, and faer has no cooperative cancellation. A separate divergence-free B-bar MMS on smooth-warp meshes (`nu=0.30–0.499`, 2/4/8/16 divisions) passed Rust run [46956793115](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793115): final L2 orders were 1.9961–1.9966 and the `nu=0.499/0.30` fine-mesh displacement-error ratio was 0.99535. This is bounded verification, not general locking qualification. No production second engine is qualified.
- **Owner/reviewer:** Civil project; architecture reviewer TBD.
- **Verification update 2026-12-07:** CI [run #2319](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47889352446) on code commit `a454eabc0a44030ef988a3dd3629cc12a3e86522` passed TypeScript validation, 770 tests (9 intentional skips) and production bundling. This is software verification of the committed Registry/UI integration, not browser deployment or engineering qualification.
- **Promotion decision:** Keep contract as internal v1 boundary; describe Rust only as a registered experimental adapter; do not claim multi-engine production qualification.

### PROJECT-IO and REPORT-RAW — persistence, post-processing and reports

- **Status:** Implemented; selected schema and raw-result paths verified.
- **Intended use:** Local save/reopen/import/export for supported CESPROJ versions and inspection of documented raw result fields.
- **Excluded use:** Permanent archival guarantee, complete offline/device acceptance, universal stress recovery, reproducibility certification.
- **Evidence:** `src/project.test.ts`, `src/project-storage.test.ts`, `src/fem/solver-postprocess.test.ts`, `src/fem/stress-recovery.test.ts`, `src/fem/q4-path-probe.test.ts`, `src/fem/path-probe-export.test.ts`.
- **Acceptance gates:** Browser/device lifecycle; version migration and backup/restore; end-to-end solve/report/export acceptance; report provenance; exact input/mesh/options/output hashes; reproducible machine-readable run manifest.
- **Known limitations:** IndexedDB can be evicted; print-to-PDF depends on browser/OS; raw Gauss values are not automatically nodal recovered stresses.
- **Open anomalies/risks:** No complete run manifest and no full end-to-end browser acceptance matrix.
- **Owner/reviewer:** Civil project; product QA reviewer TBD.
- **Promotion decision:** Keep implemented status; do not describe as a complete reproducibility package.

### VALIDATION-2D — Physical validation

- **Status:** Unsupported / not established.
- **Intended use:** None claimed at present.
- **Required future evidence:** Controlled specimen/test data; provenance and permitted use; measured material properties; boundary/load conditions; measurement uncertainty; like-for-like QoIs; model-form discrepancy analysis; bounded validation domain; independent review.
- **Promotion decision:** Do not use “validated” for analytical solutions, MMS, published numerical benchmarks or code-to-code comparisons.

## 4. Global qualification gate

A capability may be promoted only after all applicable items are complete and recorded:

1. Theory/formulation and intended-use scope reviewed.
2. Element and assembly code verification passed.
3. Patch/MMS/analytical evidence passed with fixed QoIs and tolerances.
4. Mesh/solution verification passed for the declared mesh and parameter domain.
5. Solver compatibility and failure modes are tested.
6. Independent reference comparison is complete where applicable.
7. Physical validation is complete when predictive physical claims require it.
8. Post-processing and report semantics are documented.
9. Reproducibility inputs, environment, outputs and workflow evidence are retained.
10. Known limitations, unresolved anomalies and reviewer decision are recorded.

## 5. Register maintenance

For every capability-affecting change, update:
- this register;
- `civil-requirements-test-traceability.md`;
- `known-limitations.md`;
- the relevant benchmark/evidence report;
- source tests and actual workflow/artifact references.

Do not advance a status merely because code compiles, a UI control exists, a solver converges, or a test file is present.


## 6. Q4 adaptive evidence update — 2026-12-05

**Evidence commit:** `5c236160a8a276681f90a0ad812364339526565b`  
**Workflow:** [CI run 47187428409](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47187428409) — successful TypeScript validation, unit/integration tests and production bundle; 646 tests passed and 7 skipped. Skipped opt-in tests remain unqualified by this run.

### Q4-ADAPT addendum

- **Current status remains:** implemented, case-bounded / heuristic; not certified and not a general-purpose goal-oriented adaptive solver.
- **Estimator calibration:** regular structured quadratic plane-stress MMS produced effectivity indices 4.5732, 4.8987, 5.0536 and 5.1292 for 2×2 through 16×16 meshes. This is one homogeneous all-Dirichlet family and is not a reliability proof.
- **Global Dörfler Kirsch diagnostic:** base QoI error 0.40962 (64 DOFs), one-cycle adaptive 0.58742 (114 DOFs), uniform 0.38643 (224 DOFs).
- **Critical-zone diagnostic:** global marking selected 4 elements and gave QoI error 0.39083 (84 DOFs); critical-zone marking selected 5 elements, all inside the prescribed zone, and gave QoI error 0.43921 (92 DOFs); uniform gave 0.36526. Zone coverage improved, target QoI error did not.
- **Interpretation:** these measurements do not support a claim that the current heuristic reliably improves the target stress QoI. They also do not establish that critical-zone marking is generally worse; more matched-budget studies are required.
- **Promotion decision:** do not promote Q4-ADAPT to certified estimator, goal-oriented adaptivity, or broadly qualified adaptive accuracy. Preserve `heuristic-not-certified`, `guaranteedUpperBound=false`, and `errorBoundCertified=false`.
- **Required next evidence:** distorted-mesh MMS with exact stress error; independent tests of material-interface and Neumann residual terms; additional load/geometry families; multiple refinement cycles; matched-DOF comparisons; explicit singularity handling and data-oscillation treatment; independent review of estimator theory and assumptions.


## 7. Evidence synchronization update — 2026-12-07

- **Ordinary CI:** [run #2302](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276355), code commit `85824f2`, passed TypeScript validation, unit/integration tests and production bundle. This is software/build evidence only.
- **S235 reproducibility:** [run #48](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276321) completed the Zenodo data retrieval, reproducibility/spatial-calibration tests and report artifact uploads. The benchmark remains a software-reproduction fixture, not an independent physical validation campaign.
- **S235 scientific status:** `insufficient_evidence` for independent validation. The spatial hold-out is from the same specimen/acquisition; DIC measurement artifacts/uncertainty and boundary/load ambiguity remain; no independent experimental stress field is available. Do not promote `VALIDATION-2D`.
- **Cross-engine evidence:** Stage H has bounded TypeScript↔Rust Worker differential cases and one matched one-element Civil Q4↔CalculiX CPS4 patch. Multi-element CalculiX parity and commercial Abaqus/ANSYS comparisons remain open.
- **No status promotion:** these updates do not promote any capability to `Validated for stated use` or `Qualified for intended use`.
