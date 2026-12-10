# Civil Project State

> **Single source of truth for cross-session continuity.**
> This file governs task selection and handoff across ChatGPT conversations. Conversation summaries are not authoritative when they conflict with the repository or this file.

## 1. Repository identity and operating rules

- Repository: `kalaghkocholo/-Civil-Engineering-Solver`
- Working branch: `main` only.
- Do not create additional branches.
- Do not re-open completed work or repeat fixes unless new evidence demonstrates a regression.
- Do not change production solver defaults or promote experimental engines without explicit qualification evidence.
- Keep changes narrow and justified. Do not modify solver code when the task is project-state administration.
- Before any work: read this file from the current `main`, verify the live `main` head, and inspect relevant CI/deployment evidence.
- If repository state and this file disagree, pause task execution, reconcile the discrepancy from GitHub evidence, and update this file before proceeding.
- Only one workstream may be marked **ACTIVE**. Other workstreams must be **QUEUED**, **BLOCKED**, or **DONE**.
- A task is not complete because it was attempted. Completion requires recorded evidence (commit, workflow run, deployment URL/status, or benchmark artifact as applicable).

## 2. Verified code baseline (before adding this register)

Snapshot checked: 2026-12-09 (UTC). This is the application/code baseline used to initialize the register, not necessarily the live branch HEAD after this file is committed. Always fetch the live `main` HEAD at session start.

- Code baseline commit: [`8520ac8069dde0b024bb4351029934c65bdfa8ed`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/8520ac8069dde0b024bb4351029934c65bdfa8ed)
- Commit message: `Assert background-adjusted L-shape stress fit`.
- The commit updates the L-shape production evidence test to schema version 3 and asserts the background-adjusted power-law fit fields (order, positive amplitude, finite background, R², and RMSE).
- CI on this commit: **SUCCESS**, run [48323607860](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48323607860).
- L-shape formulation evidence workflow on this commit: **SUCCESS**, run [48323607720](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48323607720).
- The previously observed Browser UI E2E run [48305077281](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48305077281) failed while retrieving GitHub artifact/log data with `BlobNotFound` (HTTP 404). That failure was infrastructure/artifact retrieval evidence, not a demonstrated test assertion failure. It still needs a fresh run against the current `main`.
- No Browser UI E2E run was present in the push-triggered workflow runs returned for the current head commit.
- Actual Vercel Production deployment for the current head has **NOT BEEN VERIFIED**. A preview or local browser smoke test is not a substitute.
- Rust/WASM remains experimental and isolated; TypeScript remains the production reference solver. Do not promote Rust/WASM or change the default Q4 formulation as part of this workstream.

Repository references:
- [README](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/blob/main/README.md)
- [Code baseline commit](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/8520ac8069dde0b024bb4351029934c65bdfa8ed)

## 3. Active workstream — External CalculiX cross-check (RUST-EXT-04)

**Status: ACTIVE as the next verification step after RUST-QOI-03 closed on 2026-12-09.**

TypeScript remains the production/reference solver. Rust/WASM remains experimental and opt-in; no production default, solver selection policy or qualification claim is changed by the completed differential tests.

### Completed Rust/WASM gates

#### RUST-E2E-01 — Browser UI E2E
- Status: **DONE**.
- Browser E2E run [48344682011](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48344682011), job `148448382251`, succeeded on code SHA `f3c094a4f0f10f795b5b775468fd8aafb3fb9ae4`.
- Tested 1-element, 2-element-wide and 4-element-square Q4 cases. WASM loaded and the displayed maximum displacement and Gauss-point von Mises values matched TypeScript. This was limited browser parity evidence.

#### RUST-VERCEL-02 — Actual Vercel Production browser acceptance
- Status: **PASSED**.
- Deployment `dpl_7prnydLioepsiT2vUeTG2eJdxTL8`, URL `https://civil-nl603dme1-kalaghkochak-9847.vercel.app`, source commit `1cd1b6e468947415076eddf0ab83504e5bbc461a`, was tested through an authenticated interactive Chromium/Playwright session.
- Verified UI rendering, explicit experimental-engine opt-in, Rust Q4 Worker and WASM loading, and a successful 32-element Q4 solve. No browser console errors, failed network requests or mesh-quality warnings. Relative free-DOF residual `1.14e-15`, relative force imbalance `6.04e-16`, relative moment imbalance `1.92e-16`.
- This closes the deployment/browser gate only; it does not establish broad numerical equivalence or production readiness.

#### RUST-QOI-03 — Full-field TypeScript↔Rust/WASM differential

- Status: **PASSED / Verified for the seven stated cases**.
- Harness: `scripts/benchmarks/rust-q4-qoi.integration.test.ts`; identical Solver Contract v1 inputs are sent to `TypeScriptContinuumSolverAdapter` and the real browser-target WASM `solve_q4_contract` export.
- Cases: regular 1×1, 2×1, 4×4, 8×8 and 16×16; distorted 8×8; and 4×4 with edge traction plus body force. Largest case: 256 elements, 289 nodes, 578 DOFs.
- Compared full nodal displacement and reaction fields; Gauss-point stress (`sigma_x`, `sigma_y`, `tau_xy`) and strain; von Mises; element area and Gauss geometry; independently integrated strain energy; solver residuals; force and moment balance.
- Predeclared tolerances: displacement L∞/L2 and other field L∞ `5e-8`; geometry/area `1e-11`; force/moment balance `1e-8`; solver relative residual `1e-8`.
- Observed maximum relative errors: displacement `3.062e-13`; reactions `3.486e-13`; stress `3.526e-13`; strain `3.524e-13`; von Mises `3.556e-13`; strain energy `6.126e-13`; Gauss geometry `3.419e-16`; element area `1.777e-15`; Rust force balance `7.923e-13`; Rust moment balance `5.289e-13`; Rust solver residual `1.019e-12`.
- Workflow [48381400514](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400514), run 62, on code SHA `64d592345814f69ccc7deedee7302f389f056f9c`: **SUCCESS**. The QOI test, application production build and browser E2E in that workflow all passed.
- Artifact `rust-q4-browser-e2e-and-qoi`, ID `16324605810`, contains complete `results.json`, `summary.csv`, Persian report and browser screenshot. Durable repository reports: `docs/rust-q4-qoi-comparison-fa.md` and `docs/rust-q4-qoi-comparison-summary.csv`.
- Scope boundary: standard Q4, linear-static 2D plane stress, SI units and the seven listed cases. This is TypeScript↔Rust differential verification, not external-code comparison, experimental Validation, B-bar qualification, plane strain, nonlinear, dynamic, 3D or general Production qualification.

