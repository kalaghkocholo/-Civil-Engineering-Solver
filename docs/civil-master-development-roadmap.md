# Civil Master Development Roadmap

**Status:** Governing execution roadmap  
**Adopted:** 2026-11-30  
**Repository policy:** Single `main` branch; do not create development branches.  
**Authority:** Read with [Scientific & Engineering Requirements](civil-scientific-engineering-requirements.md) and [V&V & Qualification Plan](civil-verification-validation-qualification-plan.md).
**Post-IC6 test execution queue:** [Post-IC6 Verification Roadmap (FA)](post-ic6-verification-roadmap-fa.md).

## 1. North-star objective

Build Civil into a professional computational mechanics application whose defined capabilities can be independently verified, solution-verified, validated where required, and qualified for stated intended uses.

The practical milestone is to let a student/engineer submit a Civil analysis in place of a recognized FEA package **when the instructor/client permits it and the exact problem is inside Civil's documented qualified scope**. The report must let a reviewer inspect the model, assumptions, formulation, numerical settings, verification evidence, reference comparisons and limitations.

This is not a promise of universal parity with Abaqus, ANSYS or MSC Nastran. Development is incremental and evidence-gated.

## 2. Execution rules

1. Preserve existing working capabilities and tests; do not weaken assertions to make a new feature pass.
2. Continue directly on `main`; no feature branches.
3. Inspect the current repository and CI evidence before each substantial change.
4. Distinguish source implementation from actual execution evidence.
5. If CI infrastructure fails before jobs execute, report infrastructure failure and do not claim tests passed or failed numerically.
6. No new capability becomes a default until its acceptance gate is met.
7. Keep Q4/CST as the current 2D baseline while broader formulations are developed.
8. Keep experimental Q8 and alternative formulations explicitly labeled until their own gates pass.
9. Do not select the second engine by reputation; use a comparative prototype and benchmark.
10. Do not introduce a third-party hosted solver dependency. Local execution is the default architecture; a Civil-controlled server may be optional later.
11. Review all third-party licenses, transitive dependencies, notices and distribution obligations before adoption.
12. Keep numerical solver choice, element formulation and physical model choice as separate decisions.

## 3. Roadmap stages and exit gates

### Stage 0 — Requirements, SQA and evidence governance

**Objective:** establish the quality system before expanding capability count.

Work:
- maintain the Scientific & Engineering Requirements;
- maintain this roadmap and the V&V/Qualification Plan;
- create requirements-to-test traceability;
- define capability status vocabulary and intended-use records;
- maintain a pre-solve scope gate that rejects unsupported physics/families/dimensions before dispatch;
- declare numerical algorithms per engine and element family; reject undeclared solver preferences before dispatch;
- maintain the exact supported/experimental/unsupported problem inventory in the capability matrix and user-facing diagnostics;
- define benchmark data provenance, licenses and retention;
- create a software quality plan, test plan, configuration management rules and release checklist;
- establish reproducible CI and long-running benchmark workflow conventions.

Exit gate:
- every current capability has an explicit status and known limitations;
- each supported analysis family maps to requirements and tests;
- unsupported analysis types/families are rejected before solver execution, and experimental engines require explicit opt-in;
- solver algorithms are declared per family and incompatible combinations fail closed;
- benchmark artifacts can be traced to source commit and exact input;
- release claims are scoped and evidence-based.

### Stage 1 — Qualify the 2D linear-elastic foundation

**Objective:** make the existing CST/Q4 plane stress/plane strain domain defensible before broad expansion.