### General CI status — separate paused-Sketch failure

- General CI run [48381400513](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400513) on the earlier code SHA had successful TypeScript validation, but the Vitest suite ended with 112 test files passed, 1 failed and 11 skipped. A fresh general CI run [48383902700](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902700) is testing the CalculiX changes; TypeScript validation has passed and the test stage is still in progress at last check.
- The only failure was `src/sketch/schema.test.ts`, test `requires explicit review even when recognition confidence is high`: expected `ENTITY_REVIEW_REQUIRED`, but the validator returned an empty issue list. This is in the paused Sketch workstream, not Rust/Q4. Do not silently change Sketch while it is paused; record this as an independent repository CI issue.

### RUST-EXT-04B — Cantilever bending with nonuniform stress (IN PROGRESS)

- Added `src/fem/benchmarks/calculix-q4-cantilever-bending.test.ts` with an independent 4×2 Q4 cantilever fixture: 15 nodes, 8 elements, E=210 GPa, nu=0.3, a 2.0 m × 0.5 m domain, left-edge clamping and a 1,000 N downward nodal load distributed over the right edge. The test verifies a nonuniform signed sigma_x field, equilibrium and emits the same TypeScript reference payload as the affine patch.
- Updated `.github/workflows/calculix-q4-cross-engine.yml` to run the affine patch and cantilever cases separately and preserve distinct CalculiX input/output/reference/summary files. The Python runner accepts a validated job name and stores per-case evidence without overwriting the affine case.
- First execution, workflow [48385881948](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48385881948), failed in the new test because its Math.min/Math.max assertions passed the array without spread. The assertion was corrected; this was a test-code defect, not solver evidence.
- Second execution, workflow [48386105460](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48386105460), passed both TypeScript reference-generation tests and ran CalculiX. The external comparison failed at node n2 displacement: CalculiX ux=-3.448950e-6 m versus TypeScript ux=-3.470253364e-6 m at thickness 0.02 m (about 0.61% relative difference). Do not loosen the predeclared 1e-6 relative tolerance.
- CalculiX documentation describes CPS4 as expanded to C3D8 volume elements. To test whether the 3D expansion's finite-thickness behavior explains the discrepancy, the fixture thickness was reduced from 0.02 m to 0.002 m while keeping the same thickness in both models. This is a diagnostic model change, not a production solver change.
- Third execution, workflow [48386750814](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48386750814), again passed TypeScript reference generation but failed the same displacement comparison: CalculiX ux=-3.449158e-5 m versus TypeScript ux=-3.470253364e-5 m, still about 0.61% relative difference. Reducing thickness by 10× scaled displacement by 10× but did not reduce the relative discrepancy. Artifact 16325418891 was uploaded and inspected.
- Diagnostic artifact from workflow [48390537226](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48390537226), artifact ID `16327431800`, was downloaded and inspected. It confirms CPS4's eight C3D8 integration records per element and nonzero through-thickness stress. CalculiX documentation and technical discussion confirm the CPS4→C3D8 expansion and warn that the expanded plane-stress representation can show nonzero Szz; see CalculiX manual section on expansion and discussion threads linked from the report. Raw point-by-point comparison of both thickness layers against a 2D Q4 point is therefore not a valid equivalence test.
- The runner was changed to average the two thickness records for in-plane SXX/SYY/SXY, von Mises and E11/E22/E12, while retaining raw layer results and SZZ in the summary. It now collects all field differences before failing. On the first averaged-field run [48391101997](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48391101997), TypeScript reference generation passed, but the isotropic CPS4 bending comparison still failed: 248/264 comparisons exceeded the very strict differential tolerance; worst normalized difference was 288,898 (element 7, in-plane IP 4, SYY). Thus thickness averaging removes invalid pairwise comparisons but does not close the discrepancy.
- Added a diagnostic-only orthotropic engineering-constants material mode based on the CalculiX community's plane-stress-compliant workaround (E1=E2=E3=E, nu12=nu, nu13=nu23=1e-6, G12=E/[2(1+nu)], G13=G23=1e-4). This is not a production material model and must not be used to claim general CalculiX equivalence. Workflow now executes the affine baseline, isotropic bending, and orthotropic-compliant bending independently even if one comparison fails.
- Latest workflow [48391281903](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48391281903) on commit `f9b694c975391b101543e583e7bd85aff5e862fa` is currently in progress at CalculiX installation. TypeScript reference generation has passed. Its final evidence is still pending.
- Workflow [48391281903](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48391281903), source commit `f9b694c975391b101543e583e7bd85aff5e862fa`, completed with overall **FAIL** because the standard isotropic CPS4 cantilever comparison failed; the affine 2×2 patch passed and the orthotropic plane-stress-compliant diagnostic passed. Artifact `16329001697` was downloaded and inspected.
- Isotropic CPS4 cantilever after thickness averaging: 248/264 comparisons exceeded tolerance; worst normalized difference 288,898 at element 7, in-plane IP 4, SYY; raw max |SZZ| about 987,626 Pa.
- Orthotropic plane-stress-compliant diagnostic mode: all 264/264 comparisons passed; maximum normalized difference 0.398933. Max absolute displacement difference 4.3692e-11 m; reaction difference 4.0724e-4 N; in-plane stress difference about 2.53 Pa; von Mises difference about 2.58 Pa; strain difference 4.5651e-12; strain-energy difference 1.2580e-8 J; max raw |SZZ| about 2.58 Pa.
- The diagnostic material uses E1=E2=E3=E, nu12=0.3, nu13=nu23=1e-6, G12=E/[2(1+nu)], G13=G23=1e-4 Pa. It is an orthotropic numerical workaround, not the original isotropic material; it must not be used to claim standard isotropic CPS4 equivalence or production qualification. Report: `docs/calculix-q4-cantilever-bending-fa.md`.
- General CI run [48391281893](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48391281893) on code commit `f9b694c975391b101543e583e7bd85aff5e862fa` completed **FAIL**: TypeScript validation passed; Vitest reported 113 test files passed, 1 failed, 11 skipped; 798 tests passed, 1 failed, 11 skipped. The sole failure is the paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (`expected [] to include 'ENTITY_REVIEW_REQUIRED'`). Production bundle was skipped because tests failed. Do not modify the paused Sketch path without explicit reactivation.
- Next active action: sensitivity study of nu13/nu23 and G13/G23, then thickness/mesh sensitivity. Keep the standard isotropic CPS4 mismatch open, preserve all tolerances, and do not modify the Civil production solver.
- Current conclusion: the simple finite-thickness hypothesis is insufficient. The nonuniform-stress case remains OPEN / NOT PASSED. Next isolate the discrepancy by checking CalculiX CPS4 expansion/constraint behavior and the Civil Q4 element stiffness against an independently assembled single-element or patch-level stiffness matrix. Inspect the complete displacement, reaction, stress and strain fields after the comparison harness is made diagnostic (collect all differences rather than stopping at the first mismatch). Do not modify production solver behavior or relax tolerances to force a pass.

### RUST-EXT-04C — Orthotropic diagnostic material sensitivity (ACTIVE / RUNNING)

- Added `scripts/benchmarks/calculix-cps4-orthotropic-sensitivity.py` on main. It reuses the existing matched CalculiX runner and TypeScript 4×2 cantilever reference; it does not change Civil production code or the existing comparison tolerances.
- The 10-case matrix includes the baseline, one-factor changes to `nu13/nu23` (1e-4, 1e-2, 1e-1), one-factor changes to `G13/G23` (1, 1e4, 1e8 Pa), one coupled case, and two asymmetric cases. In-plane `E1/E2/E3`, `nu12`, and `G12` remain fixed to the TypeScript reference material.
- Each case writes its own CalculiX deck, log, FRD/DAT/STA outputs and comparison JSON; the study also writes a JSON/CSV matrix with PASS/FAIL, max normalized difference, displacement/reaction/stress differences, max |Szz|, and force balance. Comparison mismatches are retained as results; execution failures remain fatal. No tolerance is loosened.
- First sensitivity execution: workflow [48428038032](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48428038032), artifact `16344862278`. It generated the symmetric cases but the two asymmetric cases stopped at the postprocessing force-balance guard before summaries were written. This exposed a diagnostic-reporting gap, not a CalculiX solver crash: both CalculiX jobs reached “Job finished”.
- Fixed the runner in commit `997ffcc91019a80aa1d8a00f621ab38753a34083`: it now writes the full comparison summary, including an explicit `forceBalanceCriterionPassed`, before raising for relative force imbalance >1e-8. The failure criterion itself is unchanged.
- Second sensitivity execution: workflow [48428376715](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48428376715), artifact `16345469594`, completed with expected overall **FAIL** because the standard isotropic CPS4 bending branch remains failing. All 10 diagnostic sensitivity cases now have summaries:
  - Baseline `nu13=nu23=1e-6`, `G13=G23=1e-4 Pa`: PASS, max normalized difference 0.398933, max |Szz| 2.575 Pa.
  - `nu13=nu23=1e-4` with G unchanged: PASS; in-plane displacement/reaction/stress differences unchanged from baseline, while max |Szz| increases to 257.53 Pa.
  - `nu13=nu23=1e-2`: FAIL, 240/264 comparisons; max normalized difference 291.32; max displacement difference 1.6066e-9 m; max in-plane stress difference 337.65 Pa; max |Szz| 25,759.55 Pa.
  - `nu13=nu23=1e-1`: FAIL, 248/264; max normalized difference 29,902.52; max displacement difference 1.6321e-7 m; max in-plane stress difference 34,615.65 Pa; max |Szz| 263,913.8 Pa.
  - Symmetric G sweep `G13=G23=1, 1e4, 1e8 Pa`, with nu=1e-6: all PASS and the in-plane comparison metrics remain identical to baseline. This shows no observed sensitivity to this shear-modulus range for this fixture only.
  - Coupled `nu13=nu23=1e-2`, `G13=G23=1e4 Pa`: FAIL, 240/264; same max normalized difference 291.32. The result tracks the Poisson coupling, not the shear-modulus change.
  - Asymmetric X/Y cases: both FAIL; relative force-balance residual 1e-6, exceeding the unchanged 1e-8 criterion. The retained summaries show max normalized differences about 100 and 215/194 failed scalar comparisons, respectively. They are numerical diagnostic failures, not missing artifacts.