Work:
- audit CST and Q4 theory, implementation and recovery conventions;
- retain analytical, MMS and patch tests;
- test element matrix properties, rigid-body modes, integration and distorted-element behavior;
- verify plane stress/plane strain assumptions and sign/unit conventions;
- broaden benchmark families (bar/patch, cantilever, Cook membrane, Kirsch, Inglis, Lamé cylinder, L-shaped domain and mixed/interface cases as applicable);
- separate singular QoIs from nonsingular convergence measures;
- qualify a-posteriori estimators: distinguish heuristic ZZ/SPR indicators from residual estimators and equilibrated guaranteed bounds;
- implemented Q4 estimator v2 combines ZZ/SPR recovery, element equilibrium/body-force residuals, same-material interior jumps, material-interface traction jumps and Neumann boundary residuals; keep its status heuristic-not-certified;
- next estimator work: add data oscillation and load/material projection, run MMS/effectivity/reliability/efficiency studies, compare with uniform refinement under matched budgets, then investigate equilibrated H(div) stress reconstruction and computable reliability constants;
- require effectivity/reliability/efficiency evidence and independent references before promoting an estimator;
- perform multi-level mesh convergence and observed-order studies where valid;
- test reactions, force/moment equilibrium, residual normalization and constraint transformations;
- qualify each formulation separately (standard Q4, B-bar, EAS5, Pian–Sumihara and CST);
- compare with at least one independently configured reference implementation for selected cases;
- produce repeatable reports and raw data.

Exit gate:
- a published capability matrix identifies the exact 2D problem classes that passed;
- each claimed class has analytical/MMS/patch and benchmark evidence appropriate to it;
- convergence and error criteria were predeclared and met;
- the estimator's mathematical status (heuristic, reliable/efficient with constants, or guaranteed upper bound under stated assumptions) is explicit and evidenced;
- discrepancies and limitations are documented;
- no general 2D claim is based on one benchmark alone.

Deliverable: first Civil academic qualification package for bounded 2D linear-elastic cases.

### Stage 2 — Robust sparse algebra and solver manager

**Objective:** make numerical solution selection mathematically compatible, scalable and diagnosable.

Work:
- classify system structure where evidence permits: symmetric/nonsymmetric and positive-definite/indefinite/singular;
- maintain the [Solver/Matrix Compatibility Matrix (FA)](civil-solver-algorithm-compatibility-matrix-fa.md), distinguishing current executable support from target policy;
- maintain per-family algorithm capability declarations and preflight compatibility decisions;
- retain dense direct as a small-model/reference path;
- expand sparse direct paths with robust ordering and factorization diagnostics;
- assess SuiteSparse components (AMD/CHOLMOD and related modules) with pinned, reproducible builds;
- add suitable LDLᵀ and LU routes when justified;
- implement and verify CG/PCG, MINRES and GMRES paths with compatible preconditioners;
- evaluate AMG/hypre and PETSc integration for larger problems;
- make fallback behavior explicit and auditable;
- benchmark memory, fill, iterations, residuals and wall-clock time;
- implement Auto, Assisted and Expert modes with rationale and safe override.

Exit gate:
- a solver compatibility matrix exists;
- invalid solver/matrix combinations are rejected;
- representative benchmark cases pass numerical acceptance criteria;
- solver selection is deterministic or its nondeterminism is documented;
- no backend is selected based on DOF count alone when matrix properties or resource estimates are material.

### Stage 3 — Second-engine technology evaluation and integration

**Objective:** add an independently replaceable, local-capable advanced engine without coupling Civil to a vendor API.

Candidates to prototype:
- MFEM as a strong C++ finite-element library candidate;
- deal.II as a mature alternative for advanced FEM and hp methods;
- MOOSE as an advanced multiphysics/solid-mechanics framework and QA architecture reference;
- PETSc/hypre for scalable linear/nonlinear solver infrastructure;
- SLEPc for eigenvalue problems;
- Gmsh or other meshing tools only after mesh semantics and license review.

Work:
- freeze a versioned engine-neutral model/results contract;
- define engine capability discovery and unsupported-feature rejection;
- create a small, matched benchmark suite that both current Civil and candidate engines can run;
- compare element formulations, physical assumptions, result locations and post-processing semantics;
- compare accuracy, robustness, runtime, memory, parallel support, integration cost, maintainability and local/offline operation;
- audit licenses of the library and all transitive dependencies;
- build a local prototype and preserve the existing TypeScript engine as a reference/baseline;
- create engine adapter, worker/process boundary, cancellation, logs and provenance;
- implement cross-engine regression tests.