- General CI run [48428038127](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48428038127) was cancelled by the subsequent main push while its unit/integration stage was still running. A fresh general CI run [48428376347](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48428376347) on commit `997ffcc91019a80aa1d8a00f621ab38753a34083` has passed TypeScript validation; unit/integration tests are still running and production bundle has not yet been reached.
- Interpretation: this workaround is strongly sensitive to `nu13/nu23` once they reach 1e-2, while symmetric `G13/G23` changes across 12 orders of magnitude did not change the in-plane result. This is diagnostic evidence only; it does not validate the orthotropic material as physical steel or qualify standard isotropic CPS4.
- Next: finish and inspect general CI; add a Persian sensitivity report with artifact/run references; then decide whether the asymmetry failures warrant a dedicated postprocessing/constraint investigation before any thickness/mesh sensitivity. Keep standard isotropic CPS4 failure open and do not change production solver defaults.

### RUST-EXT-04 — Expand the existing CalculiX external check to multi-element Q4

- Existing baseline: CalculiX 2.21 CPS4 reference, files `src/fem/benchmarks/calculix-q4-patch.test.ts`, `verification/calculix/q4-cross-engine/run_calculix_q4_patch.py`, workflow `.github/workflows/calculix-q4-cross-engine.yml`.
- **RUST-EXT-04A — 2×2 affine multi-element patch: PASSED.** Workflow [48383902714](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902714), run 9, commit `aca74cf4357063a3b6512481b54f9f90dd8958a1`, CalculiX 2.21. Model: 4 elements, 9 nodes, 18 DOFs; 32 CPS4 integration-point records were mapped by physical COORD to the 16 in-plane Civil Q4 Gauss points. All 284 scalar comparisons passed; maximum normalized difference was 0.30 of the allowed tolerance. Maximum displacement difference `4.286e-13 m`, reaction difference `5.672e-10 N`, and energy difference `1.190e-9 J`. Full report: `docs/calculix-q4-multielement-patch-fa.md`; artifact ID `16326630142`.
- Limitation: this is a uniform affine stress patch. It verifies multi-element assembly, support reactions, energy/equilibrium and physical-coordinate mapping, but it does not yet challenge point matching with a spatially varying stress field.
- **Next:** create a cantilever-bending fixture with non-uniform stress and compare every Gauss point using the established COORD mapping. Then increase to 4×4/8×8 and add a valid distorted mesh. Only after that, add separate traction/body-force fixtures. Keep geometry, material, thickness, units, supports and loads exactly matched.
- Preserve `.inp`, `.dat`, `.frd`, TypeScript reference JSON, comparison JSON and interpretation report as workflow artifacts. This remains an external-code cross-check, not experimental Validation; keep Rust experimental and do not change production defaults.
## 4. Queued workstream — Sketch-to-Engineering-Model

**Status: PAUSED / QUEUED by explicit user priority decision on 2026-12-09.**

The already-committed sketch roadmap and isolated schema files remain in the repository. No further Sketch implementation, integration or solver connection is to proceed until the user explicitly reactivates that workstream. The isolated failing Sketch test in general CI is recorded above; do not change or delete the existing Sketch files without explicit user instruction.
## 5. Completed workstream — L-shape stress-fit study

**Status: DONE for the three originally planned studies, completed on 2026-12-09 by explicit user priority decision.** The L-shape workstream is no longer ACTIVE; the external CalculiX Q4 cross-check (RUST-EXT-04) is now the single ACTIVE workstream.

Known recent repository work:
- Commits `7bc24c54d8bba0ebb8d9f42244fb97814b3170ba`, `1dd25be1e2aaecf6322a664dea2023307f676bd1`, and `8520ac8069dde0b024bb4351029934c65bdfa8ed` refine the L-shape near-corner stress-fit evidence and add/assert a background-adjusted power-law fit.
- The L-shape formulation evidence workflow passed on current head (run 48323607720).
- This passing workflow is not, by itself, proof that all requested sensitivity studies are complete.

When this workstream is reactivated, proceed in this order:
1. **LSTRESS-01 — Radial sampling stability: DONE.**
   - Implementation: `9f88fe6df59508c93612d52e816373195e79c384`; raw stress sample recording: `20e608391b720900b958126f111e23198cc17a3b`.
   - Dedicated workflow run [48334643504](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48334643504) on code commit `20e608391b720900b958126f111e23198cc17a3b`: **SUCCESS**; artifact ID `16300383911` inspected.
   - Compared 5, 6, and 7 uniformly spaced radial points for Standard, Pian–Sumihara, and EAS5, on mesh levels `[32, 48, 64]` and the fixed interval `[0.05, 0.24]`.
   - Finding: fit is **not stable** as sample count increases. The fitted exponent moves toward zero at 6 points; amplitude/background become very large and opposite-signed; R² drops and RMSE rises roughly 10–13×. All target points mapped to distinct Gauss points (5/6/7 unique), with maximum sampling offset about `0.31h`–`0.32h`.
   - Full Persian report: `docs/l-shape-radial-sampling-study-fa.md` (commit `45ee3ec4fdf2d0b23b6c9899bb16028341e3e072`).
   - General CI run `48334643171` on code commit `20e608391b720900b958126f111e23198cc17a3b` was still running when this update was prepared; dedicated L-shape evidence is green.
2. **LSTRESS-02 — Mesh-size sensitivity: DONE.**
   - The initial 64/80/96 attempt failed as designed at 14,210 DOFs because the sparse Q4 solver cap is 10,000 DOFs; the solver cap was not changed.
   - Final admissible comparison: 64/72/80 divisions per side, fixed radii `[0.24, 0.19, 0.14, 0.09, 0.05]`, all three formulations.
   - Dedicated workflow run [48335602775](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48335602775) on code commit `2f500b07580db4ef93cfb7a187ab7a2044266ccc`: **SUCCESS**; artifact ID `16298444650` inspected.
   - At `r=0.05`, the 64 mesh differs from the 80 mesh by about 5.48%; the 72 mesh differs by about 2.66%. Convergence is not monotonic at every radius. Solver residuals remained below `1e-9`; solve cost and DOF counts were recorded.
   - Persian report: `docs/l-shape-mesh-sensitivity-study-fa.md` (commit `97993dad3d2757a4a47b4b09979a0c30d68440ec`).