Exit gate:
- written technology decision record with evidence and trade-offs;
- no external SaaS dependency;
- contract tests pass;
- candidate engine results are comparable for explicitly matched cases;
- unsupported semantic differences are reported rather than silently normalized;
- license and distribution review is complete.

No candidate (including MFEM) is preselected as the final universal engine before this gate.

### Stage 4 — 3D continuum and higher-order elements

**Objective:** expand from qualified 2D cases to carefully bounded 3D solid analysis.

Candidate sequence:
1. TET4 and its limitations;
2. TET10;
3. HEX8 with full and appropriate reduced/selective integration variants;
4. HEX20 and higher-order formulations;
5. axisymmetric elements;
6. mesh distortion and geometry representation;
7. 3D stress recovery and visualization.

Work:
- derive and review element theory;
- verify Jacobians, quadrature and DOF maps;
- test rigid-body modes, patch/MMS and analytical cases;
- examine volumetric/shear locking and hourglass modes;
- test distorted and irregular meshes;
- validate mesh generation and boundary mapping;
- compare selected cases with analytical references and independent FEA software.

Exit gate:
- each element family has its own verification report;
- no generic "3D supported" claim until representative 3D physics, mesh and solver cases pass;
- result recovery and tensor conventions are documented.

### Stage 5 — Structural elements, modal and stability analysis

**Objective:** cover major structural-engineering university problem families.

Work:
- beam elements (Euler–Bernoulli and Timoshenko where applicable);
- plate and shell elements with documented kinematics and locking controls;
- consistent/lumped mass matrices;
- modal/eigenvalue analysis with residual and mode-correlation checks;
- linear buckling and its assumptions;
- nonlinear stability only after geometric nonlinearity is verified;
- harmonic and transient dynamics with time-step/frequency convergence.

Exit gate:
- analytical modal and structural benchmarks pass;
- eigenpair residuals, mode shapes and normalization are checked;
- buckling assumptions and imperfections are disclosed;
- dynamic solution/time-step verification is documented.

### Stage 6 — Nonlinear material and geometric mechanics

**Objective:** implement nonlinear equilibrium and constitutive state management.

Work:
- small-strain plasticity (e.g. von Mises) with return mapping and consistent tangent;
- finite-strain kinematics only after a separate theoretical design;
- hyperelasticity and selected anisotropic models;
- geometric nonlinearity and load stepping;
- Newton, line search and robust convergence control;
- path-dependent state variables and restart;
- creep/viscoplasticity/damage only with model-specific tests.

Exit gate:
- constitutive integration and tangent tests pass;
- patch and benchmark cases pass;
- load-step and tolerance sensitivity are assessed;
- energy and equilibrium behavior are documented;
- comparison with independent references is available.

### Stage 7 — Contact, fracture and advanced multiphysics

**Objective:** add advanced capabilities only after nonlinear foundation is stable.

Candidate work:
- frictionless and frictional contact;
- penalty, augmented-Lagrangian and mortar methods as justified;
- cohesive zone and fracture mechanics;
- J-integral and stress-intensity-factor evaluation;
- XFEM only with dedicated formulation and verification;
- thermal stress and other coupled physics with conservative interface contracts.

Exit gate:
- each method has theory, convergence, robustness and independent benchmark evidence;
- contact constraints, penetration, complementarity and energy are checked;
- singularity-aware QoIs and fracture assumptions are documented.

### Stage 8 — Professional qualification and release operations

**Objective:** turn qualified engineering capabilities into a maintainable product.

Work:
- complete Civil Verification, Benchmark and Validation suites;
- capability qualification records and intended-use matrix;
- technical theory manuals and user manuals;
- automated report generation and reproducibility manifests;
- regression and long-running performance suites;
- dependency/license inventory and software bill of materials;
- release qualification checklist and issue/anomaly process;
- selected experimental validation campaigns;
- independent technical review where feasible.

Exit gate:
- release notes enumerate qualified and experimental capabilities separately;
- reproducibility package exists for each release benchmark;
- unresolved anomalies and limitations are published;
- no blanket parity or certification claims are made.

## 4. First benchmark portfolio