3. **LSTRESS-03 — Stress-component separation: DONE.**
   - Signed `sigma_x`, `sigma_y`, and `tau_xy` samples are retained; separate magnitude-based background-adjusted fits were calculated alongside maximum principal stress.
   - Dedicated workflow run [48336362890](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48336362890) on code commit `c92ffbdb657f7e5f0d0a979e64859effd4f40155`: **SUCCESS**; artifact ID `16301961432` inspected.
   - Finding: on the 64 mesh and five tested radii, maximum principal stress is within about 0.7–1.2% of `sigma_x`; the apparent principal-stress fit is therefore largely driven by `sigma_x`. `sigma_y` changes sign at the closest radius; `tau_xy` fit is formulation-sensitive.
   - Persian report: `docs/l-shape-stress-component-study-fa.md` (commit `c8cf3e6a856a468666d6178c5a6c8ceaa90ab613`).
4. Summarize evidence and limitations before recommending any formulation/default change.

Do not change the default Q4 formulation until the evidence supports it and the decision is explicitly reviewed.

## 6. Completed / established decisions

- Main-only workflow; no unnecessary branches.
- TypeScript remains the production/reference solver.
- Rust/WASM is experimental and must remain isolated until qualification gates are satisfied.
- The Rust/WASM JSON contract mapping for `edgeTractions` and `bodyForces` was already implemented and tested in earlier work; do not repeat that fix absent a regression.
- The current L-shape study includes a background-adjusted radial power-law fit and corresponding evidence assertions (see the code baseline commit above).
- LSTRESS-01 radial-sampling sensitivity is complete and its dedicated workflow artifact has been inspected; see `docs/l-shape-radial-sampling-study-fa.md`.
- LSTRESS-02 mesh-size sensitivity is complete on 64/72/80 meshes; its dedicated workflow artifact has been inspected; see `docs/l-shape-mesh-sensitivity-study-fa.md`.
- LSTRESS-03 stress-component separation is complete; signed components and magnitude fits are documented in `docs/l-shape-stress-component-study-fa.md`.

## 7. Session start protocol

At the start of every Civil work session:
1. Fetch this file from `main`.
2. Fetch the latest `main` commit; do not rely on a remembered SHA.
3. Read the status of the single ACTIVE task and its dependent tasks.
4. Inspect the latest relevant workflow/deployment evidence.
5. State the active task and its acceptance criteria before acting.
6. If the user's request explicitly changes priority, update this file's workstream statuses and explain the change; otherwise continue the current ACTIVE task.

## 8. Session close / handoff protocol

Before ending a work session or moving to a new conversation:
1. Update this file on `main` with completed work, exact evidence, failures, and remaining work.
2. Record the new head SHA after the update.
3. Keep unfinished tasks OPEN/QUEUED/BLOCKED; never mark them complete based on intention or partial execution.
4. Set exactly one next ACTIVE task.
5. Include a short handoff statement in the final response: active task ID, last verified commit, evidence, and exact next action.

## 9. Change log

- 2026-12-09: Initial central project-state register created from live GitHub main head and verified workflow records. Register creation commit: `d7fd3fb7e92da2c30f28af8c3ca018da79ecfaf0`. No solver/application code changed.
- 2026-12-09: Clarified that the recorded code baseline is the pre-register application commit; the live `main` HEAD must always be fetched because every state-register update itself creates a new commit.
- 2026-12-09: By explicit user approval, switched the single ACTIVE workstream from Rust/WASM qualification to L-shape stress-fit study. Rust/WASM work is preserved as QUEUED / PAUSED.
- 2026-12-09: Added radial sample-count sensitivity experiment for 5, 6, and 7 radial points across standard, Pian–Sumihara, and EAS5 Q4 formulations. Run `48334266642` succeeded on the initial evidence version; final raw-sample evidence run `48334643504` also succeeded, and its artifact was inspected. LSTRESS-01 marked DONE; LSTRESS-02 set ACTIVE.
- 2026-12-09: Added Persian report `docs/l-shape-radial-sampling-study-fa.md` documenting LSTRESS-01 method, numerical results, limitations, and next steps.
- 2026-12-09: Completed LSTRESS-02 with a successful 64/72/80 mesh comparison for all three Q4 formulations (run `48335602775`, artifact `16298444650`). The 96 mesh was rejected by the existing 10,000-DOF solver limit; the limit was preserved. Added `docs/l-shape-mesh-sensitivity-study-fa.md`; LSTRESS-03 set ACTIVE.

- 2026-12-09: Completed LSTRESS-03 with signed stress-component output and separate magnitude fits (run `48336362890`, artifact `16301961432`). Added `docs/l-shape-stress-component-study-fa.md`. All three planned L-shape studies are DONE; Rust/WASM qualification remains the single ACTIVE workstream.
- 2026-12-09: General CI run [48336362813](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48336362813) on code commit `c92ffbdb657f7e5f0d0a979e64859effd4f40155`: **SUCCESS** — TypeScript validation, unit/integration tests, and production bundle all passed.
- 2026-12-09: RUST-E2E-01 investigation: workflow `.github/workflows/rust-q4-browser-e2e.yml` is active and supports `workflow_dispatch` (workflow ID `440212300`). The latest prior Browser E2E run found in repository history is [48305077281](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48305077281) on older commit `81f8ebd0ce37393d10eb6fe95d39eb90a4a70451`; it concluded FAILURE, but its job logs and artifacts currently return `BlobNotFound`, so the cause cannot be classified from available evidence. No run exists for then-current head `13cd519763cc0deade03bfbb8224c5650f5e9fc4`. The connected GitHub actions expose read and rerun-failed-job operations but no workflow-dispatch operation; therefore a fresh dispatch against latest `main` remains pending via GitHub Actions UI. RUST-E2E-01 stays OPEN.
- 2026-12-09: Fresh Browser E2E run [48342855554](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48342855554) tested main commit `6266e46631ae159ed4f593e59aaf5c28d81d09f1`. Build, WASM build, browser setup, and preview server succeeded; the E2E job failed at the first Playwright click because `button.solve-button` was disabled. The screenshot and page text showed the explicit experimental opt-in checkbox was unchecked. The test did not reach a numerical solve or engine parity comparison; therefore this is a test-harness setup failure, not evidence of a Rust numerical defect. Artifact `rust-q4-browser-e2e` (ID `16304089468`) was successfully uploaded and inspected. Fixed the E2E harness to check the existing `.solver-capability-optin` checkbox and wait for the solve button to enable; commit [f3c094a4f0f10f795b5b775468fd8aafb3fb9ae4](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/f3c094a4f0f10f795b5b775468fd8aafb3fb9ae4). New Browser E2E run [48344682011](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48344682011) and general CI run `48344681973` were triggered by that main commit and were in progress when recorded. RUST-E2E-01 remains OPEN pending the new run's result.

- 2026-12-09: Closed RUST-E2E-01 after Browser E2E run `48344682011` succeeded on `f3c094a4f0f10f795b5b775468fd8aafb3fb9ae4`. Browser logs confirm WASM HTTP 200, no page/request errors, and exact displayed Rust/TypeScript parity (zero reported relative difference) for 1-, 2-, and 4-element Q4 cases. Artifact `16305032540` inspected. General CI run `48344681973` also succeeded: TypeScript validation, 112 test files passed / 10 skipped, 792 tests passed / 10 skipped, and production bundle built. RUST-VERCEL-02 is now the single ACTIVE task; no deployment action has been taken.

- 2026-12-09: Started RUST-VERCEL-02 inspection after RUST-E2E-01 passed. Correct Vercel project is `civil` (`prj_YpMZwoKNK07qTVhQUvpPl1o2L2Kd`) linked to the Civil repository. Latest Production deployment `dpl_2TXoMkEYkhtthB9j5kA8X6njCXKX` for `main` at commit `acef433e1de5f6118f0894cf3fa9cb6ba6abfc3f` is **READY**. URL `https://civil-ifm2n1gdn-kalaghkochak-9847.vercel.app`; branch alias `https://civil-git-main-kalaghkochak-9847.vercel.app`. Vercel live deployment card confirms READY / Production / main / correct repository. This commit contains the state-documentation update after tested application commit `f3c094a4...`; no application code changed after the successful E2E run. Project SSO protection is enabled for all deployments; no protection settings or bypass links were changed. Live smoke test is still pending because unauthenticated external fetch is blocked and obtaining a shareable protection-bypass URL would grant access to anyone holding that link; do not create one without explicit user authorization.

- 2026-12-09: Polled Vercel Production deployment `dpl_2TXoMkEYkhtthB9j5kA8X6njCXKX`; it is now **READY** on `main` at `acef433e1de5f6118f0894cf3fa9cb6ba6abfc3f`. The Vercel deployment card confirms correct project/repository, Production target, branch, URL, and READY state. The external web fetch could not access the deployment, consistent with SSO protection enabled for all deployments. No bypass/share link was created and no security settings were modified. RUST-VERCEL-02 remains ACTIVE until an authenticated live smoke test is completed. A Vercel share link would grant access to anyone holding it, so it requires explicit user authorization before creation.

- 2026-12-09: By explicit user approval, created a temporary Vercel share link for Production deployment `dpl_2TXoMkEYkhtthB9j5kA8X6njCXKX` (`https://civil-ifm2n1gdn-kalaghkochak-9847.vercel.app`). Vercel reported expiry `12/10/2026, 4:38:49 PM`; bearer token deliberately omitted from this public state file. Authenticated fetches returned HTTP 200 for `/`, `/manifest.webmanifest`, `/assets/index-kNBbaAiO.js`, and `/assets/index-DncoDv5E.css`. Root HTML and PWA manifest are consistent with Civil app shell. This is a static delivery smoke check only; no interactive browser rendering or FEM solve has yet been verified. RUST-VERCEL-02 remains ACTIVE pending interactive browser smoke test. No SSO/protection settings changed.

- 2026-12-09: Fixed the CST rectangular-mesh replacement confirmation path in `src/PlaneStressWorkspace.tsx` on `main` (commit `61d6cd0d424c5dd2e3d8ae16a5407956584dd4fe`). Replaced the browser-native `window.confirm` with an explicit in-app Confirm/Cancel state so the replacement action can be repeated reliably in mobile Safari; the destructive warning remains explicit and cancellation leaves the current model untouched. The production deployment for this commit (`dpl_97pLiX2EZF2YePB7JTtPAh1hToJd`, `https://civil-kcykym1ci-kalaghkochak-9847.vercel.app`) was observed in **BUILDING** state; no live interaction test or CI result has yet been verified. Treat this as a targeted UI fix awaiting build completion and user-side repeat-click verification; no solver algorithms or defaults changed.

- 2026-12-09: By explicit user priority decision, paused the Rust/WASM production qualification sequence as QUEUED and made SKETCH-00 the single ACTIVE workstream. Added `docs/civil-sketch-to-engineering-model-roadmap-fa.md`, grounded in initial literature review and current Civil architecture. No recognition/UI/solver code changed in this planning checkpoint. Next action: define versioned sketch/engineering-graph contracts and traceability, then build the mobile-first capture canvas as SKETCH-01.