Build a controlled portfolio with analytical, manufactured, published and independent-code cases. Candidate problem families (not a claim that all are already complete):

### 2D linear elasticity
- constant-strain and patch tests;
- axial bar/cantilever and affine displacement fields;
- Cook membrane;
- Kirsch circular-hole stress concentration;
- Inglis elliptical-hole stress concentration;
- Lamé thick cylinder;
- L-shaped re-entrant corner (singular QoI handling);
- material-interface and mixed-boundary cases;
- distorted element and mesh quality studies.

### 3D and structural mechanics
- 3D patch/affine tests;
- 3D cantilever and elasticity solutions;
- tetrahedral/hexahedral convergence;
- beam bending and shear tests;
- plate/shell bending and membrane tests;
- modal cantilever/beam/plate cases;
- Euler buckling and selected plate buckling cases.

### Nonlinear and advanced mechanics
- one-element constitutive tests;
- plastic bar and benchmark coupon;
- large-displacement cantilever;
- contact patch and Hertz-type contact;
- frictional sliding;
- fracture benchmark with a defined QoI.

For each case, define geometry, material, boundary conditions, mesh, reference, QoI, sampling convention, tolerance and limitations before execution. Do not copy restricted benchmark data or manuals without permission.

## 5. Engine and library decision criteria

Evaluate candidates using the same representative models and report:
- mathematical formulation coverage;
- supported element families and integration schemes;
- solver backends and matrix-class compatibility;
- adaptive mesh and nonconforming constraint support;
- nonlinear material/contact/dynamics capabilities;
- accuracy against analytical and independent references;
- runtime and peak memory;
- parallel/GPU capabilities and actual reproducible benchmark evidence;
- integration and maintenance cost;
- local/offline execution;
- version stability and community/support;
- license compatibility, attribution and redistribution obligations.

Potential roles:
- MFEM/deal.II: finite-element discretization libraries to prototype;
- MOOSE: multiphysics framework and QA architecture reference;
- PETSc/hypre: linear/nonlinear algebra and scalable preconditioning;
- SLEPc: eigenvalue problems;
- SuiteSparse: sparse ordering/factorization components;
- Gmsh: mesh generation, subject to license and integration review.

A library's advertised feature list is not proof that Civil's chosen formulation, adapter or use case is correct.

## 6. Product experience and reports

The user-facing workflow should be:
1. define/import model and units;
2. validate geometry, materials, loads and constraints;
3. choose Auto, Assisted or Expert mode;
4. inspect the selected physical formulation, element and solver;
5. solve with progress, cancellation and diagnostics;
6. review numerical and solution-quality checks;
7. refine/re-solve if justified;
8. inspect contours, paths, histories and tables;
9. export engineering report, verification evidence and reproducibility package.

Every automatic decision must be reviewable. The report must state the engine, version, element formulation, solver, tolerances, result recovery convention and warnings.

## 7. Near-term execution backlog (ordered)