- 2026-12-09: Began implementing SKETCH-00 on `main`. Added `src/sketch/schema.ts` with versioned `SketchDocument`/`Stroke`, recognition hypotheses, typed engineering entities/relations, provenance, review states, validation issues, model revisions, explicit approval bound to a revision ID, solve gate, and initial traceability to canonical domain types. Added deterministic raw-stroke and engineering-graph validation; edits must create a new revision and approval is not carried forward. Added `src/sketch/schema.test.ts` covering valid graph acceptance, dangling relations, high-confidence-but-unreviewed recognition, invalid approval, revision invalidation, and malformed stroke samples. Commits: `4af31bd2a2b594c4f0b107057f9fc9126f4d35f8`, `d9cc579f8c9d172a02555bd67dda7c181082e1cc`, `f52b012c69f384e32e0bb44377329d1aa3b67f0e`, and `3026a6a5b49f86f72e0fae1f5c7b7fdf464d31b5`. CI run [48375495743](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48375495743) on the latest code commit was **IN_PROGRESS** at the time of this state update; no test/build success is claimed yet. Earlier per-commit CI runs were cancelled by subsequent pushes. No drawing UI, recognition model, or solver integration has been added yet. Next: verify CI, review/strengthen schema tests and traceability, then start SKETCH-01 mobile freehand canvas without changing existing solver workflows.


- 2026-12-09: Restored the previously agreed single-workstream priority by explicit user direction. SKETCH-00/SKETCH-01 and the wider sketch-to-engineering-model initiative are **PAUSED / QUEUED**; no further sketch implementation is authorized until the Rust/WASM qualification sequence is closed. The schema files already committed on main remain isolated and unused by the application; do not extend or integrate them during this pause. **RUST-VERCEL-02 is ACTIVE** and is the sole active workstream. Its acceptance test remains an authenticated interactive browser smoke test on the current live Civil deployment: verify app/UI renders, Rust WASM asset loads/instantiates, and a representative Q4 problem runs successfully with visible results. Keep Rust/WASM experimental; do not change production solver selection/defaults. After this gate passes, activate **RUST-QOI-03** for independent QoI comparison against the TypeScript reference with documented tolerances and artifacts. Latest main commit at reprioritization: `1cd1b6e468947415076eddf0ab83504e5bbc461a`; latest Vercel Production deployment is READY: `dpl_7prnydLioepsiT2vUeTG2eJdxTL8`, URL `https://civil-nl603dme1-kalaghkochak-9847.vercel.app`, commit `1cd1b6e468947415076eddf0ab83504e5bbc461a`. The earlier RUST-VERCEL-02 baseline deployment `dpl_2TXoMkEYkhtthB9j5kA8X6njCXKX` remains available, but the latest production deployment should be the live test target unless its app artifact differs. No interactive test has yet been performed on the latest deployment.


- 2026-12-09: **RUST-VERCEL-02 PASSED** on the current live Production deployment `dpl_7prnydLioepsiT2vUeTG2eJdxTL8` (`https://civil-nl603dme1-kalaghkochak-9847.vercel.app`, main commit `1cd1b6e468947415076eddf0ab83504e5bbc461a`). Used an authenticated temporary Vercel share link (23-hour expiry) and an automated interactive Chromium/Playwright browser session. Verified page rendered with no browser console errors or failed requests; switched to 2D Q4 FEM; explicitly selected `Rust/WASM (experimental)`; checked the experimental-engine acknowledgement; generated a 32-element Q4 mesh (minimum scaled Jacobian 1.000, minimum angle 90°, max aspect ratio 1.00, zero flagged elements); solved successfully in the background worker. Browser network log confirms HTTP 200 for solver worker, Rust Q4 worker, wasm-bindgen JS glue, and `civil_rust_wasm_q4_prototype_bg.wasm`. UI reported: “Experimental Rust/WASM Q4 sparse LLT completed in the background worker (relative residual 5.18e-15).” Solution check PASS; maximum displacement 0.009477 mm; maximum Gauss-point von Mises 0.5149 MPa; free-DOF residual 2.42e-11 N; force imbalance 1.28e-11 N; moment imbalance 1.82e-11 N·m; relative free-DOF residual 1.14e-15; relative force imbalance 6.04e-16; relative moment imbalance 1.92e-16; zero mesh-quality warnings. No console errors or failed network requests. This closes the deployment/browser acceptance gate only; it does **not** qualify Rust for production or establish broad numerical equivalence. **RUST-QOI-03 is now the sole ACTIVE workstream**: compare independent QoIs against TypeScript reference on representative larger/multi-element meshes, define tolerances, and retain reproducible artifacts. Rust remains experimental and must not become the production default. SKETCH workstream remains PAUSED / QUEUED. The temporary share link expires 2026-12-10 17:38:28 UTC (no token stored here).

- 2026-12-10: Added the RUST-EXT-04C 10-case orthotropic diagnostic sensitivity harness and wired it into the CalculiX workflow. Main code commit: `0260781757886974e7cb262e33ac062e60689459`. Workflow `48428038032` and general CI `48428038127` were still running at state update; no sensitivity outcome or general CI success is claimed. Confirmed the previous general CI run `48391281893` failed only at the paused Sketch review test after 113 test files / 798 tests passed; the production bundle was skipped.

- 2026-12-10: Completed and inspected the 10-case RUST-EXT-04C orthotropic diagnostic sensitivity artifact (workflow `48428376715`, artifact `16345469594`). The run remains overall FAIL due to the open standard isotropic CPS4 cantilever comparison. Added summary-before-failure diagnostics for force-balance failures in runner commit `997ffcc91019a80aa1d8a00f621ab38753a34083`; comparison and equilibrium thresholds were not relaxed. General CI run `48428376347` remained in progress at state update.


### RUST-EXT-04 — consolidated problem register

- Detailed Persian problem register added: [`docs/rust-ext-04-problem-register-fa.md`](docs/rust-ext-04-problem-register-fa.md), commit `e4ab6fb44843e4e0b80db5e4383416255036221e`.
- Register distinguishes observed failures from hypotheses and records severity, evidence, impact, unresolved causes, and exit criteria. Main open issues: isotropic CPS4 bending mismatch; high sensitivity to nu13/nu23 in the diagnostic workaround; force-balance failure in two asymmetric material cases; and the nonphysical/diagnostic-only nature of the orthotropic workaround.
- General CI [48428376347](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48428376347) completed **FAIL**. TypeScript validation passed; Vitest: 113 files passed, 1 failed, 11 skipped; 798 tests passed, 1 failed, 11 skipped. The single failure is the paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high`: expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list. Production bundle was skipped. This is separate from FEM/CalculiX and must not be fixed without reactivating Sketch.
- Next technical focus remains root-cause analysis of asymmetric-material force balance and independent Q4/CPS4 stiffness/constraint comparison. Thickness/mesh sensitivity should wait until these formulation/diagnostic issues are understood.

- 2026-12-10: Continued RUST-EXT-04 by inspecting the actual 10-case CalculiX sensitivity artifact 16345469594. The two asymmetric-case force-balance residuals (~1e-6) correspond to a 0.001 N discrepancy obtained by summing individually printed support-force rows (e.g. 1010.410 - 1020.819 + 1010.410 = 1000.001 N against a 1000 N applied load). CalculiX .dat nodal output is finite-precision text; the previous harness summed rounded rows, so this is not yet evidence of a true solver equilibrium defect. Updated verification/calculix/q4-cross-engine/run_calculix_q4_patch.py to request *NODE PRINT, TOTALS=YES for NALL and use CalculiX's pre-aggregated total-force row for the acceptance equilibrium metric, retaining the per-node row-sum residual as a diagnostic. Parser and runner change is on main at d3c28c5b8f813ec665cd0b6378354e3117d060ce; dedicated CalculiX workflow [48437038231](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48437038231) is IN PROGRESS (TypeScript reference generation passed; CalculiX installation is running). No tolerance was changed. Do not mark EXT-03 resolved until the aggregate-total output is verified in the artifact. The extreme G13/G23 scale ratio remains a separate conditioning concern to examine after the output-precision issue is isolated. Standard isotropic CPS4 bending mismatch remains OPEN. Next: inspect run 48437038231's aggregate force totals and full-field comparisons; then proceed to independent Q4/CPS4 stiffness and constraint comparison.

## 13. Plane Stress / Q4 / EAS validation roadmap

- By explicit user request, the four-axis technical path is now recorded as the durable roadmap: docs/plane-stress-q4-eas-validation-roadmap-fa.md.
- Its four axes are: (1) mathematically correct 3D-to-2D Plane Stress reduction, (2) independent Q4 bending assessment and experimental EAS/Incompatible Modes formulation, (3) corrected CalculiX interpretation plus a genuinely 2D independent reference, and (4) independent mesh-distortion/convergence sensitivity.
- The roadmap preserves Q4 as the production baseline; EAS/IM remains isolated and opt-in until it passes patch, bending, stability, reference-comparison and distortion tests. No production default or automatic formulation selection changes before evidence-based qualification.
- The current single ACTIVE workstream remains RUST-EXT-04; this roadmap does not reprioritize or bypass its open reference/parser investigation. Once that prerequisite is closed, activate axis 1, then proceed sequentially through axes 2–4.
- Correction to the previous in-progress note: workflow [48437038231](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48437038231) completed **FAIL**, artifact 16349997680. The CalculiX job and TypeScript reference generation completed, but the comparison runner failed to find the assumed TOTALS=YES heading in the generated .dat files for all sensitivity cases. This is a parser/output-format failure, not new numerical evidence of force imbalance or material failure. Do not mark EXT-03 resolved and do not infer fresh sensitivity outcomes from this run. Next action is to inspect the actual .dat heading and correct/test the parser against the raw artifact before rerunning.
- Roadmap document commit: d260bed53a567ea36cff55155296130fcc2c527d.
- 2026-12-10: Saved the four-axis Plane Stress/Q4/EAS validation route and linked it from this canonical state record. No production solver code or defaults were changed by this roadmap registration.


- 2026-12-10: Inspected the raw CalculiX artifact from workflow [48437038231](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48437038231), artifact 16349997680. The actual .dat header is singular: total force (fx,fy,fz) for set NALL, while the parser only accepted total forces. This was a parser-format mismatch, not a CalculiX numerical failure. The raw aggregate vector for the 4x2 cantilever is approximately (-1.94e-14, -2.56e-13, -1.68e-11) N, confirming that the aggregate output is available and near zero for that fixture.
- Corrected parse_dat_total_forces to accept both singular and plural headings, preserving the existing equilibrium threshold and comparison tolerances. Added regression tests for both heading forms in verification/calculix/q4-cross-engine/test_dat_parser.py, and wired that test into .github/workflows/calculix-q4-cross-engine.yml before the cross-engine comparisons. Commits: parser fix 773c8f44262c45f4e110caf4f3d8db4ce3e37880; regression test 55cc15fcd97ce4668847dee00cfa58f94266c93e; workflow integration f39c6aa6a9350c500cb9c5ab41e444805d913abc.
- On current main head f39c6aa6a9350c500cb9c5ab41e444805d913abc, dedicated CalculiX workflow 48438242521 and general CI 48438242595 were observed running. TypeScript reference generation passed in the dedicated workflow; CalculiX installation was in progress. General CI dependency installation and TypeScript validation passed; unit/integration tests were still running. No result from the parser regression test or new full-field comparisons is claimed yet.
- Next: inspect the parser test and all four CalculiX comparison branches in workflow 48438242521. If the parser now succeeds, evaluate fresh standard-isotropic CPS4, diagnostic orthotropic, sensitivity, and affine-patch evidence separately. Keep the standard isotropic bending mismatch OPEN unless new evidence resolves it; do not alter production solver code/defaults or relax thresholds.