The next implementation work should follow this order:
1. **Done 2026-12-02:** audit and reconcile current main-branch status against these requirements and existing roadmap; see [Civil capability audit](civil-capability-audit-2026-12-02.md).
2. **Done 2026-12-02:** create the initial requirements-to-tests traceability matrix for current CST/Q4 and adjacent infrastructure; see [Requirements-to-test traceability](civil-requirements-test-traceability.md). The matrix records partial coverage and gaps; it is not a qualification claim.
3. **Done 2026-12-02:** create the capability qualification register with exact status, intended-use boundaries, evidence and promotion gates; see [Capability qualification register](civil-capability-qualification-register.md).
4. **Done 2026-12-02:** consolidate current benchmark definitions, workflow runs and retained artifacts into [the Civil benchmark and evidence index](civil-benchmark-evidence-index.md). The index records evidence scope and retention caveats; it is not a qualification certificate.
5. **Done for the 2026-12-02 baseline:** verify ordinary CI and selected production workflow execution evidence. Latest code CI [46827565447](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46827565447) completed all dependency-install, TypeScript, unit/integration and production-build steps successfully; selected Q4/Q8 evidence workflows also completed successfully. Documentation-only commits do not trigger CI.
6. **Done 2026-12-02:** audit the actual solver manager and correct the documented matrix-class/capacity boundaries; see [solver-manager matrix-class audit](solver-manager-matrix-class-audit-2026-12-02.md). The audit identifies matrix-aware compatibility as the next engineering design task; it does not claim the gap is implemented.
7. **Done for the documented Q4 scope — Rust/WASM second-engine and TypeScript↔Rust differential gate:** the isolated Q4 prototype passed P0–P5 feasibility/verification and the matched contract-v1 differential study. Rust run [47353146979](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146979) on commit `dd6fc1a060202f9dd6c5fc0c6c07287125928eb2` passed native tests, WASM release, Node Worker and real Chromium/Firefox/WebKit Worker comparisons. Seven matched single-/multi-element cases covered nodal, edge, body and combined loads, distorted geometry and a mesh-aligned two-material interface; the maximum normalized difference was 0.0145519 of the predeclared tolerance. Larger same-model comparisons at 8×8/16×16/24×24 compared 2,553/10,089/22,617 quantities with maximum normalized differences 0.0027285/0.0039790/0.0110845. Plane-stress MMS pointwise error agreement and plane-strain B-bar convergence-order comparison remain distinct because the latter formulation differs from TypeScript standard Q4. See [Stage H evidence](civil-benchmark-evidence-index.md) and [Rust/WASM register](rust-wasm-remediation-and-qualification-register-fa.md). Rust remains experimental and outside the production Solver Registry. A matched one-element Civil Q4/CalculiX CPS4 patch is now complete in run [47520476118](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118): 72 scalar comparisons passed with maximum normalized difference 0.30 of tolerance and relative force-balance error 1.75e-14. Multi-element CalculiX parity, actual Vercel deployment confirmation and broader production qualification remain open; the separate IC6 S4 reconstruction is not counted as matched parity. Abaqus/ANSYS comparison remains scheduled after all verification stages.
**Separate ordering backend (not the Rust engine):** SuiteSparse AMD 3.3.4 is implemented as an optional C/Emscripten WASM module with an asynchronous Worker path, real Chromium smoke page and Q4 benchmark harness. The first runner exposed an upstream no-BLAS CMake issue caused by an unset `BLA_VENDOR`; `build.sh` now supplies `Generic` as metadata only while BLAS remains disabled. Five primary full executions, [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955), [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825), [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606), [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389) and [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), passed native/WASM smoke, Node Q4 integration and real Chromium Worker; the fourth and fifth passed 10 files/56 tests including malformed Worker-request checks. Three additional documentation-triggered full reruns [46939895075](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075), [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221) also passed. Across all eight Q4 samples AMD was slower than RCM in six and faster in two, but had more fill in every run. The graph-only timing advantage was not repeatable. Keep AMD optional/experimental and do not change the default ordering. This is separate from Rust qualification; larger/irregular meshes, Worker-inclusive timing, memory, production CSP/non-root base path and broader repeatability remain open.

8. **Done 2026-12-05 — IC6 exploratory reference study:** the provisional shell reconstruction was completed with independent CalculiX 2.21 S4 analysis on four mesh levels, actual DAT integration/section-point stress extraction, force-balance checks and retained CI artifacts. The finest recovered nodal Syy(D) was −53.4215 MPa (0.416% from the vendor-reported −53.2 MPa); the last two mesh levels differed by 0.0061 MPa, but the sequence was non-monotonic, so no GCI or monotone-convergence claim is made. The study is recorded in [the IC6 discrepancy and evidence report](nafems-p07-ic6-q4-q8-discrepancy.md) and [the benchmark evidence index](civil-benchmark-evidence-index.md). This is an external CalculiX comparison study, **not a native Civil S4 capability and not qualification of original NAFEMS P07 IC6**. Original-model qualification is deferred, not a blocker for the current Civil queue: if the original FEBSTA/NAFEMS model or matched Abaqus/ANSYS results become available, reopen the comparison, verify geometry/coordinates/local axes/loads/constraints/QoI, and update the evidence. Until then retain the explicit exploratory/unqualified boundary.
9. **Done 2026-12-05 — Stage E analytical benchmark gate:** Kirsch, Inglis, Lamé, cantilever, Cook membrane and L-shaped-domain benchmark tests passed in CI [47516812750](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812750) on commit `9d49cf7e83751e2f58e8c2e80b78bb0c72ed6d82`; the paired Q4 locking evidence workflow [47516812709](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812709) also passed. Lamé was strengthened to compare radial and hoop stresses at three fixed physical radii against the analytical plane-strain field, retaining Gauss-point sampling offsets and exact inner/outer radial-stress boundary checks. The group is closed only for the documented cases and assumptions; it is not experimental validation, general Q4 qualification or broad Abaqus/ANSYS parity. See [post-IC6 verification roadmap](post-ic6-verification-roadmap-fa.md) and [benchmark evidence index](civil-benchmark-evidence-index.md).
10. **Done 2026-12-05 — Stage F mesh and solution verification:** commit `79a74aec81660786b4c6173eb65d1094629ffd0f` passed CI [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240) (104 test files, 756 tests passed, 7 skipped, TypeScript and production bundle) and the paired Q4 locking workflow [47518050264](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050264), with artifact [15931797158](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050264/artifacts/15931797158). Kirsch now uses measured first-annular-layer h for its descriptive observed-order fit; Lamé has four measured mesh levels and radial/hoop stress comparisons; cantilever has three measured mesh levels and successive tip-deflection changes; PCG tolerance sensitivity is recorded against sparse-direct on a fixed Q4 model. Existing MMS, Inglis, Cook, L-shape and adaptive/uniform studies remain in scope. No GCI or Richardson claim is made where asymptotic and monotonicity assumptions are not established. See [post-IC6 verification roadmap](post-ic6-verification-roadmap-fa.md) and [benchmark evidence index](civil-benchmark-evidence-index.md).
11. **Done 2026-12-05 — Stage G Q4 estimator-effectivity audit:** the existing Q4 ZZ/SPR + residual estimator was evaluated against exact Q4 MMS stress errors and same-family fine-reference Kirsch fields in CI [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240). Combined-estimator effectivity was approximately 4.57–5.69 across the documented MMS families; Kirsch element-ranking Spearman correlation was 0.402–0.756, and near-hole reference-error capture was imperfect. Budget-matched critical-zone refinement was not uniformly superior. The estimator remains explicitly heuristic and Q4-only; no guaranteed upper bound, general reliability or CST/Q8 transfer is claimed. See [post-IC6 verification roadmap](post-ic6-verification-roadmap-fa.md) and [benchmark evidence index](civil-benchmark-evidence-index.md).
12. **Done for the documented scope 2026-12-05 — Stage H TypeScript↔Rust and matched CalculiX patch:** seven contract-v1 cases and three larger matched meshes passed real Worker differential checks in Chromium, Firefox and WebKit; a one-element Civil Q4/CalculiX CPS4 plane-stress patch passed 72 scalar comparisons in [run 47520476118](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118). Multi-element CalculiX and commercial Abaqus/ANSYS comparisons remain open; broad commercial comparison follows completion of all verification stages.
13. **In progress — Stage I experimental dataset screening:** the leading full-field candidate is the CLOVER PMMA four-hole tensile experiment (Zenodo DOI 10.5281/zenodo.7564984), which provides raw load/displacement, FE-DIC data and VTK output; the related 2026 paper gives ROI/material/loading details and a DIC/load-cell uncertainty model. The minimal initial files are RAW_DATA.zip (149.1 kB), DIC_DATA.zip (7.3 MB), VTK.zip (45.4 MB), and two PDFs; the 1.2 GB images archive is not required initially. File-level audit and the dataset reuse license remain pending. Mendeley Data V1 is a secondary pointwise-strain candidate (24 rosettes with `LE_0`, `LE_45`, `LE_90`, CC BY 4.0); V2 does not explicitly list those raw channels. ETH Zürich and the Liverpool thesis remain supporting alternatives with synchronization/metadata or raw-data limitations. No experimental Validation has been claimed. See [dataset screening report](experimental-validation-dataset-screening-fa.md).
14. extend 2D qualification before expanding to 3D or nonlinear work;
15. continue Q8/Q9 qualification after the matched tangential MMS comparison and completed Q9 3×3/5×5 stiffness-quadrature sensitivity; complete the general Q9 solver contract only after dedicated element, assembly, boundary-load, mesh-quality, postprocessing and serialization qualification;
16. extend controlled-random Q8 mesh evidence to multiple seeds and amplitude levels; add a separate curved/wavy external-boundary family and continue nodal-interpolant versus Galerkin diagnostics without treating the interpolant as a best-approximation or Céa bound.
17. **Done 2026-12-07 — Stage 0 document synchronization:** refreshed the capability matrix, requirements-to-test traceability, capability qualification register and benchmark evidence index against the 2026-12-07 `main` snapshot. Added explicit traceability gaps for natural-language input, sketch-to-model review and the guided eight-step FEM workflow; recorded CI #2302 and S235 #48 without promoting physical validation or intended-use qualification. See the [master status register](civil-master-status-and-execution-register-fa.md).
18. **Done 2026-12-07 — Stage 0 UI/Registry capability gate:** Truss, CST, Q4 and Q8 workspaces now use the common versioned Solver Contract, Worker and Registry route. The UI shows model-scope maturity separately from engine maturity; experimental engines and model formulations require explicit acknowledgement, and the Registry independently blocks dispatch without opt-in. Unsupported/invalid scope returns a structured pre-solve failure. Rust Q4 is registered at lower priority as experimental/opt-in, not production-qualified. CI [run #2319](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47889352446) on code commit `a454eabc0a44030ef988a3dd3629cc12a3e86522` passed TypeScript validation, 770 tests (9 intentional skips) and production bundle. Browser E2E on the deployed version, full load/support/mesh capability classification and Vercel deployment confirmation remain open.

Do not skip directly to a new engine integration while current baseline evidence and CI reproducibility remain unclear.

## 8. Governance and change control

Any change to this roadmap must record:
- the engineering reason;
- evidence or research supporting it;
- affected requirements and qualification records;
- implementation and test impact;
- risks and unresolved questions;
- whether the change alters a qualified capability.

A roadmap item is complete only when code, tests, execution evidence, documentation and limitations are all updated. Source implementation alone is not completion.

## 9. Primary research and standards register

Maintain and periodically re-check these sources:
- ASME V&V 10 and relevant ASME VVUQ standards for computational solid mechanics;
- NASA-STD-7009B and NASA-HDBK-7009B for model/simulation credibility processes;
- NAFEMS guidance and benchmarks for FEA management, verification and validation;
- Sandia National Laboratories V&V/UQ publications, including MMS and code verification;
- MOOSE Software Quality Assurance and solid mechanics documentation;
- Abaqus Verification, Benchmarks and Example Problems guides;
- ANSYS Verification Manual and published benchmark examples;
- Zienkiewicz, Taylor & Zhu, *The Finite Element Method: Its Basis and Fundamentals*;
- Bathe, *Finite Element Procedures*;
- Belytschko, Liu, Moran & Elkhodary, *Nonlinear Finite Elements for Continua and Structures*;
- Wriggers, *Computational Contact Mechanics*;
- Brenner & Scott, *The Mathematical Theory of Finite Element Methods*;
- peer-reviewed and official documentation for MFEM, deal.II, PETSc, SLEPc, hypre, SuiteSparse and Gmsh.

Check current editions, source provenance and licenses before incorporating any standard, paper, benchmark or proprietary example into the repository or product.

## 10. Definition of done

A roadmap task is done only when:
- the implementation exists;
- relevant automated tests exist and execute;
- independent benchmark evidence is retained where required;
- acceptance criteria are met;
- documentation and capability status are updated;
- limitations and failure modes are explicit;
- the change is committed to `main`;
- CI/workflow status is reported accurately.

A queued workflow, a runner allocation failure or a skipped opt-in benchmark is not evidence that the underlying numerical task passed.
