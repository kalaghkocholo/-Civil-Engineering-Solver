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

## 3. Completed workstream — EAS-VAL-06 (independent Gauss-point field comparison)

**Status: DONE / VERIFIED for the defined eight-model Plane Stress scope.** EAS5 remains experimental/opt-in; standard Q4 remains the production baseline.

- Code under test: `94f11b7607d7bea97df74d975b367fb52d87d15f`.
- Dedicated OpenSeesPy workflow `48519998636` completed **SUCCESS**; artifact `16391649058`.
- Eight models, four regular/distorted mesh levels, 1360 elements and 5440 Gauss reporting points were compared.
- Standard Q4 passed the predeclared relative-L2 field gate `<= 1e-7` in stress and strain for all eight models. Maximum observed relative errors: stress `2.762e-13`, strain `2.905e-13`.
- EAS5 differences were retained without forcing equality. On the finest meshes, aggregate stress relative-L2 differences were 3.442–3.691%, strain 5.796–6.150%; the `sigma_yy` component still differed by 24.429–26.238%. All six componentwise relative-L2 errors decreased monotonically across the four mesh levels in both mesh families.
- Full report: `docs/eas5-gauss-point-field-comparison-fa.md`; artifact includes pointwise JSON and a 5440-row CSV with raw values and signed component differences.
- General CI `48519998543` failed only at the separate paused Sketch test: TypeScript validation passed, 120 test files passed / 1 failed / 11 skipped, 818 tests passed / 1 failed / 11 skipped. The EAS5 mesh convergence test itself passed all 8 cases; Production bundle was skipped after the Sketch failure.
- No Production solver code, formulation, quadrature, existing tolerance, default, automatic selection or solver path changed.

## 4. Completed workstream — External CalculiX cross-check (RUST-EXT-04)

**Status: CLOSED for the defined cantilever external-reference investigation.** This workstream was closed before the EAS-VAL sequence and is not being reactivated by completion of EAS-VAL-06.

- The standard isotropic CPS4 cantilever was re-audited: global displacement/reaction/energy were close to Civil Q4, while pointwise in-plane stress fields and nonzero `S_{zz}` did not constitute a like-for-like 2D reference.
- CalculiX CPS4R showed strong aspect-ratio/hourglass sensitivity in the tested bending fixture; its affine patch pass is limited to that patch.
- OpenSeesPy `FourNodeQuad` Plane Stress supplied the independent 2D reference. Workflow `48445956729`, artifact `16353972016`, passed 264/264 comparisons for the defined 4×2 cantilever fixture.
- Do not reopen RUST-EXT-04 unless new evidence or an explicit user priority decision requires it.

### RUST-EXT-04 investigation record (closed; retain all evidence)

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

### RUST-EXT-04B — Cantilever bending with nonuniform stress (PAUSED / QUEUED)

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

### RUST-EXT-04C — Orthotropic diagnostic material sensitivity (PAUSED / QUEUED)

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

**Status: DONE for the three originally planned studies, completed on 2026-12-09 by explicit user priority decision.** The L-shape workstream is no longer ACTIVE; RUST-EXT-04 was closed after its OpenSeesPy 2D reference investigation. EAS-VAL-06 was later activated and is now DONE; no new workstream has been activated after its completion.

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


- 2026-12-10: Closed the parser-format subtask for RUST-EXT-04. The raw CalculiX .dat artifact from run 48437038231 showed the singular heading `total force (fx,fy,fz)`, not the plural form assumed by the parser. Updated the parser to accept both forms and added two regression tests; the parser-test step passed in run 48438242521. No equilibrium or comparison tolerances were changed.
- Run [48438242521](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48438242521), artifact `16348354811`, completed with overall **FAIL** because the standard isotropic CPS4 cantilever comparison remains open. The 2x2 affine patch passed (140/140 comparisons; max normalized difference 0.3000). Orthotropic-compliant diagnostic cantilever passed (264/264; max normalized difference 0.398933). The 10-case orthotropic sensitivity matrix completed without execution failures: baseline, nu13=nu23=1e-4, and symmetric G13=G23 values 1, 1e4, 1e8 Pa passed; nu13=nu23=1e-2, 1e-1, coupled and asymmetric cases failed field comparisons. Aggregate NALL force balance for all these cases is around 1e-15, so the former asymmetric 0.001 N row-sum discrepancy was print precision, not a true force imbalance.
- Standard isotropic CPS4 cantilever remains **FAIL**: 248/264 scalar comparisons outside tolerance; maximum normalized difference 288898.01; max nodal displacement difference 1.8591e-6 m; max support reaction difference 13.48 N; raw max |Szz| 987626 Pa. Its aggregate force balance is 2.565e-16, so this is not a global equilibrium failure. Do not loosen tolerances or infer a Civil production defect from this single cross-engine comparison.
- Updated `docs/calculix-q4-cantilever-bending-fa.md` with run 48438242521 results and a documented hypothesis: official CalculiX 2.24 manual says CPS4 expands to C3D8 and CPS4R to C3D8R; it describes C3D8 as fully integrated 2x2x2 and warns of excessive bending stiffness. Current CalculiX source classifies CPS4 under full-integration linear hexahedra. This is consistent with the eight integration records in our CalculiX 2.21 run and is a plausible contributor to the bending mismatch, but it is not yet a proven complete root cause. Report update commit `a55e83cd852c4a1950e1139db8ef4ef616f3d64a`.
- Next technical action: quantify the effect of CalculiX's full-integration CPS4/C3D8 expansion against a carefully scoped reduced-integration diagnostic (CPS4R) or, preferably, a genuinely 2D independent formulation. For CPS4R, compare nodal displacement, reactions, energy, equilibrium and stability first; do not compare its single reduced integration point directly against the four full-integration Q4 Gauss points. Keep the standard isotropic bending mismatch OPEN until an independent stiffness/constraint analysis or genuine 2D reference resolves it. The broader Plane Stress/Q4/EAS roadmap remains queued behind RUST-EXT-04.
- General CI run [48438242595](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48438242595) was still in progress at last inspection: TypeScript validation passed; unit/integration tests were running. No general CI success is claimed.


- 2026-12-10: Explicitly incorporated the user's seven-test FEM verification program into the canonical roadmap `docs/plane-stress-q4-eas-validation-roadmap-fa.md`. This is a mandatory Civil solver Verification/Qualification suite, not a UI feature request: (1) single-element affine patch, (2) multi-element affine patch, (3) cantilever bending — all Very High priority; (4) Cook's membrane, (5) distorted quadrilateral, (6) mesh refinement, (7) rigid-body mode test — High priority. The roadmap now defines each test's purpose, required evidence, status distinctions, CI cost tiers, and its use for baseline Q4 then opt-in EAS/IM.
- Evidence status is deliberately conservative: single-element affine patch has a prior 72-scalar CalculiX comparison pass; multi-element 2x2 affine patch passed 140 comparisons in run 48438242521; cantilever is executed but unresolved (standard isotropic CPS4 fails, diagnostic orthotropic workaround passes, CPS4R diagnostic pending). Cook's membrane and distorted-quadrilateral dedicated fixtures are not yet evidenced; mesh refinement has limited prior MMS/convergence evidence but not yet a complete general suite; rigid-body mode test is required but its independent reproducible qualification status remains to be audited. Do not mark the seven-test program complete until every case has its own evidence.
- The seven-test suite is a cross-cutting Verification program mapped onto the Plane Stress/Q4/EAS roadmap axes; it does not bypass the active RUST-EXT-04 prerequisite and does not change solver defaults. Only docs/state were changed; no production numerical code changed.


- 2026-12-10: Inspected CPS4R diagnostic workflow [48438663678](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48438663678), artifact `16351136331`, executed at `0327b58a441054ecde48fbf6c9ee33d488770309`. CalculiX CPS4R completed, but the nodal/energy differential check **FAILED**: Civil Q4 tip (u_y=-4.4600e-4\,m), CPS4R (u_y=-2.7949e-5\,m); strain energy / external work 0.2229478 J vs 0.0139739 J; middle support vertical reaction -1020.824 N vs +432.425 N; maximum normalized difference (1.4236e6). Aggregate force balance in CalculiX was (6.36e-17), so this is not a global force-equilibrium failure. Stress/strain pointwise comparison was intentionally omitted due to reduced-vs-full integration mismatch. This diagnostic does not establish hourglass control as the cause; reduced integration, hourglass stabilization, CPS4R→C3D8R expansion and mesh effects remain unseparated. Report updated at `docs/calculix-q4-cantilever-bending-fa.md`, commit `697cd8300a497cbb4ab9bec63fa8833519808a2e`.
- General CI [48438663715](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48438663715) completed **FAIL**: TypeScript validation passed; Vitest 113 files passed, 1 failed, 11 skipped; 798 tests passed, 1 failed, 11 skipped. The only failure remains the previously known paused-Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list). This is separate from FEM/CalculiX. Do not reactivate or modify Sketch in this workstream.
- **RUST-EXT-04 remains the single ACTIVE workstream.** CPS4R is no longer pending; its diagnostic is recorded as FAIL. Next action is a source/output audit of the existing CPS4R artifact and runner: verify exact load/constraint/thickness mapping and RF extraction; inspect CalculiX log/status and any hourglass/stability indicators; then determine whether the large stiffness/energy discrepancy can be attributed to the CPS4R formulation or to the diagnostic setup. Do not start new thickness/mesh sweeps, change solver defaults, alter tolerances, or begin EAS implementation until this audit identifies a defensible next experiment. No production solver code/defaults changed in this checkpoint.


- 2026-12-10: Completed a read-only audit of CPS4R artifact `16351136331`. The generated `.inp` matches the TypeScript fixture in all 15 node coordinates, 8 element connectivities, isotropic (E,\nu), thickness 0.002 m, three right-edge loads and fully fixed left-edge nodes; element type is CPS4R. CalculiX 2.21 `.log` reports one integration point per element and one layer; `.sta` reports one static increment/iteration; no explicit hourglass or convergence warning appears. The `.dat` displacement/force headings and NALL aggregate totals are consistent; no node-map, load-sign or force-parser defect was found in this audit. Absence of a warning does not prove absence of hourglass modes or artificial stabilization.
- Official CalculiX documentation says CPS4R expands to C3D8R; C3D8R uses one integration point, has 12 spurious zero-energy/hourglass modes, and has automatic hourglass control. The manual describes its usual bending tendency as insufficient stiffness, which is opposite to the current measured CPS4R response (about 16× smaller tip displacement than Civil Q4). Therefore the discrepancy's cause remains unexplained; do not attribute it to hourglass control or reduced integration alone. Updated report `docs/calculix-q4-cantilever-bending-fa.md`, commit `b2433ba93eca80db939ea7322d08989595a21181`.
- **Next single action within RUST-EXT-04:** run one controlled CPS4R diagnostic on the already-existing 2×2 affine uniaxial patch fixture, preserving geometry/material/thickness/loads/constraints. Compare nodal displacement, reactions, energy and equilibrium only; do not compare one reduced-integration point directly with four full-integration Q4 Gauss points. This determines whether the CPS4R discrepancy is already present in a constant-strain patch before investigating bending. No thickness/mesh sweep, production solver change, tolerance change, or EAS implementation is authorized before this result.


- 2026-12-10: Added one narrowly scoped diagnostic branch to `.github/workflows/calculix-q4-cross-engine.yml`: run the existing CPS4R nodal/energy comparator against the already-generated 2×2 affine patch reference, using job name `civil_q4_cps4r_uniaxial_patch_diagnostic`. This preserves the current runner, material, thickness, parser, tolerances and production solver; it adds no mesh/thickness sweep. Workflow change commit: `fe1d8ab7a388b1d8c28ac9bbab5ba3d77fa8c93f`. At the first check, no push-triggered workflow run was yet returned for that commit; do not claim the patch diagnostic has executed. Next: verify the dedicated workflow run and inspect the new CPS4R affine-patch summary before choosing any further diagnostic.


- 2026-12-10: CPS4R affine uniaxial patch diagnostic completed in workflow [48443552255](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48443552255), artifact `16353106553`, commit `fe1d8ab7a388b1d8c28ac9bbab5ba3d77fa8c93f`. The 2×2, 4-element, 9-node, 1×1 m patch with E=210 GPa, nu=0.3, t=0.01 m, 1 MPa affine uniaxial loading passed 28/28 nodal displacement/reaction/energy/equilibrium comparisons; max normalized difference 0.3000000003; CalculiX external work 0.023809525 J vs Civil strain energy 0.02380952381 J; relative force imbalance 2.584939e-30. CalculiX 2.21 log confirms one integration point per CPS4R element and a completed single static increment/iteration. Report updated at `docs/calculix-q4-cantilever-bending-fa.md`, commit `9ffb1c7721dc5315a63f2b59fb1abc0e43749d52`.
- Interpretation: CPS4R reproduces the affine patch, so the severe cantilever mismatch is not a generic failure of material constants, units, node mapping or basic affine loading. This does not qualify CPS4R for bending or establish hourglass stability/control. The cantilever mismatch remains OPEN. Next investigation is limited to CPS4R bending response and internal constraint/hourglass behavior; no mesh/thickness sweep, no tolerance changes, no production solver changes, and no EAS implementation yet.
- General CI workflow [48443552321](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48443552321) completed FAIL: TypeScript validation passed; unit/integration test step failed. This run's only known recurring failure is the paused-Sketch schema test; inspect its exact log before treating that attribution as confirmed for this run. Production bundle was skipped after the test failure.


- 2026-12-10: Completed the read-only CPS4R cantilever audit and one controlled plane-stress-equivalent scaling diagnostic. Added `--plane-stress-equivalent-scale` to the CPS4R diagnostic runner and a single scale-10 case to the existing CalculiX workflow; code commits: `67f87c670f7075d3417209d41a28093c7afd3205` and `a80bf8bf072e2bae7ba45682250332a26ed00714`. No production solver code, solver defaults, or tolerances changed.
- Workflow [48445183119](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445183119), artifact `16352928544`, completed with expected overall **FAIL** because the external comparison branches remain numerically mismatched. TypeScript reference generation, CalculiX installation, parser regression tests, and artifact upload succeeded. The scale-10 CPS4R branch executed and retained its full input/output/summary.
- Controlled equivalence: base (E=210\,GPa,t=0.002\,m); diagnostic (E=21\,GPa,t=0.02\,m). (Et=420\times10^6\,N/m) is exactly invariant; geometry, in-plane mesh, loads and supports are unchanged. Despite this, CPS4R tip displacement changed from (-2.794925\times10^{-5}\,m) to (-2.504518\times10^{-4}\,m) (8.96×), external work from (0.013973895\,J) to (0.125187475\,J), and middle support vertical reaction from (+432.4248\,N) to (-514.7419\,N). The comparison remains FAIL; this is a diagnostic sensitivity result, not a pass.
- A one-point stress-resultant audit found that the CPS4R (S_{xx}) section moment was only 0.397–0.436% of the applied section moment in the base model, but 27.72–29.40% in the equivalent-scale model; the (S_{xy}) shear resultant was 100% of the applied shear in both. The aspect ratios changed from (h_x/t=250,h_y/t=125) to 25 and 12.5.
- Source audit of CalculiX `shape8hr.f`, `hgstiffness.f`, and `e_c3d.f`: CPS4R expands to C3D8R; `shape8hr.f` forms (a=0.005\sum (\nabla N)^2V), and `hgstiffness.f` adds a stiffness proportional to (E a). Since the through-thickness shape gradients scale as (1/t), the artificial-to-physical in-plane stiffness ratio scales by order ((h/t)^2). This is consistent with the scale-10 response change and strongly implicates aspect-ratio-dependent hourglass stabilization as the dominant CPS4R bending issue for this fixture. Direct hourglass energy was not output, so do not claim the exact energy share or exclusive causality.
- **RUST-EXT-04 CPS4R subdiagnostic: DIAGNOSED / CLOSED for this fixture.** CPS4R remains unsuitable as an independent 2D reference for this high-aspect-ratio bending fixture; no more thickness or mesh sweeps are authorized. The affine CPS4R patch PASS remains limited to that affine patch and does not qualify CPS4R bending.
- **RUST-EXT-04 remains the sole ACTIVE workstream.** Next single action: re-audit the existing standard isotropic CPS4 cantilever artifact, separating global displacement/reaction/energy agreement from the in-plane Gauss stress-field mismatch and nonzero (S_{zz}). Decide whether the current pointwise stress comparison is a valid like-for-like criterion before proposing any further external reference. Do not start a new solver, EAS implementation, mesh/thickness sweep, or production change during that audit.
- General CI [48445183039](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445183039) had passed TypeScript validation and was still running its unit/integration stage at the time of this state update; no overall CI success is claimed. The previously known paused-Sketch test remains out of scope unless its failure is independently confirmed in this run.
- Updated technical report: `docs/calculix-q4-cantilever-bending-fa.md`; report commit `ac3a426fe77ee4aeb83855b64d33a998f950b1a5`.


- 2026-12-10 standard CPS4 re-audit completed from existing artifact only (no new CalculiX run): global tip displacement differs from Civil Q4 by 0.416%, support vertical reactions by 0.667–1.320%, and external work/strain energy by 0.417%; relative force imbalance is (2.57\times10^{-16}). This is a near-match for global response, not a global bending failure.
- Pointwise field comparison is still not equivalent: median relative differences are (S_{xx}=4.64\%), (S_{yy}=18.15\%), (S_{xy}=0.667\%); median in-plane strain difference is 1.22%. Raw expanded-3D (S_{zz}) reaches 987626 Pa. The strict (10^{-6}) pointwise comparison fails 248/264 scalars; its normalized difference is relative to that tight tolerance, not a physical percent error. No tolerance was relaxed.
- **Next single action:** run a true 2D independent plane-stress Q4 reference using OpenSeesPy `FourNodeQuad` on the same TypeScript cantilever fixture. It uses a bilinear isoparametric Q4 with (2\times2) Gauss points and a PlaneStress material wrapper; unlike CalculiX CPS4/CPS4R, it is not expanded into a 3D brick. This will decide whether the local field mismatch is specific to the CalculiX expansion or also present against an independent 2D implementation.
- Implemented (not yet executed/verified): `verification/calculix/q4-cross-engine/run_opensees_q4_plane_stress_reference.py`; the existing CalculiX cross-engine workflow now installs pinned OpenSeesPy 3.8.0.0 on Python 3.12 and runs the new reference. Commit `20bc3c26f380a80c18c539aedd91165834a4c95c` added the script; commit `a121387e8f809749506ceaa67ffdb512f0ed9992` added the workflow step. This is verification-only; no production solver or default changes.
- General CI run [48445183039](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445183039) completed **FAIL**: TypeScript validation passed; 113 test files passed, 1 failed, 11 skipped (798 tests passed, 1 failed, 11 skipped). The sole failure is the known paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list). Production bundle was skipped. Sketch remains paused and was not modified.
- CalculiX diagnostic workflow [48445183119](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445183119) completed **FAIL** because the external numerical comparisons remain intentionally failing; artifact `16352928544` was uploaded and contains the scale-equivalent CPS4R diagnostic. Do not call this workflow a successful qualification.
- Updated report: `docs/calculix-q4-cantilever-bending-fa.md`; report commit `e193ccd88e5115ea3b58c51a8666e04198877fde`.


- 2026-12-10 independent 2D reference completed: OpenSeesPy 3.8.0 `FourNodeQuad` Plane Stress on the exact 4×2 cantilever fixture. Workflow [48445956729](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445956729), artifact `16353972016`. **PASS: 264/264 comparisons**, 0 failures, maximum normalized difference 0.0189857; max displacement difference (7.74\times10^{-17}\,m), max reaction difference (7.92\times10^{-10}\,N), energy (0.22294781257960128\,J). Gauss-point stress/strain relative differences are approximately (10^{-13}). This independently verifies the current Civil Q4 cantilever fixture; it is not experimental validation.
- CalculiX cross-engine workflow [48445956729](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445956729) overall remains **FAIL** because its CPS4/CPS4R diagnostic branches remain discrepant. The OpenSeesPy substep itself is PASS and must be recorded separately. No tolerances were changed.
- **RUST-EXT-04 CLOSED** for the current cantilever external-reference investigation. CPS4 is a near-match for global response but not a full-field independent 2D reference; CPS4R shows strong aspect-ratio/hourglass sensitivity; OpenSeesPy supplies the independent 2D Q4 reference. No production solver code, defaults, or EAS behavior changed.
- The roadmap `docs/plane-stress-q4-eas-validation-roadmap-fa.md` has been updated with the superseding handoff and seven-test status. The next and only active workstream is **Q4-VAL-04 — Cook’s membrane, standard Q4 baseline**.
- Cook fixture is fixed as: (A=(0,0),B=(48,44),C=(48,60),D=(0,44)); (E=1,
u=1/3,t=1); left edge fixed; right-edge upward shear traction (q_y=1/16) with total resultant (F_y=1); target (u_y) at right-edge midpoint (Q=(48,52)); literature reference (u_y(Q)\approx23.9642), strain energy approximately 12.015. The reference is a converged numerical literature value, not a closed-form analytical solution.
- Planned mesh levels for the Cook baseline: (2\times2,4\times4,8\times8,16\times16,32\times32). Each level must preserve exact total load, positive CCW element orientation, and the same physical Q point. OpenSeesPy `FourNodeQuad` Plane Stress will be the independent 2D reference for each mesh. EAS/IM remains inactive until the standard Q4 baseline is complete.
- General CI [48445956661](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48445956661) had passed TypeScript validation and was still in its unit/integration stage at the time of this update; no overall success is claimed.
- Report with the OpenSeesPy pass: `docs/calculix-q4-cantilever-bending-fa.md`; report commit `579eb25b40f78425b343a2162a3fd2cb04444cef`. Roadmap handoff commit `5e068037f79fde238de70f82c85d9c0c14ca4be0`.


- Cook mesh-level correction (2026-12-10): `solveQ4_2D` currently enforces `MAX_Q4_DENSE_DOF=300` before support reduction. For a structured (n\times n) mesh, total nodal DOF is (2(n+1)^2). The common Civil/OpenSees levels are therefore (n=2,4,8,10) (18, 50, 162, 242 DOF); (n=12) already exceeds the current limit. Do not raise the Production limit or change the solver in this workstream. (16\times16) and (32\times32) are deferred until a sparse Q4 path is independently qualified. Roadmap correction commit: `5c34c75e0479f6d8f034f45f226bedc5dbd86960`.


- 2026-12-10 **Q4-VAL-04 Cook’s membrane baseline completed**. Test file `src/fem/benchmarks/cook-membrane.test.ts`; workflow [48446588268](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48446588268), artifact `16355251531`. The TypeScript reference-emission step and all four OpenSeesPy reference cases passed.
- Cook mesh results: 2×2 (u_y(Q)=11.845179504), energy 5.899525434; 4×4 (18.299165833), energy 9.137319279; 8×8 (22.079183389), energy 11.035060853; 10×10 (22.696495361), energy 11.348463336. Relative displacement error to the literature target 23.9642 reduces from 50.571% to 5.290%; relative energy error to 12.015 reduces from 50.899% to 5.548%.
- OpenSeesPy comparisons passed for all meshes: 140/140, 512/512, 1976/1976, 3068/3068; zero failed comparisons. Max normalized differences: 0.00009734, 0.00027935, 0.00047962, 0.00241921. Max absolute displacement differences were (1.58\times10^{-13}), (5.26\times10^{-13}), (1.28\times10^{-12}), (3.02\times10^{-12}\,m). Force and moment residuals stayed below (10^{-12}) in consistent SI units.
- This is a verification pass for the standard Q4 Cook fixture and four mesh levels; it is not experimental validation. Q4’s expected coarse-mesh underprediction is visible and convergence is monotonic. No EAS/IM implementation or activation occurred.
- Dedicated workflow [48446588268](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48446588268) remains overall FAIL due to the pre-existing CalculiX diagnostic comparisons; its OpenSees Cook substep is PASS. Do not mark the entire workflow successful.
- **Q4-VAL-04 CLOSED. Next and only active workstream: Q4-VAL-05 — distorted quadrilateral patch.** Initial fixture design: 2×2 multi-element patch, controlled interior-node distortion, CCW connectivity and positive Jacobians; prescribe an affine displacement field on the boundary and leave the interior node free. Verify exact affine displacement, constant Gauss-point strain/stress, equilibrium and mesh-quality diagnostics. Start with standard Q4 only; do not modify solver, tolerances, defaults or EAS/IM.
- General CI [48446588309](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48446588309) had passed TypeScript validation and was still running unit/integration tests at the time of this update; no overall CI success is claimed.
- Cook baseline report: `docs/cook-membrane-q4-baseline-fa.md`, commit `787051a38a5a48d5c32d8df935b8904270f1410c`. Roadmap handoff commit: `c2a73c7420f066a15d337943c33a548f2629d42e`.


- 2026-12-10 **Q4-VAL-05 distorted quadrilateral patch implemented, not yet verified.** Test file `src/fem/benchmarks/distorted-q4-patch.test.ts`, commit `41bb2cf64f88ae37a1b38af78e311338fd5df92d`. Fixture: 2×2 Q4 patch, center node ((1.35,0.65)), affine prescribed displacements on the eight boundary nodes, center node free; (E=210\,GPa,
u=0.3,t=0.01\,m), (epsilon_{xx}=10^{-4},epsilon_{yy}=-2\times10^{-5},\gamma_{xy}=3\times10^{-5}). Checks exact affine nodal displacement, constant Gauss-point stress/strain, positive Jacobians, quality metrics, energy and equilibrium.
- CI [48447035778](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48447035778) was queued at the time of this update. Do not mark Q4-VAL-05 PASS until the exact run completes and the test result is inspected. No production solver changes or tolerance changes.
- Roadmap implementation note commit: `8d7bcb1c07152a5ab584fd0a69f2ace0ca248731`.


- Q4-VAL-05 first CI attempt [48447035778](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48447035778) failed at TypeScript validation before unit tests. Exact error: TS6133, unused callback parameter `node` in the boundary-node filter of `distorted-q4-patch.test.ts`. This was a test-source lint/type error, not a numerical failure.
- Corrected only the unused parameter to `_` in commit `bda537e4a0951b79b0c900a62e1bdd93bca37d0c`. No test assertion, numerical value, solver, tolerance or quality threshold was changed. Awaiting the new CI run; Q4-VAL-05 remains NOT VERIFIED.


- 2026-12-10 **Seven-test Q4 verification program CLOSED — 7/7 axes have executed PASS evidence.** Consolidated report: `docs/q4-seven-test-qualification-summary-fa.md`, commit `18e0691d8dad97fd29c5f183bb66ffba5a33be3f`.
- Test 1 single-element affine patch: workflow 47520476118, artifact 15932369233, 72 comparisons PASS.
- Test 2 multi-element affine patch: workflow 48383902714, artifact 16326630142, standard CPS4 report 284 comparisons PASS. Correction: the older 140 count belongs to a CPS4R diagnostic fixture, not this standard CPS4 report.
- Test 3 cantilever: OpenSeesPy workflow 48445956729, artifact 16353972016, 264/264 PASS.
- Test 4 Cook: OpenSeesPy workflow 48446588268, artifact 16355251531, four mesh levels and 5696/5696 comparisons PASS.
- Test 5 distorted quad: `src/fem/benchmarks/distorted-q4-patch.test.ts` passed in general CI 48447149731. TypeScript validation passed. The first run failed only due TS6133 unused callback parameter; fixed without changing assertions/tolerances.
- Test 6 mesh refinement: Q4 MMS (regular/distorted, plane stress and plane strain B-bar), q4-mesh-convergence/GCI, q4-mesh-refinement, Q4/Q8 Cook matched-DOF and locking-study tests all passed in the same general CI unit suite.
- Test 7 rigid-body modes: `src/fem/plane-stress-q4-sparse.test.ts` (18 tests) and `src/fem/q4-element.test.ts` (10 tests) passed; checks include free translations, remaining rotation, isolated nodes, component-local scales and zero internal force for rigid translation.
- General CI 48447149731 overall remains FAIL: 800 passed, 1 failed, 11 skipped. The only failure is the pre-existing paused Sketch test `requires explicit review even when recognition confidence is high`; Production bundle was skipped. The seven Q4 verification axes above passed individually. No Sketch, solver default, or Production behavior was changed.
- **Next and only active workstream: EAS-VAL-01 — read-only audit of existing EAS5 and Pian–Sumihara evidence.** Inspect internal modes/DOFs, tangent consistency, patch behavior, energy/constraint handling and the existing Cook/locking studies; identify gaps before any implementation. EAS/IM remains experimental and opt-in; standard Q4 remains the baseline. No default changes.
- Roadmap closure commit: `e031c704056cf55802babca8132df70e3693070b`.


- 2026-12-10 **EAS-VAL-01 read-only audit CLOSED.** Report: `docs/eas5-pian-sumihara-audit-fa.md`, commit `4d7e01857b5a89432b58b11177e9b456774b84fb`. Confirmed EAS5 (five-parameter Simo–Rifai enhanced strain) and Pian–Sumihara (five-parameter Hellinger–Reissner assumed stress) are distinct formulations. EAS5 3×3 stiffness quadrature is consistent with the higher-order fifth mode and DIANA theory guidance; do not reduce it to 2×2. EAS5 currently returns 2×2 reporting samples, which must be distinguished from its 3×3 stiffness quadrature points in result semantics.
- Cook results are QoI-dependent: EAS5 has lower midpoint displacement error, while Pian–Sumihara is closer to the Q8 numerical reference in the integrated stress norms. No universal winner. The advisor’s bending-dominant rule does not include QoI; keep it advisory/moderate confidence only. Managed auto without a behavior hint resolves to standard. Default standard remains unchanged.
- EAS5 has affine patch, rigid-body, symmetry/positive-energy and invalid-geometry tests; Pian–Sumihara additionally has a distorted two-element patch and material sweep. Remaining EAS5 gaps: independent element-level matrix reference, local H condition/eigen diagnostics, raw stiffness skew before symmetrization, EAS5 multi-element distorted patch, and explicit distinction between 3×3 integration and 2×2 reporting samples.
- **Next and only active workstream: EAS-VAL-02 — independent element-level EAS5 verification.** Build a separate numerical reference (not copied from TypeScript) for rectangle, skew and convex distorted quads. Compare (K_{uu},R,H), condensed (K_e), internal forces and energy; record H spectrum/condition estimate and raw symmetry skew before symmetrization. Evaluate the EAS field at the true 3×3 stiffness quadrature points and the separate 2×2 reporting points. Standard Q4 3×3 is diagnostic only. No Production solver, default, registry or adapter changes.
- Roadmap audit-closure commit: `6bdb3227d556229ef1fee3bf8803db743d41ed85`.


- EAS-VAL-02 initial independent algebraic diagnostic (2026-12-10): code inspection found the EAS5 center-Jacobian transformation matrix matches a tensor-shear Voigt map, while the compatible Q4 B matrix and constitutive D use engineering shear. Independent Python reconstruction of the local EAS5 stiffness showed a 30-degree rigid rotation covariance discrepancy of 6.8689% for the current map; the derived engineering-shear map reduced it to approximately (1.92\times10^{-16}). A 90-degree rotation does not expose the issue because of axis symmetry. This is a strong suspected formulation defect, not yet a TypeScript test result.
- Next narrow action: correct only the EAS5 engineering-shear transformation and add a 30-degree frame-invariance stiffness test across rectangle/skew/distorted geometries. Do not change EAS5 quadrature, standard Q4, Pian–Sumihara, defaults, or solver registration. Previous EAS5 Cook/locking numerical rankings are now historical pre-correction evidence and must be rerun before being used as current qualification evidence.


- EAS-VAL-02 shear-map correction committed on main: `cd51dd1701f81f0d6973c3c07368dcc3b0b342a2`. Replaced the tensor-shear Voigt map with the engineering-shear transformation derived from (epsilon_{phys}=(J_0/J)Tepsilon_{iso}T^T), (T=J_0^{-T}). Added 30-degree stiffness-covariance tests for rectangle, skew and severely distorted convex quads, in plane stress and plane strain. No quadrature, solver default, Pian–Sumihara or registry changes.
- CI [48449119252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48449119252): TypeScript validation PASS; unit/integration still running at state update.
- Cook Q4/Q8 evidence refresh [48449119092](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48449119092) is running against the corrected EAS5 transformation. Previous EAS5 Cook/locking numbers remain pre-correction historical evidence until this and the locking suite are rerun.


- EAS5 corrected Cook/Q8 evidence completed: workflow 48449119092, artifact 16354739575, commit cd51dd1701f81f0d6973c3c07368dcc3b0b342a2. The corrected EAS5 results are now nearly coincident with Pian–Sumihara on Cook: at four matched-DOF levels the displacement errors are 6.883%, 1.140%, 0.558%, 0.129% (Pian: 6.840%, 1.138%, 0.557%, 0.129%); finest integrated stress L2 errors to refined Q8 are 4.0438% EAS5 and 4.0435% Pian, energy errors 4.0853% and 4.0856%. Prior pre-correction EAS5 rankings are superseded.
- First post-correction general CI 48449119252 failed for two reasons: the new rotation test was accidentally nested inside the preceding test (collection error), and the known paused Sketch test failed. The EAS5 test file placement was fixed in commit 6c2c9b0158f3ead0e447e44895d864aec7a11ff7; no solver logic changed in that test-only fix.
- New CI [48449603860](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48449603860) is running after the test-placement fix. TypeScript validation PASS; unit/integration pending.


- EAS5 engineering-shear correction verified by CI 48449603860: TypeScript validation PASS; `src/fem/q4-eas5.test.ts` 23/23 tests PASS, including 30-degree stiffness covariance on rectangle, skew and severely distorted convex quads in plane stress and plane strain. `src/fem/benchmarks/q4-q8-cook-membrane.test.ts` 2/2 PASS; `src/fem/benchmarks/q4-locking-study.test.ts` 1/1 PASS (full Cook/cantilever/cylinder matrix, about 107 seconds). General suite: 803 passed, 1 failed, 11 skipped. The only failure remains the pre-existing paused Sketch review test; Production bundle skipped. Thus the EAS5 correction and its direct tests passed, while overall CI is still not green.
- Independent Python frame-invariance diagnostic: old mapping residuals at 30-degree rotation were 6.8689% rectangle, 9.9973% skew, 10.9484% distorted; corrected engineering-shear map residuals were (1.92\times10^{-16}), (3.28\times10^{-16}), (4.56\times10^{-16}), respectively.
- The EAS5 Cook/Q8 workflow 48449119092 succeeded on corrected commit cd51dd1701f81f0d6973c3c07368dcc3b0b342a2, artifact 16354739575. Corrected EAS5 and Pian–Sumihara are nearly coincident in this Cook fixture; pre-correction EAS5 rankings are superseded. Reports updated: `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` and `docs/eas5-pian-sumihara-audit-fa.md`.
- The dedicated `q4-locking-evidence.yml` workflow currently omits `src/fem/q4-eas5.ts` from its push path filter, so it did not emit a refreshed detailed artifact. Next narrow CI maintenance: include EAS5 source/test paths in that workflow and rerun the existing Cook/cantilever/cylinder evidence matrix. No new workflow or branch.
- EAS-VAL-02 remains active: after refreshing the locking artifact, build the independent local EAS5 matrix reference (Kuu, R, H, condensed K, energy, H spectrum/condition, raw symmetry and 3×3 integration vs 2×2 reporting samples). No solver default or Production activation.


- Dedicated corrected Q4 locking evidence completed: workflow 48450050894, artifact 16355548790, tested commit 4baeb60d2839e9f7eaa1b8848c7ff3fcdeafe447; one production evidence test PASS. Workflow path filter now includes `src/fem/q4-eas5*.ts`.
- Corrected locking results: Cook six-level midpoint displacement errors, standard/Pian/EAS5 respectively: 2 divisions 50.5714/11.8314/12.1669%; 4: 23.6396/3.9322/3.9537%; 8: 7.8660/1.1476/1.1490%; 16: 2.2274/0.3376/0.3377%; 24: 1.0457/0.1683/0.1683%; 30: 0.6898/0.1142/0.1143%.
- Corrected cantilever finest-mesh errors (standard/Pian/EAS5): L/H=5: 3.1196/0.6728/0.6728%; 10: 2.7809/0.2970/0.2970%; 20: 2.6316/0.1389/0.1389%; 50: 2.5479/0.0533/0.0533%. Timoshenko is an approximate 1D reference.
- Corrected Lamé cylinder at plane strain ν=0.499, inner/outer radial displacement errors: radial divisions 4: standard B-bar 0.6366/0.6356%, Pian 1.2474/1.2455%, EAS5 1.2509/1.2490%; 8: 0.1610/0.1607%, 0.3213/0.3209%, 0.3216/0.3211%; 16: 0.0404/0.0403%, 0.0810/0.0808%, 0.0810/0.0809%; 24: 0.0179/0.0179%, 0.0360/0.0360%, 0.0360/0.0360%. Standard Q4 B-bar is about twice as accurate for this near-incompressible fixture.
- At fine cylinder meshes, IC(0) failed positivity checks for Pian/EAS5 after diagonal-shift retries and the current solver fell back to Jacobi-PCG; residuals and equilibrium remained within the evidence thresholds. Record this for a separate solver workstream; no solver change made.
- Reports refreshed: `docs/q4-locking-alternative-formulations.md` (commit 5f74e03e8dcd7839487d263053bf497ce4fcb593), `docs/eas5-pian-sumihara-audit-fa.md` (commit a61ddff35290c6e6ccbe2adf4534ad2a867de6c3), and Cook/Q8 report updated earlier.
- **EAS-VAL-02 status:** engineering-shear mapping correction and 30-degree frame-invariance tests are implemented and passed; corrected Cook/Q8 and locking evidence are refreshed. The remaining active substep is the independent local EAS5 matrix reference (Kuu, R, H, condensed K, energy, H spectrum/condition, raw symmetry, and 3×3 integration vs 2×2 reporting samples). No solver default, auto policy, or Production activation changes.


- EAS-VAL-02 independent element-reference implementation committed on main: `180be78b2f3b82714613ae4bce57cf3ea6c8064e`. Added opt-in diagnostics to EAS5 element matrices only when `includeDiagnostics: true` (compatible (K_{uu}), raw condensed stiffness before symmetrization, pre-symmetry skew, and 3×3 stiffness/2×2 reporting quadrature metadata). Default production calls allocate no diagnostic matrices and preserve solver behavior.
- Added deterministic TypeScript reference export test for rectangle, skew and severely distorted convex Q4, both plane stress and plane strain; it emits local matrices and 2×2/3×3 state samples only when the workflow environment flag is set.
- Added independent NumPy implementation at `verification/eas5/verify_eas5_element_reference.py`. It compares (D,K_{uu},H,R), raw and condensed stiffness, pointwise strain/stress at both point sets, energy identity, H spectrum/condition, raw symmetry, and isolates standard-Q4 2×2 vs 3×3 quadrature. It is wired into the existing Q4 locking evidence workflow; no new workflow or branch.
- Pending runs on commit 180be78b2f3b82714613ae4bce57cf3ea6c8064e: general CI 48450859625, Q4 locking + independent EAS5 reference 48450859618, Cook/Q8 refresh 48450859670. Do not mark EAS-VAL-02 complete until the Python comparison artifact passes all six cases.


- First independent-reference attempt on commit 180be78b2f3b82714613ae4bce57cf3ea6c8064e did not execute the Python comparison: TypeScript validation found missing required node IDs and the test referenced `process` without Node typings; the locking workflow test also stopped because Q4 requires four distinct node IDs. This was fixture/test wiring, not a numerical mismatch.
- Fixed all four-node fixture identities and added a local Node-process type declaration in commit `9cd6f8023682298873da2e0f9d024fa95993ae6c`. New CI and Q4 locking/reference runs are pending; no solver numerical logic changed in this fix.


## 2026-12-10 — EAS-VAL-02 independent EAS5 reference result

- Latest verified code head before this state-register update: `e720bb9109e52ae18a20c35278e2dfd61166006b` (main). The only code change in this commit fixed the EAS5 reference fixture's required material identity (`id: "steel"`); no production solver formulation or defaults changed.
- **EAS-VAL-02 independent element-level reference: PASS for all six cases.** Q4 locking/evidence workflow [48506969015](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48506969015) completed successfully on the above code head; job `149015208794`. The TypeScript EAS5 reference export and independent NumPy comparison both passed. The six cases cover rectangle, skewed and severely distorted convex quadrilaterals, each in plane stress and plane strain. Compared quantities include D, Kuu, H, R, raw and condensed stiffness, pointwise strain/stress at 2×2 reporting and 3×3 stiffness points, energy identity, H spectrum/condition, raw symmetry and quadrature isolation. Artifact `16383682519` contains the evidence files.
- The same workflow's Q4 locking evidence matrix also passed and was uploaded in that artifact. Its interpretation remains limited to the reported Cook membrane, cantilever and Lamé-cylinder fixtures; the workflow explicitly makes no hourglass-stabilization claim. This is verification evidence, not experimental validation or a reason to promote EAS5 to Production.
- General CI [48506969019](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48506969019) completed **FAIL** on the same code head. TypeScript validation passed. Vitest: 116 files passed, 1 failed, 11 skipped; 804 tests passed, 1 failed, 11 skipped. The sole failure is the known paused-Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high`: expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list. Production bundle was skipped. Do not modify Sketch while paused; do not describe general CI as green.
- **EAS-VAL-02 is CLOSED for the six stated local element-reference cases.** The state-register update itself is documentation-only. EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline. No solver default, auto policy, registry or adapter change.
- **Next and only active workstream: EAS-VAL-03 — EAS5 multi-element distorted patch.** Add/verify a multi-element patch with controlled convex distortion and shared-node assembly; check affine patch behavior where applicable, internal-force consistency, equilibrium, energy and mesh quality against an independently assembled reference. Keep plane stress/strain scope explicit. Do not change solver defaults, quadrature or tolerances. Keep the Sketch failure separately recorded and paused.


### EAS-VAL-03 implementation handoff — 2026-12-10

- Added `src/fem/benchmarks/q4-eas5-multi-element-distorted-patch.test.ts` in commit `9303c6e5f068bc7a473b428d7dd32e07213a3462` on main.
- Fixture: four CCW Q4 elements on a 2×2 patch with a shared interior node shifted to (1.35, 0.65); outer boundary retains the 2×2 square. The same affine displacement field is prescribed on all nodes, leaving the shared center node as the free patch DOF.
- Checks for plane stress and plane strain: positive Gauss Jacobians, total area, affine strain/stress recovery at all 16 reporting points, zero shared-node internal force, global force/moment balance, assembly energy identity and agreement with the exact continuum affine-strain energy.
- **Status: IMPLEMENTED, NOT YET VERIFIED.** General CI [48507986076](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48507986076) on this commit: dependency install and TypeScript validation passed; unit/integration stage was still running at the last poll. Do not claim test PASS until this exact run completes and the test's result is inspected. If it fails, inspect the precise assertion; do not loosen tolerances or modify production solver behavior.


## 2026-12-10 — EAS-VAL-03 multi-element distorted patch verification

- Verified live `main` head: `4fe66355adf450505a376df2bd046944059c149b`.
- **EAS-VAL-03: DONE for the stated affine multi-element patch scope.** The 2×2 four-element Q4 patch has a shared interior node shifted to (1.35, 0.65), CCW connectivity and positive Jacobians. Both plane stress and plane strain were tested.
- Dedicated Q4 evidence workflow [48511429812](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48511429812) completed **SUCCESS**. The TypeScript reference exports and independent NumPy comparison passed; the Q4 locking evidence test also passed. Artifact [16386306388](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48511429812/artifacts/16386306388) contains the detailed evidence.
- The independent NumPy script re-evaluates each EAS5 element matrix, force, energy and pointwise stress/strain, then independently assembles the global matrix and internal force. All 14 checks passed for each formulation. Maximum relative differences were at floating-point roundoff: element stiffness about 1.6e-16; internal force about 1.7e-15; energy about 1.1e-14; reporting/stiffness Gauss fields below 9e-15; global stiffness about 1.1e-16. Shared-node equilibrium, global force/moment balance, positive Jacobians, total area and affine continuum energy checks all passed.
- Scope boundary: this is an affine prescribed-displacement patch test with independent NumPy element algebra and assembly. It is not a non-affine boundary-value solve, external commercial-solver comparison, experimental validation, or general qualification of EAS5.
- The same workflow refreshed the Cook, slender-cantilever and near-incompressible Lamé-cylinder evidence. On the finest Cook mesh, displacement errors were standard Q4 0.6898%, Pian–Sumihara 0.1142469%, EAS5 0.1142531%. On the finest cantilever meshes, EAS5 and Pian–Sumihara were nearly coincident for L/H 5, 10, 20 and 50; this does not establish a general EAS5 advantage. In the ν=0.499 Lamé-cylinder study at 24 radial divisions, standard Q4 B-bar errors were about 0.01795% (inner/outer displacement) versus about 0.0360% for Pian–Sumihara and EAS5. These are fixture-specific benchmark comparisons; the Timoshenko cantilever reference is approximate.
- In the finer near-incompressible cylinder cases, automatic IC(0) preconditioning failed its positivity checks for Pian–Sumihara/EAS5 and the solver fell back to Jacobi-PCG. Residual and equilibrium gates passed. Record this as a separate solver/preconditioner issue; no solver change was made.
- General CI [48511429602](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48511429602) completed **FAIL** on the same head: TypeScript validation passed; 118 test files passed, 1 failed, 11 skipped; 808 tests passed, 1 failed, 11 skipped. The sole failure remains the paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list). Production bundle was skipped. Do not modify the paused Sketch workstream as part of EAS5.
- No production solver logic, default formulation, tolerances, solver selection policy, or registry was changed. EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline.
- **EAS-VAL-03 is closed for its defined affine patch scope. Next single ACTIVE workstream: EAS-VAL-04 — non-affine distorted multi-element boundary-value verification.** Build a small, well-posed loaded patch with supports and non-affine response; compare the independently assembled NumPy solution (displacements, reactions, energy and selected Gauss fields) against the TypeScript EAS5 result in plane stress and plane strain. Keep this verification-only: no solver defaults, quadrature, tolerances or Production promotion changes. Preserve the Sketch failure as a separate paused issue.


## 2026-12-10 — EAS-VAL-04 non-affine distorted boundary-value verification

- Latest code head before this state-register update: `e3b20c7ee710291d667176dbfa45104c44869828`.
- Added `src/fem/benchmarks/q4-eas5-nonaffine-boundary-value.test.ts` and independent verifier `verification/eas5/verify_eas5_nonaffine_boundary_value.py`; wired both into the existing `.github/workflows/q4-locking-evidence.yml`. No new workflow or branch.
- Fixture: four CCW Q4 EAS5 elements on a 2×2 patch; interior node n5=(1.35,0.65); E=210 GPa, nu=0.3, thickness 0.02 m. Left edge nodes n1/n4/n7 fixed in both translations. Right-edge nodal loads: n3=(1500,-12000) N, n6=(-500,-18000) N, n9=(2000,-9000) N. Six fixed and twelve free DOFs; total external resultant (3000,-39000) N.
- TypeScript generated the assembled EAS5 global stiffness, solved the reduced system and recovered nodal reactions, energy and 2×2 Gauss fields. The independent NumPy implementation rebuilt each EAS5 element matrix, assembled and solved the constrained global system independently, and compared the full requested outputs.
- **EAS-VAL-04: DONE / VERIFIED for this four-element non-affine fixture, both Plane Stress and Plane Strain.** The TypeScript targeted tests passed (3 files, 5 tests); the independent NumPy verification passed all 11 criteria for each formulation.
- Plane Stress maximum relative differences: global stiffness 1.1943e-16; displacement 8.4682e-16; reactions 1.6344e-15; energy 5.8077e-16; Gauss stress/strain fields 1.8666e-11. Strain energy 1.14698215885 J.
- Plane Strain maximum relative differences: global stiffness 9.8290e-17; displacement 5.2595e-16; reactions 1.0813e-15; energy 1.0485e-15; Gauss stress/strain fields 7.0216e-12. Strain energy 1.05889210885 J.
- Minimum Gauss Jacobian 0.11198185. Relative free-DOF residuals were 2.36e-15 and 2.17e-15; force-balance residuals 4.17e-16 and 6.57e-16; moment-balance residuals 3.38e-16 and 8.46e-16. Non-affine strain ranges were nonzero and explicitly checked.
- Dedicated Q4 locking/EAS5 workflow [48513645964](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48513645964) completed **SUCCESS**; artifact [16386712844](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48513645964/artifacts/16386712844). The same run refreshed the existing Q4 locking evidence.
- First attempt [48513507290](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48513507290) stopped only when Python attempted to JSON-serialize NumPy boolean check values. The checks are now explicitly normalized to Python bool; no numerical criterion was changed. The corrected run above passed.
- General CI [48513645906](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48513645906) completed **FAIL**: TypeScript validation passed; 119 test files passed, 1 failed, 11 skipped; 810 tests passed, 1 failed, 11 skipped. The sole failure remains the paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list). Production bundle was skipped. Do not change Sketch in this workstream.
- Report: `docs/eas5-nonaffine-boundary-value-fa.md`.
- No Production solver logic, formula, quadrature, tolerance, default, solver selection policy, or registry was changed. EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline. This is independent numerical Verification, not experimental Validation or general EAS5 qualification.
- **EAS-VAL-04 is closed for the stated fixture. Next and only active workstream: EAS-VAL-05 — mesh refinement and independent 2D reference for the non-affine problem.** Repeat the loaded boundary-value fixture across matched regular/distorted mesh levels; compare EAS5 and standard Q4 against an independent 2D reference (OpenSeesPy/FourNodeQuad) using predeclared QoIs, compatible loads/supports, energy and convergence. Keep it verification-only; no Production promotion or default changes.


## 2026-12-10 — EAS-VAL-05 mesh convergence and OpenSeesPy cross-engine verification

- EAS-VAL-05 fixture: linear-elastic Plane Stress cantilever, L=2 m, H=1 m, thickness=0.02 m, E=210 GPa, nu=0.3; left edge fully clamped; consistent nodal equivalent of a uniform downward right-edge load, total -39,000 N.
- Meshes: regular and smoothly distorted coordinate mappings; four levels 4×2, 8×4, 16×8 and 32×16. Eight models total; each solved in TypeScript with standard Q4 and EAS5. The 32×16 case has 561 nodes / 1,122 nodal DOFs and uses the existing sparse-direct Q4 solver; no solver capacity or production limit was changed.
- Independent reference: OpenSeesPy 3.8.0.0, FourNodeQuad, ElasticIsotropic, PlaneStress. Same node coordinates, CCW connectivity, thickness, prescribed supports and nodal load vectors. The reference reports all nodal displacements, support reactions, strain energy, force balance and moment balance.
- Dedicated workflow [48517116368](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48517116368) completed **SUCCESS**; artifact [16390591422](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48517116368/artifacts/16390591422). Its TypeScript + OpenSeesPy comparison step passed all 8 models and all defined gates.
- Standard Q4 TypeScript vs OpenSeesPy maximum relative errors across all 8 models: nodal displacement L2 2.83e-13; support reactions L2 3.19e-13; strain energy 2.67e-13.
- EAS5 vs same-mesh OpenSeesPy nodal displacement L2 relative differences:
  - regular 4×2 / 8×4 / 16×8 / 32×16: 10.342%, 2.771%, 0.736%, 0.198%.
  - distorted 4×2 / 8×4 / 16×8 / 32×16: 11.685%, 3.209%, 0.853%, 0.228%.
- EAS5 energy relative differences to same-mesh OpenSeesPy:
  - regular: 10.268%, 2.759%, 0.7346%, 0.1976%.
  - distorted: 11.614%, 3.204%, 0.8534%, 0.2279%.
- EAS5 self-convergence against its own 32×16 solution was monotonic over the four tested levels. Tip displacement relative differences: regular 3.765% → 1.213% → 0.299% → 0; distorted 3.031% → 0.966% → 0.244% → 0. Energy relative differences: regular 4.197% → 1.362% → 0.337% → 0; distorted 3.481% → 1.101% → 0.279% → 0.
- Finest OpenSeesPy reference tip displacement / energy: regular -3.4897090e-4 m / 6.8402505 J; distorted -3.4893260e-4 m / 6.8395976 J. Finest EAS5: regular -3.4963543e-4 m / 6.8537699 J; distorted -3.4970255e-4 m / 6.8551869 J.
- Interpretation is fixture-specific: EAS5 was closer to the finest OpenSees reference than standard Q4 on the coarser meshes in this cantilever, and its own QoIs converged monotonically in the tested sequence. At 32×16 EAS5 remains about 0.19–0.22% from the OpenSees/Q4 reference. This does not establish universal superiority or exact equivalence.
- Scope boundary: Plane Stress only; no Gauss-point stress/strain field comparison in EAS-VAL-05; 32×16 OpenSeesPy result is a numerical fine-mesh reference, not a closed-form analytical solution.
- Report: `docs/eas5-mesh-convergence-opensees-fa.md`.
- Supplemental workflow [48517623508](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48517623508) completed **SUCCESS**; artifact [16390337063](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48517623508/artifacts/16390337063) includes same-formulation self-convergence fields in JSON/CSV. It reproduced all 8 models and the defined gates.
- General CI [48517624124](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48517624124) completed **FAIL**: TypeScript validation passed; 120 test files passed, 1 failed, 11 skipped; 818 tests passed, 1 failed, 11 skipped. The sole failure is the paused Sketch test `src/sketch/schema.test.ts > requires explicit review even when recognition confidence is high` (expected `ENTITY_REVIEW_REQUIRED`, received an empty issue list). Production bundle was skipped. Do not modify the paused Sketch path in EAS5 work.
- **EAS-VAL-05: DONE / VERIFIED** for the eight stated Plane Stress mesh cases on the successful dedicated run above. No Production solver logic, formula, quadrature, tolerance, default, solver selection policy, capacity limit or registry was changed. EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline.
- **EAS-VAL-06: DONE / VERIFIED** for the defined eight-model Plane Stress scope. Dedicated run `48519998636` succeeded (artifact `16391649058`); standard Q4 passed the predeclared stress/strain field gate in all eight models, while EAS5 field differences and componentwise trends were recorded in `docs/eas5-gauss-point-field-comparison-fa.md`. No Production changes or EAS5 promotion.
- **EAS-VAL-06: DONE / VERIFIED** for its defined eight-model Plane Stress scope. Dedicated run `48519998636` succeeded (artifact `16391649058`); standard Q4 passed the predeclared stress/strain field gate in all eight models, while EAS5 field differences and componentwise trends were recorded in `docs/eas5-gauss-point-field-comparison-fa.md`.
- **EAS-VAL-07: CLOSED — NOT PASSED** under its predeclared pointwise normalized-component gate. Dedicated run `48524239164`, artifact `16394286489`; all 13 TypeScript tests passed, but the strict NumPy field gate failed at max normalized error `4.998651170762258e-8` versus `1e-9`. The worst point is `distorted-32x16 / Q498 / (0,0) / sigma_yy`, where the absolute TS−NumPy difference is only `4.99865e-8 Pa`. Aggregate L2 field differences remain around 1e-13. An 80-digit mpmath spot check on two near-zero sigma_yy points found well-conditioned H matrices (condition numbers 4.218 and 3.054) and differing double-precision rounding paths; this is evidence consistent with roundoff, not proof for every point. Full report: `docs/eas5-gauss9-field-verification-fa.md`. No acceptance tolerance or Production solver code changed.
- **EAS-VAL-08: CLOSED — interpretive audit completed; no gate or solver change.** The 80-digit checks at Q498 and Q277, together with all-point aggregate L2 metrics, show that the strict pointwise failure is dominated by tiny near-zero sigma_yy differences consistent with double-precision operation-order roundoff; this is limited to the inspected points. Recommendation: preserve the EAS-VAL-07 FAIL, and report pointwise gate, aggregate per-component L2 and maximum absolute near-zero differences side by side. Full report: `docs/eas5-gauss9-precision-audit-fa.md`.
- **No new ACTIVE workstream is assigned.** Any next acceptance-criterion research or change requires the user's explicit priority decision; no tolerance, formula, quadrature, solver or Production change is authorized by EAS-VAL-08.


- 2026-12-10: By the user's explicit continuation/priority decision, EAS-VAL-06 became the sole ACTIVE workstream. RUST-EXT-04 was moved to QUEUED / PAUSED without discarding its unresolved CalculiX findings. EAS-VAL-05 evidence was rechecked: workflow 48517116368 and supplemental 48517623508 succeeded; general CI 48517624124 failed only at the separate paused Sketch test. EAS-VAL-06 acceptance criteria and direct OpenSeesPy Gauss-point extraction were predeclared in the EAS roadmap. No production solver code or defaults changed.


- 2026-12-10: EAS-VAL-06 closed for its defined scope after dedicated workflow 48519998636 succeeded. Eight Plane Stress models and 5440 reporting points were processed; standard Q4 maximum relative-L2 errors were 2.762e-13 (stress) and 2.905e-13 (strain). EAS5 differences were reported without equality gating; all six componentwise errors decreased over the tested mesh sequence, while sigma_yy remained 24.4–26.2% different on the finest meshes. Report: docs/eas5-gauss-point-field-comparison-fa.md; artifact 16391649058. No Production solver code/default/tolerance changed. Correction: RUST-EXT-04 had already been CLOSED by the earlier OpenSeesPy 2D reference run; EAS-VAL-06 completion did not reactivate it, and no new active workstream was assigned at that point.


- 2026-12-10 correction: RUST-EXT-04 had already been CLOSED by the OpenSeesPy 2D cantilever reference run 48445956729 (264/264 PASS) before the EAS-VAL sequence. The temporary EAS-VAL-06 priority pause did not reopen RUST-EXT-04. EAS-VAL-06 is DONE / VERIFIED; the 3×3 EAS5 stiffness-point field output was initially recorded as a candidate follow-up.

- 2026-12-10: By the user's explicit continuation decision, **EAS-VAL-07** is now the sole ACTIVE workstream. Scope is verification-only: independently reproduce EAS5 enhanced strain/stress at all nine 3×3 stiffness quadrature points for every element in the same eight Plane Stress cantilever meshes from EAS-VAL-06, plus independently check the existing four 2×2 reporting points. OpenSeesPy FourNodeQuad does not provide nine matching material points; do not compare mismatched locations or claim a direct 3×3 OpenSees cross-check. Use the independent NumPy EAS5 formulation reference, predeclared per-component normalized field error <=1e-9 (stress floor 1 Pa; strain floor 1e-12), positive finite Jacobians and finite fields. Preserve raw JSON/CSV values and signed differences. No production solver, formulation, quadrature, tolerance, default or solver path changes.


- 2026-12-10: EAS-VAL-07 completed as a documented **NOT PASSED** verification, not a green qualification. The dedicated workflow extracted 12,240 3×3 stiffness-point fields plus 5,440 recovered and 5,440 direct 2×2 fields over 1,360 elements. The strict 1e-9 per-component gate failed at max 4.998651e-8, dominated by near-zero sigma_yy; aggregate L2 errors were about 1e-13. The 80-digit spot diagnostic at Q498 and Q277 found H condition numbers 4.218 and 3.054 and showed different TS/NumPy rounding paths. Report: docs/eas5-gauss9-field-verification-fa.md; artifact 16394286489. No tolerance, solver formula or Production path changed. EAS-VAL-08 was subsequently completed as a documentation-only precision/scale audit; no new ACTIVE workstream is assigned.


- 2026-12-10: EAS-VAL-08 precision/scale audit completed as documentation only. 80-digit spot checks at Q498 and Q277 and all-point L2 metrics support roundoff/cancellation as the explanation for the two inspected near-zero sigma_yy discrepancies; no gate, tolerance, solver formula or Production path changed. Report: docs/eas5-gauss9-precision-audit-fa.md. EAS-VAL-07 remains CLOSED / NOT PASSED. No new ACTIVE workstream is assigned pending the user's next priority decision.

- General CI 48524239196 completed FAILURE for the pre-existing unrelated Sketch test `requires explicit review even when recognition confidence is high`: 120 test files passed, 1 failed, 11 skipped; 818 tests passed, 1 failed, 11 skipped. TypeScript validation passed; EAS5 mesh convergence test passed all 8 cases; Production bundle was skipped after the Sketch failure. This does not change the EAS-VAL-07 numeric gate result.


## 2026-12-10 — EAS-VAL-09 reprioritized after review of the original EAS-VAL-07 investigation

- Live `main` immediately before this state update: `fc9f098e896ae9515300c0fcbbab07e1355e4b08`. This was a documentation-only revision of `docs/verification/EAS-VAL-09.md`; no solver or production source changed.
- The user explicitly requested a fresh review of the original conversation **«در مورد 07 دقیق تحقیق کن و بهترین پیشنهاد رو بده»**, with special attention to recommendation 5. The adopted reporting strategy is to show absolute error in physical units, the unchanged legacy pointwise normalized error, cancellation-aware stress error, per-component aggregate L2 error, severe-cancellation points, and 80-digit critical-point comparisons side by side.
- Reconfirmed EAS-VAL-07 source report: `docs/eas5-gauss9-field-verification-fa.md`; immutable workflow `48524239164`, artifact `16394286489`. EAS-VAL-07 remains **CLOSED — NOT PASSED**. Its original pointwise limit `1e-9`, stress floor `1 Pa`, and strain floor `1e-12` are frozen. The worst historical point remains `distorted-32x16 / Q498 / (0,0) / sigma_yy`, with TS−NumPy absolute difference `4.998651170762258e-8 Pa`. The pointwise strain comparison passed; reported maximum normalized strain error was about `6.96e-10`. Aggregate relative-L2 errors over the 3×3 set were about `1.09e-13` for `sigma_yy` and similarly small for the other components.
- Q498 cancellation evidence: `sigma_yy ≈ 0.8575 Pa` is the residual of constitutive contributions approximately `+3.28484284 MPa` and `−3.28484198 MPa`. The 80-digit value is `0.857485691476494 Pa`; TypeScript gives `0.8574856691993773 Pa`, and NumPy double gives `0.8574856192128656 Pa`. This supports operation-order roundoff/cancellation at this point, not a blanket explanation for every point.
- Q277 remains the second 80-digit diagnostic point. The 80-digit `sigma_yy` is `−237.090686670035 Pa`; H condition estimates at Q498 and Q277 were 4.218 and 3.054, respectively. These two checks do not support H ill-conditioning at the inspected points. EAS-VAL-08 remains a closed interpretive audit, not a new acceptance gate.
- **EAS-VAL-09 is now the sole ACTIVE workstream**, narrowly scoped to reanalyse the existing immutable EAS-VAL-07 artifact; it is not a new solver run. Required per-point outputs: signed/absolute Pa error; unchanged legacy pointwise metric; constitutive contribution scale `S_i = sum_j |D_ij epsilon_ref,j|`; proposed cancellation-aware diagnostic `e*_sigma_i = |Delta sigma_i| / S_i`; cancellation factor `kappa_i = S_i / |sigma_ref,i|`; and per-component L2 metrics, keeping 3×3, recovered 2×2 and direct 2×2 populations separate. Preserve the existing 80-digit Q498/Q277 checks and select any further spot checks by a predeclared cancellation-severity rule.
- The proposed `e*_sigma <= 1e-9` is a separate diagnostic threshold to verify against raw artifact values and component conventions; it does **not** replace or relax the legacy EAS-VAL-07 gate. The constitutive residual `Delta sigma − D Delta epsilon` must be recomputed from raw values and reported independently; it cannot replace field-error metrics.
- Execution order: fetch/hash the original artifact; verify schema, units, point mapping, D matrix and engineering-shear ordering; write a standalone post-processing script; generate JSON/CSV and a Persian report; independently review all outliers. Do not rerun EAS5 or change formula, quadrature, solver, production tolerances, defaults or auto-selection as part of this workstream.
- The revised protocol is `docs/verification/EAS-VAL-09.md`. **Status: protocol refined and committed; artifact re-analysis NOT YET EXECUTED.** No new workflow run or numerical PASS is claimed.
- EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline. The unrelated paused Sketch CI failure remains separate. Continue on `main` only; no branches.

## 2026-12-10 — EAS5 research review and cross-conversation execution roadmap

**Purpose:** Keep every Civil conversation aligned on the same EAS5 investigation, current position, decisions, and next action. This section supplements (does not supersede) the detailed EAS-VAL-07/08/09 records above.

### Current position — single source of truth

- **Only ACTIVE workstream: EAS-VAL-09 — cancellation-aware re-analysis of the immutable EAS-VAL-07 artifact.**
- EAS-VAL-09 protocol is documented in `docs/verification/EAS-VAL-09.md`; its post-processing has **not yet been executed**. The next concrete action is to fetch and hash artifact `16394286489`, inspect its raw schema and conventions, and implement the standalone analysis described there.
- **EAS-VAL-07 remains CLOSED — NOT PASSED.** Its historical pointwise threshold (1e-9), stress floor (1 Pa), strain floor (1e-12), raw results, and workflow/artifact are immutable evidence. Do not relabel it PASS or tune its gate after seeing the result.
- **EAS-VAL-08 remains CLOSED** as an interpretive precision/scale audit.
- EAS5 remains experimental / opt-in. Standard Q4 remains the Production baseline.
- No solver code, EAS5 formulation, quadrature, production tolerance, solver default, or automatic element selection is authorized to change under the current workstream.
- Continue on `main` only. Do not create branches.

### Research review completed — what it establishes and what it does not

A literature/product-documentation review was performed in the conversation about EAS-VAL-07. It is a research synthesis, not a new numerical validation run and not a qualification certificate for Civil EAS5.

1. **Foundational EAS theory:** Simo & Rifai (1990), “A class of mixed assumed strain methods and the method of incompatible modes,” DOI `10.1002/nme.1620290802`. Key implication: EAS correctness depends on the assumed enhanced modes, compatibility/orthogonality structure, mapping, and elimination of internal parameters—not merely on adding internal strain modes.
2. **Stability and locking:** Braess (1998), “Enhanced assumed strain elements and locking in membrane problems.” Key implication: evaluate stability and locking behavior separately from agreement between two implementations.
3. **Mesh distortion:** Pfefferkorn & Betsch (2021), “Mesh distortion insensitive and locking-free Petrov–Galerkin low-order EAS elements for linear elasticity.” Key implication: mesh-distortion sensitivity and Patch Test behavior are known formulation-level concerns; do not infer robustness from regular meshes alone.
4. **Commercial implementation context:** Abaqus incompatible-mode elements (e.g. CPS4I/CPE4I) and ANSYS PLANE182 Enhanced Strain options demonstrate established use of internal/enhanced modes. Their internal formulations and mode counts are not assumed identical to Civil EAS5. Use them as mechanical-response benchmarks, not as direct algebraic equivalence references.
5. **Numerical-analysis interpretation:** Q498 is consistent with cancellation and double-precision operation-order effects in the inspected data. The two 80-digit spot checks and moderate H condition estimates are limited evidence; they do not prove that every historical outlier has the same cause or establish correctness of the complete EAS5 formulation.

### Ordered roadmap — preserve this sequence

**Step 1 — EAS-VAL-09: artifact-first numerical re-analysis (CLOSED — analysis and internal independent cross-check complete).**
- Fetch and hash the exact immutable EAS-VAL-07 artifact `16394286489`; verify provenance and raw JSON/CSV schema.
- Completed: confirmed units, point coordinates, component ordering, engineering-shear convention, Plane Stress matrix D and reference-strain convention.
- Completed: reproduced the historical pointwise metric and preserved its NOT PASSED outcome.
- Completed: generated signed/absolute stress errors, legacy normalized errors, constitutive scales, cancellation-aware errors, cancellation factors and componentwise L2 metrics.
- Completed: retained 3x3 stiffness, recovered/reporting 2x2 and direct 2x2 populations separately.
- Completed: recomputed `Delta sigma - D Delta epsilon`; evaluated 80-digit references for all historical failures and selected cancellation-sensitive points, with 100-digit repeats for selected cases.
- Delivered provenance/hashes, all-point CSV, JSON summary, high-precision records and Persian report. No solver rerun was performed.
- Verified on the raw data as a diagnostic only: all `e*` values are below `1e-9`; this does not replace the historical EAS-VAL-07 gate.

**Step 2 — independent mathematical audit of EAS5 (ACTIVE).**
- Trace the actual Civil implementation and independently derive/check enhanced-mode functions, natural-to-physical mapping, Jacobian, G, H, R, internal-parameter solve/static condensation, and signs/orderings.
- Check H symmetry, eigen/singular-value behavior, conditioning, solve backward error/residual, and finite positive Jacobians across the stated element population.
- Check the orthogonality/consistency conditions required by the specific EAS formulation and perform independent constant-strain/constant-stress Patch Tests on regular and distorted elements.
- Do not assume conclusions from another EAS5 variant apply to Civil's exact five-mode formulation.

**Step 3 — mechanical performance and mesh robustness (QUEUED).**
- Run separately defined tests for constant-field patch behavior, bending/shear-locking response, Cook's membrane, regular/parallelogram/trapezoidal or smoothly distorted meshes, and mesh-refinement convergence.
- Add near-incompressible/volumetric-locking tests only where the chosen plane-stress/plane-strain formulation and constitutive assumptions make them mathematically applicable.
- Predeclare quantities of interest, reference solutions, mesh families, and acceptance criteria before execution.

**Step 4 — independent commercial/reference comparison (QUEUED).**
- Compare matched mechanical outputs with Abaqus CPS4I and ANSYS PLANE182 Enhanced Strain where available, with identical geometry, material, thickness, loads, supports, and compatible output locations.
- Use higher-order elements (e.g. CPS8R) or a refined independent reference as additional context, not as an unquestioned exact solution.
- Compare displacements, reactions, energy, and compatible stress/strain fields. Do not demand equality of proprietary internal modes or internal parameters.
- Existing OpenSeesPy FourNodeQuad evidence is a standard four-node Q4 reference, not a direct EAS5 implementation or a matching nine-point 3x3 EAS reference.

**Step 5 — qualification decision (QUEUED; only after evidence review).**
- Decide whether EAS5 has a defensible, bounded use case and whether any further implementation work is justified.
- Keep verification, validation, and production qualification claims distinct.
- Production promotion or changes to defaults/automatic selection require explicit evidence and a separate recorded decision; no such promotion is currently approved.

### Cross-conversation handoff rules

- At the start of every Civil continuation, read the live `main:PROJECT_STATE.md` and use this section as the navigation map.
- Do not restart completed EAS-VAL-07 or EAS-VAL-08 work; consult their reports and immutable artifact instead.
- Do not skip EAS-VAL-09 and jump directly to solver rewrites or commercial comparison.
- When EAS-VAL-09 is completed, update this register with its commit, artifact hashes, outputs, independent review, and explicit status; then move exactly one next workstream to ACTIVE.
- Record new literature as research context and distinguish it from Civil-generated test evidence.
- Keep the unrelated paused Sketch CI failure separate from all EAS5 conclusions.

**Current handoff sentence:** EAS-VAL-09 artifact-first numerical post-processing is complete over all 23,120 point records. The next task is independent review of its method, outputs and interpretation; only after that review should the mathematical EAS5 audit begin. EAS-VAL-07 remains NOT PASSED and no Production solver change was made.

## 2026-12-10 — EAS-VAL-09 numerical re-analysis completed; independent review pending

**Current position:** EAS-VAL-09 is CLOSED — ANALYSIS COMPLETE after independent internal output consistency review. The sole ACTIVE workstream is Step 2: independent mathematical audit of EAS5.

### Source provenance verified

- Repository: \`kalaghkocholo/-Civil-Engineering-Solver\`, branch \`main\`.
- Dedicated run: \`48524239164\` — [GitHub Actions run](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48524239164).
- Artifact ID: \`16394286489\`; its generic artifact name is \`q4-locking-evidence-...\`, but run metadata title and ZIP contents identify the EAS5 Gauss9 evidence.
- Artifact ZIP SHA-256: \`6a0de5e8b1c5ebf26714f7ea7ff51e2cb9ba01aa093487870ba0ae1174672c00\`.
- Source commit: \`0eedb91b728f23e0992895af8e70b656391db6b9\`.
- Input evidence files and their SHA-256 hashes are recorded in \`docs/verification/EAS-VAL-09-results-fa.md\`.

### Numerical re-analysis results

- Eight Plane Stress models; 1,360 elements; 12,240 actual 3x3 stiffness points; 5,440 recovered/reporting 2x2 points; 5,440 direct 2x2 points; 23,120 point records total.
- All eight cases use E=210 GPa, nu=0.3, thickness 0.02 m. Plane-stress D and engineering-shear ordering were verified against the committed NumPy reference implementation.
- Historical gate was reproduced exactly: max normalized error \`4.998651170762258e-8\`, at \`distorted-32x16 / Q498 / (0,0) / sigma_yy\`.
- Historical failure population: 26 3x3 sigma_yy records, one recovered 2x2 sigma_yy record and one direct 2x2 sigma_yy record. All strain components and other reported stress components passed.
- **EAS-VAL-07 remains CLOSED — NOT PASSED.** No historical threshold or floor changed.
- Maximum cancellation-aware diagnostic \`e* = |Delta sigma_i| / sum_j |D_ij epsilon_ref,j|\` across all points and in-plane stress components is \`2.1908011320996213e-11\`; zero records exceed the proposed diagnostic threshold \`1e-9\`. This is not a replacement acceptance gate.
- At Q498: \`S_y ≈ 6.5696848226 MPa\`, \`kappa_y ≈ 7.661568e6\`, \`e*_y ≈ 7.608662e-15\`.
- Constitutive consistency residual: max absolute infinity norm \`4.824881500207725e-9 Pa\`; max scaled infinity residual \`3.063551892581798e-16\`.
- High precision: 80-digit recomputation for 43 selected points, including all 28 historical gate failures; 100-digit repeats for nine selected points, stable to stored output precision.
- These results strongly support cancellation/roundoff as the dominant explanation for the observed TS–NumPy discrepancies. They do **not** prove the mathematical correctness or mechanical accuracy of the full EAS5 formulation.

### Deliverables

- Full Persian report: \`docs/verification/EAS-VAL-09-results-fa.md\`.
- Protocol and status: \`docs/verification/EAS-VAL-09.md\`.
- Downloadable all-point CSV, JSON summary and high-precision JSON were generated in the execution conversation. Their SHA-256 hashes are recorded in the report.
- No EAS5 solver rerun; no solver, formulation, quadrature, tolerance, default, automatic selection or Production code change.

### Updated ordered handoff

1. **ACTIVE — independent review of EAS-VAL-09:** inspect the re-analysis method, exact historical metric reproduction, denominator/engineering-shear conventions, all-point CSV/JSON, 80/100-digit selection and report. Record review findings and any corrections without changing historical EAS-VAL-07.
2. **QUEUED — independent mathematical EAS5 audit:** after Step 1 review, inspect enhanced modes, mapping/Jacobian, G/H/R, internal solve/static condensation, orthogonality and independent Patch Tests.
3. **QUEUED — mechanical and mesh robustness tests.**
4. **QUEUED — matched independent/commercial reference comparison.**
5. **QUEUED — qualification decision.**

**Current handoff sentence:** The original EAS-VAL-07 artifact is verified and has been re-analysed over all 23,120 point records. Cancellation-aware metrics and 80/100-digit spot checks are complete; the historical gate remains NOT PASSED. We are waiting only for an independent review of the EAS-VAL-09 outputs before beginning the mathematical EAS5 audit. Continue on \`main\` only; EAS5 stays experimental/opt-in and standard Q4 stays Production baseline.


### Independent output consistency check — PASS (formal peer review pending)

A second calculation path re-read the final CSV and independently recomputed the counts, historical maximum, component absolute/L2 errors, cancellation-aware maxima and constitutive residual. All matched the JSON summary exactly: 23,120 rows split 12,240/5,440/5,440; historical max 4.998651170762258e-8; max e* 2.1908011320996213e-11 with zero diagnostic exceedances; max scaled material residual 3.063551892581798e-16. The 43-point high-precision set includes all 28 historical failures, and nine 100-digit repeats match the 80-digit results at stored output precision.

This independent internal recomputation from the exported CSV satisfies the reproducibility review requirement for EAS-VAL-09. EAS-VAL-09 is CLOSED — ANALYSIS COMPLETE; the mathematical EAS5 audit is now ACTIVE.

## 2026-12-10 — EAS-VAL-09 CLOSED; EAS5 mathematical audit ACTIVE

**Status transition:** EAS-VAL-09 is CLOSED — ANALYSIS COMPLETE after provenance, all-point re-analysis, high-precision checks and independent CSV recomputation. EAS-VAL-07 remains CLOSED — NOT PASSED. The next and sole ACTIVE workstream is Step 2: independent mathematical audit of EAS5.

### Step 2 findings recorded so far

- The EAS5 code at the EAS-VAL-07 source commit \`0eedb91b728f23e0992895af8e70b656391db6b9\` is byte-for-byte identical to current main's \`src/fem/q4-eas5.ts\`; the run therefore used the corrected engineering-shear transformation.
- The five-mode interpolation matches DIANA Theory Manual EAS5 Eq. 12.33. The center-Jacobian tensor mapping matches Eq. 12.37 when converted to engineering-shear Voigt form. The 3x3 stiffness rule is consistent with DIANA's warning that 2x2 is insufficient for exact EAS5 integration.
- The condensed stiffness structure matches \`Kuu - Rᵀ H⁻¹ R\`, with internal parameters \`alpha = -H⁻¹ R u\`. The implementation solves systems rather than explicitly inverting H.
- Independent reconstruction over all 1,360 EAS-VAL-07 mesh elements found H positive definite throughout; cond₂(H) ranged from 2.857 to 4.2495, minimum Cholesky pivot ratio was 0.26188, maximum H skew was 9.69e-17, and maximum raw-K skew was 2.91e-16.
- Across those 1,360 reconstructed elements, orthogonality residual max was 1.84e-16; relative internal solve residual max was 1.03e-16; corner Jacobians were positive; three rigid modes and five positive deformational modes were present.
- Independent 30-degree frame-covariance check over the same 1,360 elements had maximum relative error 6.67e-15. The affine patch internal-force relative error max was 7.35e-15.
- The six-case TypeScript/NumPy element-level reference artifact (rectangle, skew, severe convex; plane stress and plane strain) passed. Maximum relative errors: H 2.20e-16, R 3.90e-16, raw stiffness 5.56e-16, condensed stiffness 2.92e-16; max 3x3 sample error 8.41e-12.

### Open mathematical/engineering issues — do not change solver yet

1. **Quadrature sensitivity:** 3x3 vs 16x16 over the 1,360 actual mesh elements gave max relative condensed-K difference 6.09e-8. However, the severely distorted convex single-element fixture showed 3x3 vs 20x20 condensed-K difference 1.562e-3 (0.1562%); 5x5 reduced this to 2.888e-5 and 8x8 to 1.170e-7. Define a predeclared distortion domain and quadrature-convergence criterion before considering any quadrature change.
2. **H conditioning vs aspect ratio:** synthetic rectangles showed cond₂(H) ≈ 1e4 at AR=10, 1e8 at AR=100 and 1e12 at AR=1000; the current 1e-13 Cholesky pivot guard only rejects around AR=2000 in that sweep. This is not the geometry range of the current EAS-VAL-07 mesh. Add an EAS5-specific condition estimate and define warning/stop policy before changing solver behavior.
3. **Near-incompressible plane strain:** at nu=0.499, the 1,360 current mesh geometries had reconstructed max cond₂(H) about 714; the separate severely distorted reference geometry reached about 101,028. The recorded Lamé-cylinder benchmark shows standard Q4 B-bar more accurate than EAS5 in that regime. Keep the advisor's conservative standard selection and EAS5 opt-in.
4. **Output semantics:** stiffness uses 3x3 points while the returned reporting field uses 2x2 points. Preserve this distinction in UI, reports and any future export contract.
5. The current evidence remains small-strain linear elasticity; nonlinear, contact and large-deformation stability are not established.

Full report: \`docs/verification/EAS5-mathematical-audit-progress-fa.md\`.

**Next action:** continue Step 2 by predeclaring quadrature and conditioning acceptance criteria, then add non-production verification experiments only. No solver code, quadrature, tolerance, default or Production selection change is approved.


## 0. Cross-conversation handoff protocol

This protocol applies to every Civil-related ChatGPT conversation/page. This repository file on the live `main` branch is the canonical project handoff; do not rely on a stale conversation summary when it conflicts with GitHub.

When the user says **«گام بعدی»**, **«ادامه بده»**, or asks where the project stands:
1. Read this file from the current `main` branch first.
2. Verify the live `main` HEAD and inspect the latest relevant CI/workflow/artifact evidence before claiming that a task passed, failed, or closed.
3. Report briefly: current active step, completed/closed steps, unresolved blockers or acceptance gaps, and the single next action.
4. Continue only the single workstream marked ACTIVE. Do not silently jump to a queued item.
5. If new work changes status, evidence, or next action, update this file and the relevant detailed report on `main` before ending the work session.
6. Keep all work on `main`; never create a branch unless the user explicitly changes this rule.

**Current handoff (2026-12-10):** Step 2 — independent mathematical audit of EAS5 is ACTIVE. EAS-VAL-09 is CLOSED — ANALYSIS COMPLETE; EAS-VAL-07 remains CLOSED — NOT PASSED. The next action is to predeclare quadrature-convergence and EAS5 internal-matrix conditioning acceptance criteria, then run non-production verification studies. No solver code, quadrature, tolerance, default, or Production selection change is approved. EAS5 remains experimental/opt-in; standard Q4 remains the Production baseline. See `docs/verification/EAS5-mathematical-audit-progress-fa.md` for the detailed evidence and open questions.


## 2026-12-10 — EAS5 criteria predeclared; verification harness next

**Current ACTIVE workstream:** Step 2 — independent mathematical audit of EAS5.

- Predeclared geometry groups A (affine), B (smoothly distorted) and C (severely distorted), with current mesh-quality limits explicitly defining the screening boundary.
- Predeclared high-order reference convergence: 16×16 versus 20×20 relative difference ≤ 1e-10 for condensed stiffness and test-vector energy; otherwise extend to 24×24 and 32×32 until two successive levels satisfy the criterion.
- Predeclared quadrature acceptance against the discretization error of the same quantity of interest: quadrature error ≤ 10% of mesh discretization error. If mesh error cannot be resolved above numerical noise, mark the result inconclusive rather than substituting an arbitrary absolute threshold.
- Predeclared internal-solve screen using κ₂(H) times normalized backward residual: ≤1e-8 numerical pass; (1e-8, 1e-6] warning; >1e-6 or non-SPD/nonfinite/invalid-Jacobian/solve failure stops the sample. Pivot ratio is diagnostic only, not a condition estimate.
- Required outputs: Kuu, R, H, condensed Ke, internal parameters, energy, internal force, equilibrium residual and stress at common natural coordinates. Preserve 3×3 stiffness integration versus 2×2 reporting points.
- Near-incompressible plane strain remains a separate conservative case; retain Q4 B-bar selection.
- No solver code, quadrature, tolerance, advisor, default, or Production selection changed.

**Next single action:** build and run the three-group quadrature/conditioning study in a non-production verification harness, then perform an independent raw-data review. Continue on main only. EAS5 remains experimental/opt-in; Standard Q4 remains the Production baseline.


## 2026-12-10 — EAS5 element-level quadrature/conditioning study completed; mesh-error comparison next

**ACTIVE workstream remains Step 2: independent mathematical audit of EAS5.**

### Completed in this session
- Added independent NumPy study: `verification/eas5/run_eas5_quadrature_conditioning_study.py`.
- Integrated it into the existing Q4 locking evidence workflow. No solver code was changed.
- Current study head at time of evidence: `65e4a253ecd6f2b8b284fe565be8b2706850bed5`.
- Artifact: run [48637585998](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48637585998), artifact ID `16451712566`; locally downloaded evidence archive SHA256 `cf73e5cd37be31e40bab218f72ab7e5a0d140cf037485ccfb419580bef490503`.
- Coverage: 3 geometry groups × 3 material/formulation cases = 9 cases; 7 quadrature orders per case = 63 result rows. Kuu, R, H, Ke, alpha, energy, internal force, common-point 2×2 stress, cond₂(H), Cholesky pivot ratio and backward residual are recorded.
- Independent raw-data checks: all 9 geometries have positive corner Jacobians and convexity checks; all 63 H matrices are finite/SPD; maximum backward residual 4.71e-17; maximum cond₂(H)×eta 2.05e-12, below the predeclared 1e-8 numerical screen.
- cond₂(H) ranged from 16 to approximately 1.262e5. This remains a conditioning warning for more difficult geometries, not a reason to change production guards yet.
- Affine and smoothly distorted cases: 16×16 vs 20×20 reference convergence met 1e-10; 3×3 condensed-stiffness errors were at machine level for affine and about 5.35e-9 to 5.99e-9 for smooth skew at nu=0.3. 5×5 reduced the latter to machine-level.
- Severely distorted convex case: reference convergence is **NOT ESTABLISHED** even after 20×20→24×24→32×32. Therefore 32×32 is not an accepted reference for this group. Provisional 3×3 Ke differences to 32×32 were ~1.049% (plane stress), ~1.004% (plane strain) and ~0.0168% (near-incompressible plane strain); these are sensitivity indicators only, not qualified error estimates.
- The study has not yet compared quadrature error against mesh-discretization error. No quadrature acceptance or production selection decision is possible yet.
- Existing Q4 locking workflow remains FAIL at the unchanged legacy EAS-VAL-07 gate: maximum normalized field error 4.998651170762258e-8 > 1e-9. EAS-VAL-07 remains CLOSED — NOT PASSED; do not alter its threshold.
- On the same code commit, public CI TypeScript validation passed; unit/integration suite was still running when first checked. Its final outcome must be refreshed before the next release/qualification decision.

### Next single action
Build an independent multi-element boundary-value/refinement study with quadrature orders 3×3, 5×5 and 8×8 plus a verified high-order reference. Compare the quadrature error of each quantity of interest against the mesh-discretization error for the same problem, supports and load. Keep plane stress, ordinary plane strain and near-incompressible plane strain as separate result families. Only after this evidence and independent raw-data review can the 10% quadrature-vs-mesh-error criterion be evaluated.

**Production restrictions remain unchanged:** Standard Q4 is the Production baseline; EAS5 remains experimental/opt-in. No production code, defaults, advisor, tolerances, or quadrature rules changed. Continue on `main` only.


## CI final result — 2026-12-10 (commit 65e4a253)

- Public CI run [48637585805](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48637585805) completed **FAIL**.
- TypeScript validation: **SUCCESS**.
- Unit/Integration: 120 test files passed, 1 failed, 11 skipped; 818 tests passed, 1 failed, 11 skipped.
- Sole failure: `src/sketch/schema.test.ts` — `requires explicit review even when recognition confidence is high`; expected `ENTITY_REVIEW_REQUIRED` in the error array, received an empty array.
- The EAS5 study commit changed only verification/Python files, not sketch or solver implementation. Record this as a separate main-health issue; do not silently attribute it to EAS5.
- Q4 locking evidence run [48637585998](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48637585998) completed **FAIL** at the unchanged EAS-VAL-07 legacy gate (maximum normalized error 4.998651170762258e-8 > 1e-9). EAS-VAL-07 remains CLOSED — NOT PASSED.
- The independent quadrature/conditioning JSON was generated and uploaded successfully in artifact [16451712566](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48637585998/artifacts/16451712566).

**Do not change the EAS-VAL-07 gate or Production solver because of these statuses.** Track the sketch-schema CI failure separately from the active EAS5 mathematical audit.


## 2026-12-11 — Product vision and phased roadmap recorded

- The user's approved long-term product direction is now documented in [`PRODUCT_ROADMAP.md`](PRODUCT_ROADMAP.md).
- Civil is intended to accept text, photographs/images, diagrams, graphs, tables and touch/stylus drawings; interpret them; build an editable engineering model; show that model and assumptions for user confirmation; automatically route to a compatible, evidence-qualified solver; then solve, check, explain and report.
- The interface must be accessible to people without engineering/software literacy. It must use plain language and guided interactions, and ask rather than guess when critical data or units are ambiguous.
- The roadmap is divided into eight ordered phases: (1) product definition/requirements, (2) universal input, (3) smart drawing studio, (4) multimodal understanding, (5) engineering model builder/review, (6) intelligent solver orchestration, (7) solve/verify/analyze, and (8) reporting/projects/offline workflow.
- Execution rule: one phase at a time; agree requirements, inspect current code, identify gaps, plan narrowly, implement with approval, test and record evidence. Do not claim planned capabilities are already implemented.
- **Immediate product-planning next step:** Phase 1 — agree the first-release boundary, user journeys, initial supported problem domains and acceptance criteria before changing application code.
- This product roadmap records the strategic target; it does not by itself change solver qualification, production defaults, or the currently recorded numerical-verification workstream. Preserve all existing qualification restrictions and the single-active-workstream rule until priorities are explicitly reconciled.
- Roadmap commit: `0ea15f5b91844c79e3fb9e22ddcff8044ebf5113`.



## 2026-12-11 — Universal input system explicitly reprioritized

**Priority change by explicit user direction:** the user asked to proceed with the previously defined «گام‌های ورودی». This supersedes the prior handoff that marked the EAS5 mathematical audit ACTIVE. The EAS5 audit is now **PAUSED / QUEUED** at its last recorded evidence and next action; no EAS5 findings, artifacts, tolerances or solver restrictions are discarded. No EAS5/solver code or defaults are changed by this reprioritization.

**The sole ACTIVE workstream is now INPUT-00 — requirements and versioned architecture for the unified freeform input system.**

### Canonical input-system direction
- The primary user experience is one professional, open problem canvas, not separate mutually exclusive input modes and not a workflow that forces the user to enter content item by item.
- In the same canvas the user may freely combine handwriting, typed text, numbers, equations, structural drawings, graphs, tables, photos, scans and files, in any order and spatial arrangement.
- AI interprets the complete page and cross-references its content. It produces traceable hypotheses and an editable engineering model; it does not silently convert uncertain values, supports, units, scales or relations into facts.
- Contextual tools (e.g. support type, load type/direction/value, dimensions and graph axes) are optional, local correction/confirmation tools. They are not mandatory input forms.
- Original input remains preserved separately from recognition overlays and the editable engineering model.
- No solver call is allowed until deterministic validation passes and the user explicitly approves a specific model revision.

### Documents established
- Canonical detailed requirements: `docs/civil-input-system-requirements-fa.md`.
- `PRODUCT_ROADMAP.md` Phase 2 and Phase 3 now specify one combined freeform canvas; drawing is part of that same canvas, not a separate drawing-only flow.
- `docs/civil-sketch-to-engineering-model-roadmap-fa.md` is now explicitly a specialized sub-roadmap under the unified input-system requirements, not an independent competing input architecture.
- Documentation commits on `main`: requirements `fb0553bdc3b01544aeadeccee657c18fd8c61f1e`; product roadmap alignment `aa0fd0d0b21db2b9791bae909930301236103489`; sketch roadmap alignment `1e5e6fbdf48b7cbc325777bae870e541841f4271`.

### Verified implementation gap at the pre-documentation main baseline
- Baseline inspected: `fcbf1dc40c6c106728dee87e894b93e536d02a22`.
- `src/sketch/schema.ts` and `src/sketch/schema.test.ts` exist, but the schema is primarily a 2D sketch/engineering graph contract with limited structural entity types.
- `src/App.tsx` does not contain an integrated freeform input canvas. No multimodal source-document model covering arbitrary canvas items, text, raster/file assets, tables, graphs and cross-source provenance was verified.
- Therefore, existing sketch schema is reusable input, not proof that the freeform or multimodal input capability is implemented.
- Last recorded general CI evidence before this documentation-only reprioritization: run `48637585805` on code commit `65e4a253ecd6f2b8b284fe565be8b2706850bed5` failed at the already recorded Sketch schema test `requires explicit review even when recognition confidence is high`; TypeScript validation passed. Do not silently change this separate test/behavior as part of requirements documentation. Refresh CI evidence for the current main before any code merge or qualification claim.

### INPUT-00 acceptance and next action
INPUT-00 is complete only when the versioned input document contract, coordinate-space rules, raw-source preservation, provenance, revision semantics, compatibility/migration strategy and acceptance tests are specified against the actual project storage/domain types.

**Next single action:** inspect the existing `src/sketch/schema.ts`, project persistence/export-import contracts and domain model together; then propose a backward-compatible `InputWorkspaceDocument` contract and traceability map. Do not build the canvas or AI recognition before this contract is reviewed. Continue on `main` only; no branches. No solver code, numerical defaults, EAS5 settings or production routing are changed.


## 2026-12-11 — INPUT-00 repository audit and contract proposal

**INPUT-00 remains the sole ACTIVE workstream.** The current `main` head before this handoff update is `8487a0a152949dfc3d47a48847a4f9df9316ae69`.

### Read-only audit completed
- `src/project.ts`: solver project format `CESPROJ`, schema versions 1–4, 20 MB import cap; parser validates solver-domain models and should not be overloaded with raw multimodal canvas content.
- `src/project-storage.ts`: IndexedDB database `civil-engineering-solver`, DB version 1, object store `projects`; save/load always round-trip through `parseProjectJson`.
- `src/domain/model.ts`: canonical solver domain types use SI engineering coordinates and physical units; these are not canvas coordinates.
- `src/sketch/schema.ts`: current SketchDocument assumes 2D Cartesian coordinates in metres, source image is optional inline data URL, and recognition provenance is stroke-oriented. Engineering entity types are currently a limited 2D structural set.
- `src/App.tsx`: no integrated freeform canvas entry point was verified; current UI is organized around solver workspaces/forms.
- Existing project storage and solver model validation are useful foundations but are not the right container for arbitrary raw canvas strokes, handwriting, images, PDFs, tables and graphs.

### Proposed contract
Detailed proposal is recorded in Section 11 of `docs/civil-input-system-requirements-fa.md`:
- a versioned `InputWorkspaceDocument` independent from `ProjectDocument`;
- logical canvas coordinates distinct from screen pixels and SI engineering coordinates;
- generic canvas items so the UI does not force the user to preselect text/graph/table/sketch categories;
- large binary assets stored separately from the JSON document;
- source evidence/provenance generalized beyond stroke IDs;
- input-document revisions and engineering-model revisions kept distinct;
- old `ProjectDocument` and `SketchDocument` schema v1 remain readable through explicit compatibility/migration tests.

This is a proposal, not implemented code. No source code or numerical solver code was changed in this workstream.

### Next single action
Review/approve the proposed versioned input contract, then implement only the contract types, deterministic validation and migration/serialization tests. The canvas UI is INPUT-01 and must wait until INPUT-00 contract tests pass. Do not start AI/OCR/model recognition yet.


## 2026-12-11 — INPUT-00 first contract implementation and camera/file requirements

User explicitly approved the proposed INPUT-00 architecture and added that the same canvas must support file upload, photo selection and taking a photo directly from the problem page. This is now part of the canonical input requirements.

### Source-file review
The three currently attached project text files were reopened:
- `طراحی برنامه تحلیل عمرانی (13).txt`: solver architecture, numerical engines and meshing strategy; useful as architectural guidance, not input-canvas source code.
- `طراحی برنامه تحلیل عمرانی (14).txt`: CI status and an unresolved test at the time of that report; useful as a quality-gate reference.
- `طراحی برنامه تحلیل عمرانی (44).txt`: Rust/WASM audit; reinforces keeping the input contract solver-neutral.
No ready-made freeform canvas/upload/camera implementation was present in these three text files. A search for the previously referenced `Civil-Engineering-Solver-uses-kit.zip` and `truss-sketch-kit.zip` did not find those ZIPs among the currently accessible conversation files, so no code from them was copied or assumed available.

### Code added on main
- `src/input/schema.ts`: versioned `CIVIL_INPUT_WORKSPACE` contract, logical canvas coordinates, raw stroke and typed-text items, asset placement, asset acquisition provenance (`file-picker`, `photo-library`, `camera`, `clipboard`, `import`), revision identity, deterministic validation, and JSON parse/serialize boundary.
- `src/input/schema.test.ts`: tests for one mixed canvas containing freehand strokes, typed values, a camera photo and uploaded PDF; plus validation and round-trip cases.
- Code commit: `ae77ae7aaf45080b322d599c1810156f562abe99`.
- Requirements now explicitly specify three same-canvas actions: upload file, choose image from photo library, and capture image from camera. Mobile camera access must have a platform picker fallback; multiple files/photos can coexist in one problem.
- Requirements/doc clarification commits: `327d7c5539aa0e9e7abe8d35191723306b0109a4` and `24053a39a48e19c07c19a6ae022533581f0cfb91`.

### CI status and qualification
- CI run `48659005087` was triggered for code commit `ae77ae7aaf45080b322d599c1810156f562abe99`.
- Dependency installation and TypeScript validation passed.
- Unit/integration tests were still in progress at the last status read; production bundle had not started. Do not mark INPUT-00 complete until the full CI run concludes successfully and any failures are addressed.
- Documentation-only commits after that code commit do not alter the code under test.
- No UI, camera API, file picker, IndexedDB asset-Blob persistence, autosave, OCR/vision or model reconstruction has been implemented in this slice.

### Current active workstream and next action
INPUT-00 remains ACTIVE pending CI completion. Once CI passes, complete any final compatibility/serialization review and mark INPUT-00 verified. Then begin **INPUT-01 — the unified mobile-first freeform canvas**, with freehand touch/stylus/mouse, typed text, file upload, photo-library selection, direct camera capture with fallback, multiple asset placement, pan/zoom, undo/redo and local persistence. Keep file bytes separate from JSON and preserve original input. Continue on `main` only; no branches. Solver code, numerical defaults and EAS5 qualification evidence remain unchanged.

## 2026-12-11 — INPUT-01 first unified freeform canvas implementation

**Current active workstream: INPUT-01 — unified mobile-first freeform input canvas.** INPUT-00's versioned workspace contract is implemented; INPUT-01 has its first integrated capture-and-persistence slice on `main`.

### Verified implementation on main
- Latest code head before this state update: `fea88d51fb5f4ad42e2a41c3c5e441e3ce5b9de4`.
- `src/input/InputWorkspace.tsx`: one freeform canvas for touch/pen/mouse strokes, typed text placement, file attachment, photo-library selection, and camera capture.
- `src/input/input-workspace.css`: responsive/mobile-first page and canvas styling.
- `src/input/storage.ts`: separate IndexedDB database for input workspaces and binary assets; document metadata and canvas items remain JSON, while original files are stored as Blob records.
- `src/App.tsx`: adds a main-navigation entry and routes to the input workspace.
- Canvas controls include pan mode, zoom in/out/reset, undo and redo. Multiple files and images can coexist on the same canvas. Asset provenance distinguishes file picker, photo library and camera capture.
- Camera uses the browser file input `capture="environment"` hint; platforms that do not provide direct capture can fall back to their native picker behavior.
- Removing an attachment keeps its Blob in memory until the workspace closes, so undo/redo can restore the asset without losing its original bytes.
- `src/sketch/schema.ts`: a narrowly scoped validator correction ensures an entity targeted by a proposed/unconfirmed recognition hypothesis remains review-required, even if a stale entity flag says confirmed. Recognition confidence does not constitute user approval. The existing test covers this invariant.

### Scope boundary — not yet implemented
- This is the capture, canvas and local-persistence slice only. OCR, vision-model interpretation, PDF content extraction, cross-source conflict detection, engineering-model reconstruction, contextual engineering review controls, and solver handoff are **not implemented yet**.
- The current canvas does not silently convert drawings or uploaded files into engineering entities. Numerical solver code, solver defaults, EAS5 qualification evidence and production routing were not changed.

### CI evidence
- TypeScript validation passed on the code containing the canvas and review-state correction.
- Production bundle passed on an earlier commit containing the main canvas component and navigation, but that run was superseded before the final small persistence/CSS refinements.
- The latest CI run on code head `fea88d51fb5f4ad42e2a41c3c5e441e3ce5b9de4` was cancelled during the test stage by a delayed push event for an older commit. A CI run for that older commit is still running; it is not evidence for the final head.
- Therefore, the final code head is **not yet fully CI-verified**. Re-run/verify CI against the exact current `main` head after the delayed workflow events settle. Do not mark INPUT-01 done or claim deployment acceptance until the final-head tests and production build pass.

### Next single action
Obtain a completed CI run for the exact latest `main` head, then run browser acceptance on that same code. After the capture canvas is verified, continue with the unified interpretation/review pipeline while preserving raw input, provenance, explicit ambiguity handling and approval-bound solver handoff. Continue on `main` only; no branches.


## 2026-12-14 — INPUT-01.1 editor performance and local-storage safeguards

**Sole ACTIVE workstream remains INPUT-01.1 — complete and harden the unified freeform canvas.** The current code changes remain limited to the input workspace; the production numerical solver, EAS5 settings and solver routing are unchanged. Work remains on `main` only.

### Completed implementation and evidence
- Canvas text supports Persian/Arabic RTL and mixed-script direction detection; Unicode bidi handling and RTL tests are present.
- Browser E2E covers mobile canvas layout, local persistence/reload, attachment restoration, selection/move/edit/delete/undo, image resize persistence, stroke editing/undo, focal zoom, wheel zoom, two-finger pinch, render-only stroke simplification and optimized image previews.
- Drawing input is batched through animation frames and coalesced pointer events; original stroke samples remain preserved while the display path is simplified.
- Large images use an optimized preview up to the configured rendering threshold and original image at detailed zoom; original binary Blob remains the stored source.
- Local storage status now reports approximate usage/quota and persistent-storage state. A persistence request is initiated only by an explicit user action.
- File selection performs an approximate capacity preflight; a quota estimate is not treated as guaranteed free space. IndexedDB stores only the active workspace's Blobs when loading.
- Commits for storage implementation: `8f97219b11ae70a50b9b868b468d8a871d8af315`, `31f067f131ff27ab72e10bcf06551675add802d8`, `926280d011306a4c33538372b832967d768a84cb`, `fc16d440c5c43850310912b780efc25d567ee742`, `1891a68f4f80f9dcc45938efb708d868e6a6140b`, `96f11e01b328adb3fcba8d5da558f16422c3ffb3`.
- On commit `96f11e01b328adb3fcba8d5da558f16422c3ffb3`, CI run [49218534180](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49218534180) and Product browser E2E run [49218534191](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49218534191) both completed SUCCESS.

### Storage recovery defect found and corrected
- Read-only lifecycle review found that a failed IndexedDB read previously created a blank workspace document. The autosave effect could then write that blank document, risking replacement of the user's prior workspace if the original read failed transiently.
- The editor now remains closed on load failure, displays a recovery message and retry action, and gates autosave on successful workspace hydration. A blank workspace is created only after a successful read that confirms no saved workspace exists.
- Fix commits: `67df2cf727934d99b0a56fbdfd8de0c78564f434` and `91f6980af5f33e0d74dcb77d712e890e1c015c4c`.
- A first E2E attempt failed because the test counted the application's separate startup IndexedDB access as if it were the input-workspace read. The test was corrected to record the baseline open count before entering the freeform workspace; no application-code rollback or tolerance change was needed.
- Corrected browser test commit: `8ef0e8d408b7809db42e56f1a9a72ace770fa4d5`.
- Product browser E2E run [49219490251](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49219490251) completed SUCCESS on exact head `8ef0e8d408b7809db42e56f1a9a72ace770fa4d5`, including the failed-recovery/no-blank-autosave check.
- CI run [49219490295](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49219490295) completed **SUCCESS** on exact code head `8ef0e8d408b7809db42e56f1a9a72ace770fa4d5`: TypeScript validation, all unit/integration tests and production bundle passed. The later `PROJECT_STATE.md`-only commit does not change application code.
- The corrected Product browser E2E run [49219490251](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49219490251) also completed **SUCCESS** on the same code head.

### Next single action
Continue the storage lifecycle audit with explicit attachment delete → save → Undo → save → Redo → save → Undo → reload coverage, then test transaction-failure/no-data-loss behavior. Do not add automatic cleanup or delete any old workspace/project data. Do not change solver code or numerical defaults.


### Attachment delete/Undo/Redo lifecycle coverage — 2026-12-14
- Added a browser scenario that removes an attached image, waits for the IndexedDB save boundary, Undo-restores it, waits for save, Redo-removes it, waits for save, Undo-restores it again, then reloads and verifies the attachment is present on the canvas.
- The scenario specifically exercises the case where the deleted Blob has already been pruned from IndexedDB; successful Undo must restore it from the in-memory Blob map and persist it again.
- Test commit: `836fadb6702fe6ae825e2a2d74ebf1bd5275b3e9`.
- Product browser E2E run [49220041509](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49220041509) completed **SUCCESS** on exact code head `836fadb6702fe6ae825e2a2d74ebf1bd5275b3e9`. This includes the new attachment lifecycle check.
- CI run [49220041514](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49220041514) is currently `IN_PROGRESS` on the same code head. TypeScript validation has passed; the unit/integration stage has not yet completed. Do not claim overall CI success until final completion.

**Next single action:** wait for CI run `49220041514` to finish. If successful, continue with an injected IndexedDB transaction-abort/QuotaExceededError test and verify that the previously committed workspace and its Blobs remain recoverable. No automatic cleanup; no solver changes.


## 2026-12-14 — INPUT-01.1 transaction-abort recovery verified

This entry supersedes the earlier pending status above.

- Current application code head: `0fdcf512a6c8f0a524012a89d37909863043eea8` on `main`.
- Centralized IndexedDB transaction-abort error mapping. The final transaction abort handler now owns error reporting so request failures that bubble into an abort are reported with the final transaction cause; quota exhaustion receives the Persian storage-capacity guidance.
- Added unit coverage for quota exhaustion, ordinary transaction aborts and missing transaction errors.
- Added browser fault injection that aborts the next workspace write after its first workspace-store request is queued.
- The E2E comparison confirms the committed workspace metadata, revision, canvas items, asset references and original PDF/image Blob metadata are unchanged after the aborted write. After reload, the previously committed text and both attachments are present; the uncommitted test text is absent.
- Product browser E2E run [49221153302](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49221153302) completed **SUCCESS** on exact code head `0fdcf512a6c8f0a524012a89d37909863043eea8`. Both general product E2E and freeform-input E2E steps passed.
- CI run [49221153489](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49221153489) completed **SUCCESS** on the same exact code head: TypeScript validation, unit/integration tests and production bundle all passed.
- No solver numerical kernels, defaults, EAS5 qualification evidence or solver routing were changed. No branch was created. No user data was automatically deleted.

### Next single action
Add a separate deterministic QuotaExceededError fault-injection test at the IndexedDB transaction boundary (not merely a unit test of the error-message mapper). Verify that the user receives the storage-capacity error and that the previously committed workspace and original Blobs remain recoverable after reload. Keep the existing transaction-abort test. Work on `main` only; no automatic cleanup and no solver changes.


## 2026-12-14 — INPUT-01.1 QuotaExceededError recovery verified

This entry closes the specific storage-fault recovery action recorded immediately above.

- Application/test code head: `f7b8da1a2385f773d8e61daaad81b33cae81ace8` on `main`.
- Added deterministic browser fault injection at the IndexedDB workspace transaction boundary. The injected failure carries a `QuotaExceededError` cause and exercises the real save/recovery path, not only the error-message mapper.
- The browser test verifies that the Persian storage-capacity recovery guidance is shown, including confirmation that original files were not deleted.
- The test snapshots committed workspace metadata, revision, canvas items, asset references and original PDF/image Blob metadata before the failed save, then confirms they are unchanged afterward. After reload, the previously committed text and both original attachments remain available; the uncommitted test text is absent.
- Product browser E2E run [49231326309](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49231326309) completed **SUCCESS** on the exact code head above. Both the transaction-abort and quota-failure recovery scenarios passed.
- CI run [49231326328](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49231326328) completed **SUCCESS** on the same exact code head: TypeScript validation, unit/integration tests and production bundle all passed.
- No production numerical solver kernels/defaults, EAS5 qualification evidence or solver routing changed. No branch was created and no saved user data was automatically deleted.

**INPUT-01.1 status: DONE / VERIFIED for the editor and local-storage safeguards listed in this section.** This does not claim that OCR/AI interpretation, semantic model reconstruction or solver handoff is implemented.

## 2026-12-14 — INPUT-02 layer and organization audit opened

**Sole ACTIVE workstream: INPUT-02 — non-prescriptive layering and organization inside the same freeform canvas.** This follows the canonical PRODUCT_ROADMAP.md requirement: selection, grouping, z-order, source regions and spatial relationships must be available as contextual capabilities without forcing users to classify input before adding it.

### Next single action
Perform a read-only audit of the current input item schema, InputWorkspace.tsx, canvas rendering order, selection/history operations and IndexedDB serialization. Produce a gap list for grouping, z-order, source regions and spatial relationships, distinguishing already-supported behavior from missing behavior. Do not change code until the audit is grounded in the current implementation. Preserve the one-canvas workflow, original source assets, undo/redo and all existing data. Continue on main only; no branches. No solver numerical changes.


## 2026-12-14 — INPUT-02 read-only schema and canvas audit

Audit performed against the current `main` implementation after the INPUT-01.1 verification. No application code was changed in this audit.

### Confirmed existing capabilities
- `src/input/schema.ts` schema v1 supports three item kinds only: raw freehand strokes, typed text and asset placements. Each item has `id`, unique non-negative `sequence` and `createdAt`.
- `InputWorkspace.tsx` supports selecting one item at a time, dragging it to move, editing text/stroke appearance, deleting, and resizing asset placements. Selection is represented by one `selectedItemId`; there is no multi-selection state.
- Canvas rendering currently follows the `document.items` array order. New strokes/text/assets are appended. There is no explicit z-index or user-facing bring-forward/send-back operation.
- The current `sequence` is validated as unique, but rendering does not sort by it. It is assigned from `items.length` when adding a stroke, text or asset.
- Undo/redo stores bounded whole-document snapshots in memory; each revise/undo/redo creates a new workspace revision. The history does not provide grouping or multi-item transform operations.
- IndexedDB persists the document JSON and separate original asset Blobs. Asset metadata records acquisition source; canvas items do not yet model source regions, region membership, or semantic/spatial links between items.

### INPUT-02 gaps confirmed
- **Grouping:** no group entity, group ID, group/ungroup command, or group-level move/transform.
- **Multi-selection:** only one item can be selected; no additive selection or selection rectangle/lasso.
- **Z-order:** no explicit z-index or reorder controls. Array order currently determines stacking; the `sequence` field is not used as a rendering-order contract.
- **Source regions:** no region/area entity or stable region geometry; no way to associate a set of strokes/text/assets with a photographed page or a bounded source area.
- **Spatial relationships:** no typed relationships such as contains, overlaps, points-to, adjacent-to, derived-from, or source-of. No relationship graph is persisted.
- **Provenance granularity:** asset acquisition is tracked, but individual strokes/text and derived groups/regions do not carry source/provenance links.

### Additional integrity issue discovered during audit
The current validator requires every item's `sequence` to be unique, while add operations assign `sequence: items.length` and deletion leaves remaining sequence values unchanged. If an item is deleted from the middle of the array, adding a new item can reuse an existing sequence value. The next autosave validation then rejects the document and stops autosave. This is a concrete invariant mismatch and should be fixed with a regression test before using sequence/order as the foundation for INPUT-02 layering. Do not silently reinterpret `sequence` as z-index.

### Next single action
Fix the sequence-allocation invariant narrowly: new item sequence must remain unique after arbitrary deletion/undo/redo, and the test suite must cover deleting a middle item then adding each supported item kind and verifying validation plus persistence. Preserve existing item order and schema-v1 readability; do not introduce groups, z-index, regions or relationships in that fix. Continue on `main` only, no branches. No solver numerical changes.

## 2026-12-15 — INPUT-02 sequence invariant and canvas resize E2E verified

This entry closes the sequence-allocation defect recorded in the 2026-12-14 INPUT-02 audit. It also records the first fully green browser run that exercises the attachment image-resize path end to end.

### Verified current-main evidence
- Exact tested main code/workflow head: b44edaf357c48bdf55bcea269a6efe369434ad49 (Pin browser E2E to stable Ubuntu 24.04 runner). The live main branch was checked and pointed to this exact SHA before this state update.
- The sequence allocator now uses the highest existing sequence plus one (rather than items.length), so deleting an item from the middle cannot cause a new stroke, text item or attachment to reuse an existing sequence.
- The browser E2E check canvas-sequence:delete-middle-add-text-stroke-asset-validate-and-reload passed. It covers deleting a middle item, adding supported item kinds, checking sequence validity and reloading the saved workspace.
- The browser E2E check canvas-resize:image-aspect-ratio-and-indexeddb-persistence passed. The test selects the actual SVG image surface, resizes the image, checks aspect-ratio preservation and verifies the resized placement after IndexedDB reload.
- The browser E2E check for stroke deletion/Undo by the created stroke's stable item identity also completed within the successful freeform-input E2E run.
- Product browser E2E run [49626728674](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49626728674), job 152836470027: SUCCESS on the exact head above. Both product and freeform-input browser checks passed. The freeform report lists the sequence, image-resize/persistence, stroke-delete/Undo, storage recovery, mobile layout and input-toolbar checks as passed; page errors, console errors and failed requests were empty.
- Browser evidence artifact: [product-browser-e2e, artifact 16920193138](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49626728674/artifacts/16920193138).
- General CI run [49626728772](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49626728772), job 152836667122: SUCCESS on the same exact head. TypeScript validation, unit/integration tests and production build passed. Vitest reported 128 test files passed, 11 skipped; 860 tests passed, 11 skipped.
- The browser runner is now pinned to ubuntu-24.04; on this runner Playwright/Chromium installation completed successfully. This addresses the earlier runner/package-repository failure; it is a test-environment stabilization, not an application behavior change.
- The image selection/resize path is now verified by the browser test on this head. Earlier attempts that changed only test selectors or diagnostics were not treated as an application fix; this status is based on the successful end-to-end assertion above.
- No FEM numerical kernels, production solver defaults/routing, EAS5 qualification evidence or persisted user project data were changed in this verification step. No additional branch was created.

**INPUT-02 sequence-allocation subtask: DONE / VERIFIED.** Image resize and persistence: E2E VERIFIED on the exact head above.

### Next single action
Prepare a backward-compatible INPUT-02 data-contract proposal for grouping/multi-selection, explicit z-order, source-region geometry and typed spatial relationships. First inspect the current schema/history serialization and document migration/validation invariants; do not implement these capabilities until the contract and regression cases are reviewed. Preserve schema-v1 readability, existing item order, provenance and undo/redo. Continue on main only; no branches. No FEM numerical changes.

## 2026-12-15 — INPUT-02 backward-compatible data-contract proposal drafted

**Sole ACTIVE workstream remains INPUT-02 — non-prescriptive layering and organization inside the same freeform canvas.** The next planned action from the previous entry has been completed as a documentation-only architecture proposal. No application, storage, schema, UI or FEM solver code was changed.

### Source-grounded audit
- Audited current main schema, validator, serializer/parser, input workspace rendering and selection state, in-memory undo/redo snapshots, IndexedDB persistence, browser E2E scenarios, and the canonical Civil input requirements.
- Confirmed v1 contains stroke, typed text and asset placement only; `sequence` is unique creation/order metadata but is not the rendering-order contract.
- Confirmed actual v1 visual stacking follows `document.items` array order. Therefore migration must preserve the existing array order and must not sort by `sequence`.
- Confirmed current selection is single-item, history is whole-document in-memory snapshots, and IndexedDB stores JSON separately from original asset Blobs.
- Confirmed the input requirements already call for z-order, source regions and provenance-capable source references, while explicitly requiring a new schema version rather than breaking v1.

### Proposal artifact
- Added [docs/input-02-data-contract-proposal-fa.md](docs/input-02-data-contract-proposal-fa.md).
- Proposes schema v2 with explicit `zOrder`, flat groups and single group membership, transient UI multi-selection, normalized source-page polygons, and typed spatial relationships.
- Defines deterministic v1→v2 migration that preserves all original fields and current visual order, initializes new collections empty, and never modifies original Blobs.
- Defines v1/v2 parser and validator separation, group/z-order/region/relationship invariants, atomic save requirements, undo/redo behavior, acceptance tests, phased implementation, and explicit out-of-scope boundaries.
- The five relationship types are limited to `contains`, `overlaps`, `points-to`, `adjacent-to`, and `derived-from`; they are descriptive input relationships, not solver constraints.
- Recommends no IndexedDB database-version bump unless object stores/indexes actually change; JSON schema version remains independent.
- Proposal commit: [e46c47511f234fae90dc08396624698dd6b67274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/e46c47511f234fae90dc08396624698dd6b67274).

### Status and boundary
- **Design proposal: DRAFTED / READY FOR REVIEW.**
- Schema v1 remains the only implemented format. No schema v2 code, migration function, validator, UI controls or relationship engine has been implemented.
- No user workspace, IndexedDB asset Blob, solver kernel, solver default/routing or EAS5 qualification evidence was modified.
- Work remains on main only; no branch was created.

### Next single action
Review and approve or amend the five explicit decisions in section 10 of `docs/input-02-data-contract-proposal-fa.md`. Only after those contract decisions are approved should INPUT-02A implement the v2 types, validator and pure migration with regression tests. Continue on main only; no branches. No FEM numerical changes.


## 2026-12-15 — INPUT-02 research and roadmap saved

**The active Civil workstream remains INPUT-02.** A research pass was completed against official standards and software documentation, and the findings plus a staged implementation roadmap were saved on `main`.

### New durable research/roadmap artifact
- Added [docs/input-02-research-and-roadmap-fa.md](docs/input-02-research-and-roadmap-fa.md).
- Research covers Autodesk AutoCAD Groups, ANSYS Mechanical Named Selections, Abaqus Sets (conceptual distinction), W3C SVG 2 rendering order, CVAT z-order, W3C Web Annotation SVG selectors, PDF page coordinate systems (CropBox/Rotate/UserUnit), buildingSMART IFC spatial containment, W3C PROV-O, IndexedDB transaction atomicity, and evolutionary database migration.
- The document explicitly separates source-supported facts from Civil-specific architectural inference and decisions still requiring user approval.
- Key refinements: (1) Canvas Group is distinct from Engineering Set; consider independent `groupMemberships` rather than baking exclusive `groupId` into every item, while keeping first UI release flat/exclusive; (2) keep `zOrder` independent from `sequence`; (3) define PDF source-region coordinates against an explicit page reference frame including CropBox/rotation/UserUnit or renderer-equivalent transform; (4) separate four spatial/annotation relationships from provenance `derived-from`; (5) migrate v1 only when a v2-only feature is first used, not on open.
- The research artifact also defines INPUT-02R, 02A, 02B, 02C, 02D, 02E and 02V stages, acceptance gates, and project protection rules.
- Research artifact commit: [8f504b3e3585fa672dcb7b8000c72a08d2f9b9c0](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/8f504b3e3585fa672dcb7b8000c72a08d2f9b9c0).
- The original [docs/input-02-data-contract-proposal-fa.md](docs/input-02-data-contract-proposal-fa.md) now links to the research addendum and states that its refinements supersede conflicting draft details. Proposal-link update commit: [997431bb8faf694dc460e370efe57c1ea4c6bab2](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/997431bb8faf694dc460e370efe57c1ea4c6bab2).

### Current status and boundaries
- **INPUT-02R research: DONE / DOCUMENTED.**
- **Contract decisions: PENDING USER APPROVAL.** No schema v2 types, validators, migrations, UI, IndexedDB changes or relationship engine have been implemented.
- No FEM kernels, solver defaults/routing, EAS5 qualification evidence, user workspaces or original asset Blobs were changed.
- Work remains on `main`; no branch was created.

### Next single action
Review the revised recommendations in section 7 of `docs/input-02-research-and-roadmap-fa.md` and approve or amend the five decision areas. After approval, begin INPUT-02A only; preserve v1, existing item-array order and Blobs, and keep all FEM solver code out of scope.
## INPUT-02A — Schema v2 contract and pure v1-to-v2 migration (2026-12-16)

- **Status: DONE / CI VERIFIED.** User approved the revised architecture decisions and INPUT-02A was implemented on main.
- Added src/input/schema-v2.ts:
  - Explicit v2 types for document, groups, many-to-many group memberships, source regions, spatial relationships, and provenance records.
  - Independent zOrder; v1 migration derives it only from the existing items array order and never sorts by sequence.
  - Source-region frames explicitly distinguish image-pixel coordinates from PDF visible-page coordinates. PDF frame records include page index, MediaBox, effective CropBox, rotation, UserUnit, top-left origin, and the normalization reference.
  - Spatial relationships (contains, overlaps, adjacent-to, points-to) are separate from provenance activities/lineage.
  - Validation covers z-order permutation, group and membership references, source asset/frame/polygon references, PDF box/page validity, relationship endpoints/duplicates/self-reference, and provenance references.
  - Version-dispatching JSON parser and v2 serializer are additive; the established v1 parser remains available.
  - Pure deterministic v1-to-v2 migration creates a new revision, preserves item/asset metadata and item-array order, initializes new collections empty, and does not access or modify binary Blobs.
- Added src/input/schema-v2.test.ts covering migration/order preservation, v1/v2 parser dispatch, JSON round-trip, z-order errors, multi-group membership, image/PDF source regions, spatial relationship validation, provenance separation, and invalid migration/version cases.
- Verified commit: https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/e6d0aaf41971e5243af08e9676549edbb403770d
- GitHub Actions on this exact commit:
  - CI run 49641257608: SUCCESS; TypeScript validation, unit/integration tests, and production bundle completed successfully.
  - Product browser E2E run 49641257516: SUCCESS; product and freeform-input browser checks and evidence upload completed successfully.
- Not implemented in INPUT-02A: no IndexedDB schema/version/store/index change; no automatic migration on workspace open; no canvas group/z-order/source-region/relationship UI; no FEM mapping or solver behavior.
- Safety boundaries observed: no FEM kernels, solver defaults/routing, EAS5 qualification evidence, user workspace data, or original asset Blobs changed. Work remained on main; no secondary branch created.
- Next stage: INPUT-02B — document operations and history. Before implementation, inspect current document/history state and design/test pure operations for z-order, group membership, source-region and relationship editing with undo/redo integration. Preserve existing v1 history behavior and do not add UI or IndexedDB persistence changes in this stage unless separately justified and explicitly scoped.


## 2026-12-15/16 — INPUT-02B immutable document operations and history verified

**Status: DONE / CI VERIFIED.** The document-operation layer for schema v2 has been implemented on the existing `main` branch and both required workflows passed on the exact commit.

### Implementation
- Commit: [fdc38f4542e543e241cda8efd6d908d4c7771e91](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/fdc38f4542e543e241cda8efd6d908d4c7771e91) — `feat(input): add immutable v2 document operations and history`.
- Added `src/input/operations-v2.ts` and `src/input/operations-v2.test.ts`.
- Pure immutable operations now cover z-order replacement; group create/delete and membership add/remove; source-region add/update/remove; spatial-relationship add/remove; provenance add/remove.
- Each successful document edit creates exactly one new revision with caller-supplied ID/time and a parent pointer to the prior revision. Invalid resulting documents are rejected by the v2 validator; inputs and nested arrays are not mutated.
- Group deletion and source-region deletion remove dependent spatial relationships but refuse deletion while provenance refers to the target. Group membership cannot be reduced below the schema minimum.
- In-memory history uses immutable snapshots, supports undo/redo as new revisions, clears redo after a fresh edit, and is bounded to 40 prior snapshots.
- Tests cover z-order independent of sequence, invalid z-order, groups and overlapping memberships, region updates and reference cleanup, provenance protection/separation, revision chain, undo/redo, and history limit.

### Exact verification evidence
- General CI run [49642426124](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49642426124): **SUCCESS**. TypeScript validation, unit/integration tests and production bundle all passed. Vitest: 130 test files passed, 11 skipped; 880 tests passed, 11 skipped.
- Product/freeform browser E2E run [49642425187](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49642425187): **SUCCESS**. Production preview build, product browser checks, freeform-input browser checks and evidence upload all completed. This is regression evidence for the existing UI; it does not claim the new v2 operations are wired into the UI.
- The exact tested code SHA is the current `main` head at the time of this update: `fdc38f4542e543e241cda8efd6d908d4c7771e91`.

### Scope boundary
- No UI/multi-selection integration, IndexedDB persistence or automatic v1→v2 migration on workspace open was added.
- No original asset Blob, user workspace data, FEM kernel, production solver default/routing or EAS5 qualification evidence was changed.
- No additional branch was created.

**Next single action: INPUT-02C0 — implement the runtime v1/v2 storage compatibility bridge and first-use migration before exposing v2-only UI controls.** Current source audit shows the editor and IndexedDB adapter still use v1-only types/validation; visible group/z-order controls before this bridge could lose v2 fields on save/reload. Keep the existing IndexedDB v1 stores and atomic transaction, do not migrate on open, trigger migration only on the first v2-only user action, preserve original Blob bytes and asset IDs, and add rollback/reload browser evidence. After C0 passes, proceed to INPUT-02C1 for transient multi-selection and visible group/z-order controls. No FEM numerical changes.


## INPUT-02C0 — v1/v2 storage bridge implementation in progress (2026-12-16)

**Status: IMPLEMENTED IN PART / VERIFICATION PENDING. Do not mark INPUT-02C0 DONE yet.** Work is committed directly to `main`; no branch created.

### Commits
- `3191d338ca85b04a248133d92b36586ec5c681f0` — `feat(input): add atomic v1 to v2 storage bridge`.
- `9d9b3620c54574055d923218d85a619948fd4a20` — `test(input): cover v2 first-use storage migration`.
- `53df2ae4aaa5d7e449181a95559cb92a95b37c65` — browser tests for v1 open and v2 legacy-editor refusal.
- `859e6d8ae27173942a70253a9108ae21f03446b4` — stale/cross-version storage-write guard.
- `b53ce36eefb1bf2416c2dec27e9a2af73e2e1f49` — unit tests for same-revision, direct-child, stale-revision and v1→v2 downgrade rejection.
- `1a387475a0fcc57b767e1bded1cfa99a48fd67dc` — browser test for a stale v1 tab attempting to save after another tab has migrated the workspace.
- `66a1eb616f69a35812b8e8ff8bf952903dd66d7a`, `d0c4646f4826788de75057c201d30736dcc35f61`, `60d1da9e874adace92121c032f2b80b2884b5952` — browser harness for actual IndexedDB v2 transaction rollback and atomic migration.
- `e59bcd0715d09abb2219995dff0264a4ad4f0f72` — workflow wiring for the v2 IndexedDB transaction harness.

### Implemented
- Added version-dispatched `loadLatestInputWorkspaceAny` and schema-aware `saveInputWorkspaceAny` using the existing IndexedDB v1 database and existing `workspaces`/`assets` stores; no database version bump or object-store/index changes.
- Kept the old v1 `saveInputWorkspace` entry point; it delegates to schema-aware save.
- The legacy editor loader refuses a v2 document with an explicit Persian safety error instead of allowing a v1 editor to rewrite and strip v2-only fields.
- Added pure `prepareInputWorkspaceV2Action`: first v2-only action migrates v1 in memory then applies the requested v2 operation; existing v2 documents are not migrated again.
- Added `applyStoredInputWorkspaceV2Action`: migration plus requested operation commit together in one readwrite transaction on the `workspaces` store only. The `assets` store is not opened or modified.
- Added a schema/revision concurrency guard to normal saves. Writes must preserve the stored schema version and either match the stored revision or be its direct child. Stale tabs and schema downgrades abort before document or asset writes.
- Unit tests cover no-migration-on-open, first-use migration plus operation, already-v2 operation, v1 item-array/sequence preservation, asset metadata, invalid operations, and stale/cross-version save rejection.
- Browser tests cover opening v1 unchanged, refusal to edit v2 in the v1-only editor, preservation of original Blob bytes, and rejection of a stale v1 tab after another tab has migrated the same workspace.
- Added a dedicated real-browser IndexedDB harness that injects an abort after the v2 workspace put request is queued, checks transaction rollback to the original v1 record and Blob bytes, then verifies a successful atomic migration plus z-order operation.

### Verification
- Earlier CI run `49644361896` on commit `9d9b3620c54574055d923218d85a619948fd4a20`: **SUCCESS**. TypeScript validation, unit/integration tests and production bundle all passed.
- Earlier Product browser E2E run `49644361946`: **SUCCESS** for the pre-compatibility-test browser suite and production bundle.
- Latest verification target is commit `e59bcd0715d09abb2219995dff0264a4ad4f0f72`:
  - CI run `49677833122`: TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at last check; production bundle pending.
  - Product browser E2E run `49677833024`: production bundle and Playwright install **SUCCESS**; Chromium/system dependency installation **IN PROGRESS** at last check; product, freeform-input, compatibility and v2 transaction browser checks pending.
  - Earlier runs on intermediate commits were cancelled by newer pushes; do not treat cancelled runs as evidence.
  - These latest runs must reach terminal status before the new tests are considered verified.

### Remaining before completion
1. Poll runs `49677833122` and `49677833024` to terminal states; inspect/fix any failures and rerun.
2. Complete editor state/history support for v2 before enabling v2 document editing. `InputWorkspace.tsx` still holds v1-typed state/history; v2-only controls must remain unavailable until this is implemented and tested.
3. Re-audit multi-tab save ordering and transaction error handling after the new tests pass.
4. Update status only after all required checks pass. No INPUT-02C1 visible controls yet.

### Safety boundary
No FEM solver/numerical code, EAS5 evidence, original user Blob data, or actual IndexedDB user data was modified by these commits. Existing database version remains 1. No deployment claim is made.


## INPUT-02C0 — v1/v2 storage bridge and first-use migration VERIFIED (2026-12-16)

**Status: DONE / VERIFIED for the storage-compatibility and atomic-migration scope.** This entry supersedes the earlier "verification pending" status above. The editor remains v1-only; v2 editing controls are still prohibited until INPUT-02C1 completes the editor-state/history integration.

### Final code and exact-head verification
- Final implementation head: [`d72251f67ba5ee88f9fea28d08bd488eb698c110`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/d72251f67ba5ee88f9fea28d08bd488eb698c110) — `fix(input): use FIFO queue for debounced autosaves`.
- Preceding baseline/concurrency fix: `14d4cdc6b8a280909db6f3587d051d15d21b8e86`.
- General CI on exact final head: [run 49682120932](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49682120932) — **SUCCESS**. TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Product browser E2E on exact final head: [run 49682121037](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49682121037) — **SUCCESS**. Production preview build, Playwright/Chromium setup, product browser checks, freeform-input browser checks, v2 IndexedDB transaction browser checks, and evidence upload all completed successfully.
- Additional exact predecessor verification on `14d4cdc`: CI [49681311065](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49681311065) and Product browser E2E [49681310867](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49681310867) both succeeded. These are supplementary; the two runs above are the final-head evidence.

### Final concurrency and transaction review
- The initial direct-child revision guard incorrectly rejected legitimate debounced edits when several local revisions accumulated before one save. The editor now tracks the last successfully stored baseline revision and accepts newer local revisions only if the stored revision still equals that baseline; cross-tab writes and schema downgrades remain rejected.
- A FIFO autosave queue now serializes writes from one editor instance. Its tail recovers after a rejected save, so one transient failure does not permanently poison later retries. Unit tests cover multiple local edits since the last successful save, cross-tab conflict rejection after multiple local edits, FIFO ordering, and queue recovery after failure.
- The real-browser IndexedDB transaction harness injects an abort after queuing the workspace write, confirms rollback to the original V1 record and original Blob bytes, then confirms a successful first-use V2 migration/action with item order, sequence and Blob bytes preserved.
- V2-only migration/action is committed atomically in the `workspaces` store; the migration action does not open or modify the `assets` store. Normal workspace saves use one readwrite transaction spanning the existing `workspaces` and `assets` stores.
- The existing IndexedDB database version remains 1; no object-store/index change or eager migration on open was introduced.

### Scope boundary and next work
- INPUT-02C0 closes the storage bridge, first-use migration, rollback, and save-concurrency scope.
- `InputWorkspace.tsx` still has V1-typed editor state/history. It must not load/edit/save V2 documents through the legacy editor, and no V2-only controls are enabled.
- **Next and sole ACTIVE workstream: INPUT-02C1 — V2 editor state/history integration, then transient multi-selection and visible group/z-order controls.** Start with a read-only design/audit of editor state, undo/redo snapshots, V1 compatibility and save/load routing. Define a safe discriminated V1/V2 editor-state strategy and tests before adding UI controls. Keep migration first-use only; do not migrate merely by opening a workspace. Preserve original Blob bytes and asset IDs. No FEM numerical changes, no solver-default changes, and no additional branches.
- No deployment claim is made. Work remains on `main` only.

## INPUT-02C0 — final verification after stale first-use guard (2026-12-16)

**Status: DONE / VERIFIED on exact tested code SHA `ae93f99a3cbcbcff152db9fb4978f4f359733ac4`.** This supersedes any earlier C0 verification SHA/status above.

- Added expected-stored-revision validation to `applyStoredInputWorkspaceV2Action`; a stale first-use V2 action now aborts rather than overwriting a newer stored V2 revision.
- Extended the real-browser IndexedDB transaction harness to assert that a stale first-use action is rejected and the committed V2 revision, zOrder and original Blob bytes remain intact.
- Exact-head CI run [49682875625](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49682875625): **SUCCESS**. Dependency installation, TypeScript validation, unit/integration tests and Production bundle all completed successfully.
- Exact-head Product browser E2E run [49682875538](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49682875538): **SUCCESS**. Production build, Playwright/Chromium, product checks, freeform checks, v2 IndexedDB transaction/rollback and stale-first-use checks, and evidence upload all completed successfully.
- C0 closes storage compatibility, first-use migration, atomic rollback, autosave FIFO/baseline concurrency and stale first-use action rejection.
- No deployment claim. No FEM numerical code, solver defaults/routing, EAS5 evidence, original user Blob data or actual user IndexedDB contents changed.

## INPUT-02C1 — V2 editor state/history integration

**Status: ACTIVE — C1-A DONE / VERIFIED; C1-B ACTIVE.** All work is committed directly to `main`; no additional branch.

### C1-A — discriminated editor state and dispatch (DONE / VERIFIED)
- Commit: [`43dbabdcac35d906fd2a16fea91fe63af582906a`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/43dbabdcac35d906fd2a16fea91fe63af582906a).
- Added `src/input/editor-state.ts`: one discriminated state with V1 document plus V1 past/future history, or V2 `InputWorkspaceV2History`; matching load dispatch; version-guarded commits; no implicit migration; no storage or UI side effects.
- Added `src/input/editor-state.test.ts`: tests V1 preservation, native V2 history preservation, V1/V2 dispatch, cross-version rejection, and rejecting commits before load.
- Exact-head CI run [49684281380](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49684281380): **SUCCESS** — dependency install, TypeScript validation, unit/integration tests and Production bundle all completed successfully.
- Exact-head Product browser E2E run [49684281407](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49684281407): **SUCCESS** — production build, Playwright/Chromium, product checks, freeform checks, v2 IndexedDB transaction/rollback/stale-first-use checks and evidence upload all completed successfully.
- C1-A does not yet replace the component's live V1 state. No V2 UI controls are enabled.

### C1-B — version-aware load/save and serialized first-use migration (ACTIVE)
- C1-B coordinator code committed as [`cab5aaae026c79296234527c7e8e3032c55480f9`](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/cab5aaae026c79296234527c7e8e3032c55480f9).
- Added `src/input/editor-persistence.ts`: injected/testable persistence coordinator over the existing any-version storage APIs; it owns one FIFO queue and the last successfully committed revision ID; load records the revision baseline; saves read the baseline when their queued operation executes; first V2 action explicitly awaits the caller-provided pending-save flush before entering the same queue and calling the atomic stored V2 action.
- Added `src/input/editor-persistence.test.ts`: tests version-aware load without migration, FIFO baseline progression, pending-save flush before first V2 action, abort on flush failure, propagation of cross-tab conflict without advancing baseline, and refusal to migrate an unsaved workspace.
- Exact-head CI run [49722675344](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49722675344) and Product browser E2E run [49722675278](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49722675278) are **IN PROGRESS** at last check. TypeScript validation and browser production build have passed; unit/integration tests and the remaining browser checks have not yet completed. Do not mark this slice verified until both runs finish successfully on the exact code SHA.
- This is a tested orchestration layer only so far; `InputWorkspace.tsx` still uses the legacy V1 load/save route. The next C1-B slice is to connect the coordinator to the component, explicitly drain the 650 ms debounce before a V2 action, and add real-browser coverage for save/flush/migration/conflict/reload. Keep C1-C history and C1-D controls out of this change.
- No FEM numerical code, solver defaults/routing, EAS5 evidence, original user Blob data or actual user IndexedDB contents are in scope. No deployment claim.



## INPUT-02C1 — C1-B coordinator verification update (2026-12-16)

**Status: coordinator layer DONE / VERIFIED; live component integration remains ACTIVE and is the next slice.** This entry supersedes the earlier C1-B paragraph above that said the coordinator workflows were still in progress.

- Coordinator commit: `cab5aaae026c79296234527c7e8e3032c55480f9`.
- Exact-head general CI run [49722675344](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49722675344): **SUCCESS**. Dependency installation, TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Exact-head Product browser E2E run [49722675278](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49722675278): **SUCCESS**. Production build, Playwright/Chromium setup, product/freeform checks, v2 IndexedDB transaction/rollback/stale-first-use checks, and evidence upload completed successfully.
- Exact tested coordinator code SHA: `cab5aaae026c79296234527c7e8e3032c55480f9`.
- Scope verified: the standalone version-aware persistence coordinator, FIFO baseline progression, pending-save flush gate, abort-on-flush-failure, cross-tab conflict propagation, and refusal to migrate an unsaved workspace.
- **Not yet complete:** `InputWorkspace.tsx` still uses the legacy V1-only load/save route and V1 history. Do not claim the live editor is V2-compatible and do not enable V2-only controls yet.
- Next implementation slice: integrate the version-aware coordinator with the live editor. Load must dispatch V1/V2 without eager migration; save must use the coordinator queue and baseline; the 650 ms pending debounce must be explicitly flushed before a first V2 action; V2 must never pass through V1 validation/save. Add component-level and real-browser tests for load/save/flush/migration/conflict/reload. Keep visible V2 controls and unrelated C1-C/C1-D work out until the safe editor state/history path is complete.
- Main head before this documentation update: `a3e3a57fdc6b18f5d5c375dd5ef0382f8926e397`. No branch was created. No FEM numerical code, solver defaults/routing, EAS5 evidence, original user Blob data, or actual IndexedDB user data changed. No deployment claim.


## INPUT-02C1 — live editor integration slice (2026-12-16)

**Status: IMPLEMENTED / VERIFICATION PARTIAL. Keep C1-B ACTIVE until the exact-head CI run completes.**

### Changes committed on main
- `382962e5608f4d01c4722263ff4dfa9995729557` — added version-safe V1 undo/redo reducer actions that create new revisions rather than rewinding revision identity.
- `81806b649cdcc17fad39e80e83e58418c07bc7de` — tests for V1 undo/redo revision lineage and history transitions.
- `58192a8e85af0aa87e622fd3613809e744d661ad` — connected `InputWorkspace.tsx` to version-dispatched editor state and the version-aware FIFO persistence coordinator.
- `776dbfa9bd535cff31dd2b55417fac0f6c322743` — updated browser regression coverage for V2 native read-only loading.
- `dcc8a8ee88cf7ca8d7f08b8fcd82ef9a22a2473f` — skip autosave when the loaded document revision already matches the coordinator's committed baseline; opening an unchanged V1/V2 workspace no longer rewrites metadata or original asset Blobs.

### Current behavior and safety boundary
- The component now loads through `persistence.load()` and dispatches schema V1/V2 into the matching discriminated editor state. Opening a document does not migrate it.
- V1 editing remains active. V1 edit, undo and redo transitions use the discriminated editor state and preserve revision parentage.
- V2 documents load natively but remain read-only in the current component. No V2 document is sent through V1 validation/editing paths, and no V2 controls are exposed yet.
- Autosaves use the persistence coordinator's FIFO queue and committed revision baseline. An unchanged loaded revision is not written again.
- The standalone coordinator's first-V2-action API still requires the caller to flush the pending 650 ms debounce before migration. No V2-only action is exposed in the UI yet; when the first such control is introduced, it must call `runFirstV2Action` with a component flush callback before committing migration plus operation.
- No FEM numerical code, solver defaults/routing, EAS5 evidence, original user Blob data, or actual IndexedDB user data changed. No deployment claim. No new branch.

### Verification on exact code head `dcc8a8ee88cf7ca8d7f08b8fcd82ef9a22a2473f`
- TypeScript validation: **SUCCESS**.
- Product browser E2E run [49723528461](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49723528461): **SUCCESS**. Product checks, full freeform-input browser checks (including V2 read-only load and Blob preservation), V2 IndexedDB transaction/rollback checks, and evidence upload all completed successfully.
- General CI run [49723528484](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49723528484): **IN PROGRESS** at last check. Unit/integration tests are running; Production bundle is pending. Do not mark the component integration verified until this run reaches SUCCESS on the exact code SHA.
- The docs-only commit that records this pending state does not change application code and is not included in the exact code SHA above.


## INPUT-02C1 — live editor integration verification closeout (2026-12-16)

**Status: C1-B DONE / VERIFIED on exact application code SHA `dcc8a8ee88cf7ca8d7f08b8fcd82ef9a22a2473f`.** This entry supersedes the preceding C1-B live-integration section that described CI as still in progress.

- General CI run [49723528484](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49723528484): **SUCCESS** on the exact application code SHA. Dependency installation, TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Product browser E2E run [49723528461](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49723528461): **SUCCESS** on the same exact application code SHA. Product checks, freeform-input browser checks including native V2 read-only loading and Blob preservation, V2 IndexedDB transaction/rollback checks, and evidence upload completed successfully.
- Live component integration is therefore verified for version-dispatched V1/V2 loading, V1 editing/undo/redo revision lineage, FIFO autosave coordination, and avoiding writes when the loaded revision is already committed.
- V2 documents remain native read-only in the live component. No V2-only UI control is enabled. First-use V1→V2 action has not yet been wired to the component's 650 ms debounce flush; it must not be exposed until the flush/save/migrate/action sequence and failure/conflict/reload cases have component-level and browser coverage.
- Current branch: `main`; no additional branch. No FEM numerical code, solver defaults/routing, EAS5 evidence, original user Blob data, or actual IndexedDB user data changed. No deployment claim.

### Next sole ACTIVE slice — INPUT-02C1-C: V2 history/action orchestration

Begin with a read-only audit of `InputWorkspace.tsx`, `editor-state.ts`, `editor-persistence.ts`, `operations-v2.ts`, and their tests. Design and test the component-level flush barrier before introducing the first V2 operation. Required ordering: cancel/drain the 650 ms debounce; await any pending save on the same FIFO persistence queue; invoke the first-use migration plus operation against the latest committed revision; only then update in-memory V2 history/state. On any flush, save, migration, or cross-tab conflict failure, keep the UI state consistent with the last committed document and do not advance the persistence baseline. Preserve V1 undo/redo behavior and V1 storage format until a V2-only operation is explicitly invoked. Keep V2 controls hidden until these tests pass. No multi-select/group/z-order UI yet, no solver/FEM changes, no deployment, and no new branch.


## INPUT-02C1-C — V2 history reducer integration (2026-12-16)

**Status: IMPLEMENTED / VERIFICATION PENDING.** Keep INPUT-02C1-C ACTIVE; do not enable V2 UI controls.

- Commit `4aef8e9a7cfc9028a467e24eef58925526b9befe`: extended the discriminated editor reducer with V2 undo/redo actions that delegate to the existing immutable V2 history functions. V2 undo/redo therefore create new revision identities and preserve parent revision lineage; wrong-mode V1/V2 actions are rejected.
- Commit `00b701898804dbad086bfae5ee218f4caeefc596`: added editor-state tests for V2 undo/redo through the discriminated reducer, including restored content, future/past transitions, revision parentage, and rejection while in V1 mode.
- Scope check from GitHub compare: exactly two files changed relative to the preceding project-state commit — `src/input/editor-state.ts` and `src/input/editor-state.test.ts`; no UI, storage, solver or FEM files changed.
- Exact-head CI run [49727427635](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49727427635): TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at last check; Production bundle pending.
- Exact-head Product browser E2E run [49727427632](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49727427632): production bundle, Playwright and Chromium/system dependencies **SUCCESS**; preview/browser checks and V2 IndexedDB transaction harness pending.
- Do not mark this slice verified until both workflows finish **SUCCESS** on the exact code SHA above.

### Next after verification
1. Add and test the component-level pending-save flush barrier: cancel the 650 ms timer, await an in-flight save for the current revision or enqueue the latest local document through the same FIFO coordinator, and propagate any save/conflict error before migration.
2. Add first-use migration + first operation state transition, retaining the migrated pre-operation V2 snapshot in V2 history so the first operation is undoable.
3. Test failure at flush, save, migration and cross-tab conflict; assert the in-memory state and persistence baseline do not advance incorrectly.
4. Only then consider exposing a minimal V2 operation control. Multi-select/group/z-order controls remain queued. No FEM/solver changes, no deployment, no additional branch.


## INPUT-02C1-C — component pending-save flush barrier (2026-12-16)

**Status: IMPLEMENTED / EXACT-HEAD VERIFICATION PENDING.** The V2 history reducer sub-slice from commits `4aef8e9` and `00b7018` is verified (CI run `49727427635` and browser E2E run `49727427632`, both SUCCESS). The following live debounce-flush work is a separate, not-yet-verified slice.

### Changes committed on main
- `52af18ecfdef79ed6613ad65b9744df178c8a58e` — added `createInputWorkspacePendingSaveFlusher`, a testable helper that cancels the component debounce, awaits an in-flight save, reads the latest snapshot, and persists only if its revision is not the committed baseline.
- `85955aacfbfa0f11242339d255cdf9df4b84a6c2` — added tests for in-flight save waiting, pending debounce save, older in-flight revision followed by a newer snapshot, and failure propagation.
- `4ec6298d7cca654e53d7e3c115ea1df3a367a133` — wired the helper into `InputWorkspace.tsx`; tracks the actual save promise and latest document/Blob snapshot refs.
- `166dd74bf22d0735fefe5921b03e3d5b5da77991` — back navigation from the V1 editor now awaits a flush; if saving fails or conflicts, it stays in the editor and displays the error rather than leaving with pending edits.
- `b0d6ea1c6b04373f36b26663e93b25293e15ef36` — browser E2E regression added for immediate back-navigation followed by reopening and verifying the just-entered text is present in IndexedDB.
- `a586bfa2e11a63c4b75c044bd254b13d70621b2d` — hardens the flusher to drain edits arriving while an earlier save is in flight, looping until the latest editor revision matches the committed baseline.
- `eea2f22a319b101e08e173f6d100207d0edd878f` — test covers a newer edit arriving during a pending save and verifies both revisions are committed in order.

### Verification status
- Exact application/code head: `eea2f22a319b101e08e173f6d100207d0edd878f`.
- General CI run [49728630675](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49728630675): TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS**; Production bundle pending.
- Product browser E2E run [49728630621](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49728630621): **SUCCESS** on the exact code head. Production build, product smoke, full input-workspace browser checks (including immediate back-navigation flush and reload verification), V2 IndexedDB transaction harness, and evidence upload all completed successfully.
- Do not mark this slice verified until both workflows are SUCCESS on this exact code head. If either fails, inspect logs and fix on `main`, then rerun.
- Scope check: only `src/input/editor-persistence.ts`, `src/input/editor-persistence.test.ts`, `src/input/InputWorkspace.tsx`, and `scripts/e2e/input-workspace.mjs` changed in this slice. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema version/store definitions, or user data were changed.
- No V2-only operation or V2 editing control is enabled yet. The component-level flush barrier is currently used for safe back navigation; the first V1→V2 migration+operation still must call this same barrier before invoking `runFirstV2Action`.
- No deployment claim. All work remains on `main`; no additional branch.

### Next after exact-head verification
1. Add a dedicated component-level first-use V2 action orchestrator. It must snapshot the latest V1 document only after the flush barrier completes, generate migration and operation revision IDs, and call `persistence.runFirstV2Action` with that exact flush callback.
2. On success, initialize V2 history with the migrated pre-operation document and commit the returned post-operation document so the first V2 operation can be undone.
3. On failure, leave the editor in V1 mode and preserve the stored V1 baseline; no partial in-memory migration.
4. Add unit and browser tests for flush failure, save failure, cross-tab conflict, successful first migration+operation, undo of the first operation, reload into native V2, and preservation of original Blob bytes.
5. Keep V2 controls hidden until these tests pass. No multi-select/group/z-order controls yet; no solver/FEM changes, no deployment, and no new branch.


## INPUT-02C1-C — pending-save flush assertion correction (2026-12-16)

**Status: TEST EXPECTATION CORRECTED / EXACT-HEAD VERIFICATION IN PROGRESS. Do not mark the component flush barrier verified yet.**

- The prior general CI run [49728630675](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49728630675) failed in exactly two assertions in `src/input/editor-persistence.test.ts`; TypeScript validation passed and 910 tests passed with 11 skipped.
- Failure diagnosis: the flusher intentionally performs a second `cancelDebounce` + `getLatestSnapshot` observation after a successful save, to detect an edit that arrived while the save was in flight. Two tests asserted only the initial snapshot and save and omitted this final verification observation.
- Corrected only those two expected event sequences in commit [c613757dece27963c18e6e260e19272b31125d3e](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/commit/c613757dece27963c18e6e260e19272b31125d3e). No production code changed in this correction.
- Exact-head CI run [49739038359](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49739038359): TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at this update; Production bundle pending.
- Exact-head Product browser E2E run [49739038285](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49739038285): **SUCCESS**. Production build, product browser checks, freeform-input browser checks, V2 IndexedDB transaction harness and evidence upload completed successfully.
- Do not mark the flush-barrier slice verified until the general CI run also completes **SUCCESS** on the exact application code SHA `c613757dece27963c18e6e260e19272b31125d3e`.
- The only application-file change in the correction commit is the two test expectation lines in `src/input/editor-persistence.test.ts`. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema, or user data changed. No deployment claim. Work remains on `main`; no branch created.
- After CI success, continue with the first-use V2 action orchestrator. Before any V2 control is exposed, add a component transition lock that blocks concurrent V1 edits from the start of flush through migration/action completion; compute the migrated pre-operation V2 snapshot from the exact post-flush V1 snapshot using the pure migration function; atomically persist migration+operation through the coordinator; then initialize V2 history with the migrated snapshot and commit the returned post-operation document. On any failure, retain V1 in-memory state and the last committed persistence baseline. Add tests for flush/save/migration/cross-tab failures, first-operation undo, reload into native V2, and original Blob preservation.


## INPUT-02C1-D — first-use V2 action orchestration foundation (2026-12-16)

**Status: IMPLEMENTED / TYPECHECK SUCCESS / UNIT+INTEGRATION CI PENDING. Not yet verified. No V2 UI control exposed.**

- Added `src/input/first-v2-action.ts` with `runInputWorkspaceFirstV2Action`: acquires a caller-supplied synchronous transition lock, flushes pending V1 saves, checks the active V1 editor revision against the latest snapshot, computes the deterministic V1→V2 migrated pre-operation document, validates the requested operation locally before storage mutation, then calls the persistence coordinator's atomic migration+operation path. Only after persistence succeeds does it initialize V2 history from the migrated pre-operation document and commit the returned operation result, making the first V2 operation undoable. Blob Map is passed through unchanged; original Blob objects are not modified.
- Added `src/input/first-v2-action.test.ts` covering successful migration+operation, first-operation undo, native V2 reload, original Blob identity/bytes, flush failure, cross-tab conflict, stale snapshot rejection and duplicate-transition rejection.
- Exported the inferred coordinator type from `src/input/editor-persistence.ts` for the orchestration contract.
- Initial exact-head CI on commit `43c545e5959d07e28ace04a9259cdb76d1bfd3b0` failed TypeScript validation due overly narrow mock types and state narrowing in the new test. These were corrected in commits `d7de20dc35db62c38f9c51f5096ac855d1bfd3b0` and `66fb974cbd56f631a65b63bb613055005d72d731`; no production FEM code was changed.
- Exact application code head: `66fb974cbd56f631a65b63bb613055005d72d731`. CI run [49779787201](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49779787201): TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at this update; Production bundle pending.
- Exact-head Product browser E2E run [49779787300](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49779787300): **SUCCESS**. Production build, product smoke, full freeform-input browser checks and V2 IndexedDB transaction harness completed successfully.
- This is an orchestration foundation, not yet wired into `InputWorkspace.tsx`; the caller-supplied lock has not yet been connected to all component editing paths. Do not expose a V2 action control until component-level locking is integrated and verified, including asynchronous file-import completion paths. UI remains V2 read-only.
- No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema, or actual user data changed. No deployment claim. All changes remain on `main`; no branch created.

## INPUT-02C1-D1 — component transition lock integration (2026-12-16)

**Status: IMPLEMENTED / TYPECHECK SUCCESS / UNIT+INTEGRATION CI PENDING / PRODUCT BROWSER E2E PENDING. Not yet verified. No V2 UI control exposed.**

- Added `src/input/editor-transition-lock.ts` and `src/input/editor-transition-lock.test.ts`. The lock is synchronous, single-owner, rejects concurrent acquisition, and returns an idempotent release callback.
- Integrated the lock boundary into `src/input/InputWorkspace.tsx`:
  - V1 content revision, undo and redo paths refuse mutation while the transition lock is held.
  - Pointer input is blocked while locked.
  - Transition acquisition is refused while a pen stroke, pan, drag, resize, pinch/touch pointer, or asynchronous file import is active. This prevents a migration snapshot from racing a pending interaction or import.
  - File imports are counted from event entry through all asynchronous storage/bitmap work and decremented in `finally`, including early-return and error paths.
  - Back navigation now acquires the same transition lock before flushing pending saves. If a gesture/import is active, it stays in the editor and asks the user to retry; if flush fails, it stays in the editor and reports the save error. Release is idempotent.
- Commits on `main`: helper `42a2f9fe2085c42b6dfc220eda3a8eb4152baa01`; helper tests `28dbdceb67106c180e744175d9ae969856e8eb82`; component guards `31a7ce7a55bab1ea4b11733994acc152667cdb51`; back-navigation lock `ae479c5637bbc90da4227f6ec984835cf25c0109`.
- Exact application code head: `ae479c5637bbc90da4227f6ec984835cf25c0109`.
- General CI run [49780620966](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49780620966): dependency install and TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at this update; Production bundle pending.
- Product browser E2E run [49780621088](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49780621088): application dependency install and Production build **SUCCESS**; Playwright browser/system setup **IN PROGRESS**; product, freeform-input and IndexedDB browser checks pending.
- The lock primitive and component guard are foundations only. `runInputWorkspaceFirstV2Action` is not yet wired to a V2 control; V2 remains read-only. Do not expose a V2 operation until component-level lock acquisition is passed into the orchestrator and browser tests cover active pointer and in-flight file-import races.
- Scope is limited to the input workspace component and the new lock helper/tests. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema, original Blobs or actual user IndexedDB contents changed. No deployment claim. Work remains on `main`; no branch created.


## INPUT-02C1-D1 — exact-head verification closeout (2026-12-16)

**Status: DONE / VERIFIED on exact application code SHA `ae479c5637bbc90da4227f6ec984835cf25c0109`.**

- General CI run [49780620966](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49780620966): **SUCCESS** on the exact application code SHA. Dependency installation, TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Product browser E2E run [49780621088](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49780621088): **SUCCESS** on the same exact application code SHA. Production build, Playwright/Chromium setup, product browser checks, freeform-input browser checks, V2 IndexedDB transaction browser checks, and evidence upload all completed successfully.
- The two failure notification emails received at 2026-12-16 10:53 UTC refer to commit `d7de20dc35db62c38f9c51f5096ac855d1bfd3b0`, not the current application code head. Their TypeScript failure was confined to three test assertions that accessed `history` on the V1/V2 union without preserving the V2 narrowing. That commit is not the current `main` head; the current branch head is a docs-only commit whose parent is the verified application code SHA above. No duplicate code change or rerun is needed for those stale notifications.
- Current branch remains `main`; no branch created. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema, original Blobs, or actual user IndexedDB contents changed in this verification closeout. No deployment claim.
- Next technical slice remains wiring `runInputWorkspaceFirstV2Action` into the component only after the active-gesture and in-flight-import race coverage is complete; keep V2 UI controls hidden until that integration and browser verification pass.


## INPUT-02C1-D2 — live first-use V2 action adapter

**Status: DONE / VERIFIED on exact application code SHA `11c0b88d393eda475ebd0d9541cfc003c0c283fd`.**

- The live `InputWorkspace.tsx` adapter invokes `runInputWorkspaceFirstV2Action` through an optional programmatic callback. No V2 UI control or automatic migration is exposed yet.
- The adapter uses the component's synchronous transition lock, pending-save flush barrier, latest committed document/Blob snapshots, shared persistence coordinator, and commit callbacks. The first V2 operation is atomic with V1→V2 migration; V2 editor state/history is committed only after persistence succeeds.
- Synchronous editor-state and Blob refs are updated at the component commit boundary. File import reads the latest committed document/Blob map after asynchronous preflight and commits Blob refs before releasing the import counter.
- The transition gate now rejects active file imports, pointer gestures (stroke/pan/drag/resize/pinch/active pointers), and uncommitted text/inspector drafts. The gate predicate and unit tests explicitly cover each category.
- Browser IndexedDB harness exercises the first-use orchestrator, refusal for active-pointer/import/pending-draft conditions, successful migration plus first operation, first-operation undo through the V2 history reducer, native V2 reload, and preservation of original Blob bytes. This is a harness-level browser integration; it does not yet exercise a visible V2 control through the rendered editor UI.
- Exact-head CI run [49786066688](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49786066688): **SUCCESS**. Dependency installation, TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Exact-head Product browser E2E run [49786066647](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49786066647): **SUCCESS**. Production build, product browser checks, freeform-input browser checks, V2 IndexedDB transaction harness, and evidence upload all completed successfully.
- Application code SHA is `11c0b88d393eda475ebd0d9541cfc003c0c283fd`; docs-only status update follows separately. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema, original Blobs, actual user IndexedDB contents, or deployment were changed. All work remains on `main`; no branch created.
- Next: add one minimal, explicitly user-triggered V2 operation control and a rendered-component browser test that proves the UI calls the adapter, refuses migration with an uncommitted draft/gesture/import, and exposes V2 undo only after the operation succeeds. Keep other V2 controls hidden until each is tested.


## INPUT-02C1-D3 — revision-safe subsequent V2 persistence (2026-12-16)

**Status: IMPLEMENTED / TYPECHECK SUCCESS / UNIT+INTEGRATION CI IN PROGRESS / PRODUCT BROWSER E2E PENDING. Not yet verified. No V2 UI control exposed.**

- Application changes on `main`:
  - `3027b24c74df72925834fc9ad038733f49031f9a` — added `applyStoredInputWorkspaceV2Operation`, a metadata-only IndexedDB read/write transaction for already-V2 documents. It rejects missing workspaces, identity mismatch, non-V2 schema, and stale expected revision; it applies the immutable operation and writes the new document in the same transaction. The assets store is not opened.
  - `74d1b6eeb25e1ea3721b29b5d041e635e5d94b00` — added `runV2Operation` to the FIFO persistence coordinator. It awaits the caller's pending-save flush, serializes with autosaves and other operations, checks that a committed baseline exists, and advances the baseline only after the atomic storage operation succeeds.
  - `289340394d0f751b5cf4498d304c50f92515a6b8` — added coordinator tests for successful subsequent V2 operation, flush failure, and cross-tab conflict without baseline advancement.
  - `070a74381904f2dccd6dc65386a46fd56879ea3e` and `747844652099e3a2a50952eecd90d4c96af720ca` — extended browser IndexedDB harness to test subsequent V2 revision parentage, stale second-tab rejection, reload, and preservation of original Blob bytes.
- Exact application code head: `747844652099e3a2a50952eecd90d4c96af720ca`.
- Exact-head CI run [49790889101](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49790889101): dependency install **SUCCESS**; TypeScript validation **SUCCESS**; unit/integration tests **IN PROGRESS** at this update; production bundle pending.
- Exact-head Product browser E2E run [49790889175](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49790889175): **PENDING** at this update.
- Scope is limited to input workspace storage/persistence and tests. No UI control, FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema version/store definitions, original Blobs, actual user IndexedDB contents, or deployment changed. Work remains on `main`; no branch created.
- Next closeout: wait for both exact-head workflows. Repair any failing step before marking D3 verified. Only after exact-head CI and browser E2E both succeed, begin integrating V2 operations into the live editor and add rendered-component coverage.


## INPUT-02C1-D3 — exact-head verification closeout (2026-12-16)

**Status: DONE / VERIFIED on exact application code SHA `747844652099e3a2a50952eecd90d4c96af720ca`.** This supersedes the earlier D3 entry that recorded CI and browser E2E as pending.

- Exact-head general CI run [49790889101](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49790889101): **SUCCESS**. Dependency installation, TypeScript validation, unit/integration tests, and Production bundle all completed successfully.
- Exact-head Product browser E2E run [49790889175](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49790889175): **SUCCESS**. Production build, Playwright/Chromium setup, product checks, freeform-input checks, V2 IndexedDB transaction/rollback/stale-first-use checks, subsequent V2 operation revision checks, reload, original Blob preservation, and evidence upload all completed successfully.
- Verified behavior: subsequent V2 operations use a metadata-only atomic workspace transaction, reject stale expected revisions, serialize through the existing FIFO persistence coordinator, flush pending saves first, and advance the persistence baseline only after the storage operation succeeds.
- No V2 UI control is exposed yet. D3 verifies persistence/coordinator and browser harness behavior; it does not claim rendered-component integration of subsequent V2 editing.
- No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema version/store definitions, original Blobs, actual user IndexedDB contents, or deployment changed. Work remains on `main`; no branch created.

### Next sole ACTIVE slice — INPUT-02C1-E: live V2 operation integration

Perform a narrow read-only audit, then integrate the existing `runV2Operation` persistence path with the live V2 editor state/history. Required behavior:
1. Native V2 workspaces load into V2 mode and remain unmodified on open.
2. A V2 edit must acquire the same transition lock, flush/cancel the component debounce and await in-flight saves, then call the revision-checked FIFO persistence operation.
3. Commit the returned persisted document to V2 history only after storage succeeds; do not optimistically advance UI history or the persistence baseline on failure/conflict.
4. V2 Undo/Redo must also be persisted as new revision-checked operations (not merely local history changes), preserving parent revision lineage and allowing reload to recover the visible state.
5. Keep V1 editing, undo/redo and migration semantics unchanged. Do not expose a user-facing V2 control until a rendered-component browser test proves success, failure/conflict handling, undo/redo and reload.
6. Start with one minimal reversible operation suitable for a rendered UI test; keep groups, source-region and spatial-relationship controls hidden until each is separately tested.
7. Preserve original Blob bytes and the assets store; no FEM/solver changes, no deployment, and no new branch.



## INPUT-02C1-D4 — live V2 editor integration and verification (2026-12-16)

**Status: DONE / VERIFIED on exact application code SHA `9bad73805e28572de465227da19d38564f26f601`.** This supersedes the earlier D3 “Next sole ACTIVE slice — INPUT-02C1-E” note: the live V2 editor integration is now complete for the deliberately narrow layer-ordering operation.

### Implemented
- Added revision-safe persisted V2 history restore in `src/input/storage.ts`: Undo/Redo writes a new child revision in a metadata-only atomic `WORKSPACES` transaction; it checks schema, workspace identity, expected stored revision, target validity, and parent/next-revision lineage. It does not open or modify `ASSETS`.
- Added `runV2HistoryRestore` to the FIFO persistence coordinator. It flushes pending saves, serializes with other writes, and advances the stored-revision baseline only after the transaction succeeds.
- Added `runInputWorkspaceV2EditorAction`: acquire the shared editor transition lock, flush pending debounce/in-flight saves, verify native V2 mode, persist the operation or history restore, and only then commit the returned state to editor history. Errors/conflicts leave editor history uncommitted; the lock is released in `finally`.
- Connected the live `InputWorkspace.tsx` V2 branch to a deliberately small UI: reorder a layer (set-z-order), Undo and Redo. V2 workspaces still load natively without migration or write-on-open. The old V1 canvas/editing controls are not exposed for V2 documents.
- Added rendered browser coverage for the V2 layer list, initial disabled history controls, persisted layer reorder, Undo/Redo each as a new child revision, reload recovery, cross-tab conflict visibility/non-overwrite, and preservation of original Blob bytes.
- Groups, source-region editing, spatial-relationship editing, OCR/recognition, and solver integration remain out of scope and are not exposed by this slice.

### Exact-head verification
- General CI [49812626971](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49812626971): **SUCCESS** on exact SHA `9bad73805e28572de465227da19d38564f26f601`. Dependency install, TypeScript validation, unit/integration tests, and production bundle all passed. Vitest: **136 test files passed, 11 skipped; 933 tests passed, 11 skipped**.
- Product browser E2E [49812627041](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49812627041): **SUCCESS** on the same exact SHA. Production build, product smoke, freeform-input browser checks, rendered V2 editor interactions, V2 IndexedDB transaction harness, and evidence upload all passed.
- Relevant D4 commits: `5524c06a8d2d707127ee6a1239011e3b067b2e94`, `623b5701ba252428f7a08645754f5fe1ee7d68a4`, `e1c56e4efd4af7823520c7124075ac1c2515b25d`, `1d235ac328aaacafb4e832aa3636a41271ec5db4`, `d37f722f677af1f3c7227c4f83fef485a2532f24`, `ab65a8a9466ea3601c90af2911f55e8906701079`, `c2887ae5ef2da4fdad7a673f23a2ca905fdbab96`, and `9bad73805e28572de465227da19d38564f26f601`.
- All work remains on `main`; no branch created and no deployment performed. No FEM numerical kernels, solver defaults/routing, EAS5 evidence, IndexedDB schema/store definitions, original user Blobs, or actual user IndexedDB contents were changed.

### Next
D4 is closed. Before exposing any additional V2 features, add and verify each one separately (groups, source regions, spatial relationships). Do not infer engineering meaning from visual groups/relations, and do not connect these organization records to FEM loads, supports, constraints, or solver input without a separately specified and validated reconstruction stage.


## INPUT-02C1-D5 — Groups (2026-12-16)

**Status: DONE / IMPLEMENTED / VERIFIED.** D5 is closed on exact application code SHA `75e94520508759251809af8556a3f147837aed7e`. The two explicit product decisions were approved before implementation: safe deletion blocks on spatial/provenance references; new group labels must be valid while legacy unnamed groups remain compatible.

### Verified baseline and commits
- D4 baseline application SHA: `9bad73805e28572de465227da19d38564f26f601`.
- D5 implementation commit: `f1cac120c5cde4cbc86da4d271b44b694897ce53`.
- D5 TypeScript repair/verification commit: `75e94520508759251809af8556a3f147837aed7e`.
- General CI [49825965107](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49825965107): **SUCCESS** on exact SHA `75e94520508759251809af8556a3f147837aed7e`. TypeScript validation and production bundle passed. Vitest: **136 test files passed, 11 skipped; 937 tests passed, 11 skipped**.
- Product browser E2E [49825965220](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49825965220): **SUCCESS** on the same exact SHA. Product smoke, V1/freeform input regression coverage, rendered V2 group interactions, IndexedDB transaction harness and evidence upload passed.
- Rendered D5 browser evidence included:
  - `v2-groups:create-persists-group-and-memberships-as-one-revision`
  - `v2-groups:rename-persists-trimmed-label`
  - `v2-groups:add-selected-items-in-one-atomic-operation`
  - `v2-groups:remove-membership-respects-minimum-size`
  - `v2-groups:undo-redo-persist-membership-as-child-revisions`
  - `v2-groups:delete-removes-only-group-and-membership-records`
  - `v2-groups:reload-recovers-group-memberships-and-original-blob`
  - `v2-groups:aborted-transaction-rolls-back-document-and-preserves-blob`
  - `v2-groups:cross-tab-conflict-does-not-overwrite-group-state`
- The E2E run reported no page errors, console errors or failed requests.

### Implemented behavior and accepted decisions
1. Reused the existing V2 `groups` and `groupMemberships` schema. No IndexedDB schema version, object-store definition or migration changed.
2. New groups require a trimmed label of 1–80 characters. Existing persisted groups whose label is omitted remain valid and display as legacy unnamed groups; they can be renamed.
3. Added the immutable `rename-group` operation and atomic batch `add-group-memberships` operation.
4. Preserved overlapping membership: one canvas item may belong to multiple groups. Nested groups are not included.
5. Kept the minimum-two-members invariant. UI explains why a member cannot be removed when only two remain; the user must explicitly delete the group instead.
6. Group deletion is rejected if any spatial relationship or provenance record references the group. It no longer silently removes relationships. A successful deletion removes only the group and its membership records; it preserves canvas items and assets.
7. Added multi-selection to the existing V2 layer list and minimal create, rename, add-members, remove-membership and delete controls. Grouping remains organizational metadata only; it does not infer engineering meaning or connect groups to loads, supports, constraints or FEM input.
8. Every group mutation uses `runInputWorkspaceV2EditorAction`, the shared transition lock, pending-save flush, FIFO revision-checked persistence and commit-after-storage-success behavior. Undo/Redo persist as new child revisions.
9. Added unit tests for label validation/legacy compatibility, rename, batch membership, overlapping membership, minimum-size enforcement, safe deletion against spatial/provenance references and immutable revision lineage.
10. Added rendered browser tests for create/rename/add/remove/delete, persisted Undo/Redo, reload recovery, aborted transaction rollback, stale-tab conflict rejection and original Blob byte preservation.

### Scope protection
- Work remained on `main`; no branch created and no deployment performed.
- No V1 editing or migration behavior changed.
- No actual user IndexedDB data was inspected or modified. Browser tests used isolated test profiles and fixtures.
- No original user Blob bytes or `ASSETS` store records were written, transformed or deleted.
- No FEM numerical kernels, solver defaults/routing, EAS5 evidence, OCR, source-region or spatial-relationship UI, or solver semantics changed.

### Next
D5 is closed. The next input-workspace slice is **D6 — Source Regions**, to be separately audited, designed and tested. Keep the master scientific/engineering roadmap and the FEM track progressing in parallel; D6 must not become a prerequisite for numerical FEM validation.


## INPUT-02C1-D6A — Image Source Regions (2026-12-16)

**Status: DONE / IMPLEMENTED / VERIFIED.** D6-A is closed on exact tested main head `ad88890dac32c6379d8c859afd320f3ea9af30ba`. The application feature implementation is in `c4c40269b42b4be3099f020d5b35c6bb9875f94a`; subsequent commits `1b1cccdba8b778f5e2d0409a64b85311f882bd35`, `db97fa81d933ddef8d2fd50c62cbeb5c983be20a`, `4b2c58040449656949f5c5bddaf51623d9964aba`, and `ad88890dac32c6379d8c859afd320f3ea9af30ba` corrected the isolated browser fixture/selector assertions without changing the source-region application behavior.

### Implemented
- Added image-reference selection and a source-region editor using the image's exact original pixel dimensions.
- Source-region polygons use normalized coordinates; users can add vertices and drag/edit vertices through pointer interaction.
- Added create/update, select/list, and delete flows for source regions.
- Schema validation rejects invalid/self-intersecting polygons.
- Deletion is blocked when a region is referenced by spatial relationships or provenance records.
- All changes use the existing V2 editor transition lock, pending-save flush, FIFO revision-checked persistence, atomic metadata-only storage and commit-after-success history behavior. Undo/Redo persist as child revisions.
- Source regions remain visual/source metadata only. They do not infer engineering semantics or modify FEM inputs, loads, supports, constraints or solver state.
- No IndexedDB schema migration or object-store change was introduced.

### Exact-head verification
- Exact tested main head: `ad88890dac32c6379d8c859afd320f3ea9af30ba`.
- General CI [49845026299](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49845026299): **SUCCESS**. TypeScript validation, unit/integration tests and production bundle all passed. Vitest: **136 test files passed, 11 skipped; 938 tests passed, 11 skipped**.
- Product browser E2E [49845026394](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49845026394): **SUCCESS**. Product smoke, freeform-input browser checks, source-region rendered interactions and V2 IndexedDB transaction harness all passed.
- Browser evidence included source-region creation with normalized polygon persistence, vertex drag preserving region identity, Undo/Redo/reload recovery, metadata-only deletion, and preservation of original Blob bytes. The wider harness also verified storage rollback, stale-tab rejection, group behavior, and original asset preservation.
- Browser report: HTTP 200; no page errors, console errors or failed requests. Mobile viewport checked at 390×844.
- Artifact [product-browser-e2e, ID 17023375602](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49845026394/artifacts/17023375602), retained through 2027-01-15.
- Production bundle emitted a non-blocking chunk-size warning for the 695.39 kB main JS chunk (197.35 kB gzip). Build succeeded; this is a future performance/code-splitting observation, not a D6-A test failure.

### Scope protection
- Work remained on `main`; no branch created and no deployment performed.
- Browser checks used isolated fixtures/profiles. No actual user IndexedDB contents or original user Blob bytes were modified.
- No FEM numerical kernels, solver defaults/routing, EAS5 qualification evidence or engineering reconstruction semantics changed.

### Next sole ACTIVE slice — D6-B: PDF Page Source Regions
Perform a read-only audit and design for selecting PDF pages and defining source regions in page coordinates. Preserve the same metadata-only, revision-safe persistence and original PDF/Blob bytes. Verify page indexing, coordinate transforms/rotation, multi-page identity, undo/redo, reload, deletion guards and browser rendering before enabling the feature. Do not start D7 spatial relationships until D6-B is independently verified. Keep FEM numerical validation moving independently; D6 must not block it.


## INPUT-02C1-D6B — PDF Source Regions: audit and design (2026-12-16)

**Status: AUDIT/DESIGN DONE; IMPLEMENTATION is the sole ACTIVE slice.** Read-only audit completed on the verified D6-A baseline. Design record: `docs/d6-b-pdf-source-regions-design-fa.md`, committed as `df1eba0ac0497799d2bca9b6fae7da5818448798`. No application code, dependencies, IndexedDB data, Blobs or solver code changed during this audit/design step.

### Repository audit findings
- `InputAssetReference.pageCount` is already optional in V1/V2 asset metadata.
- V2 schema already has a preliminary `pdf-visible-page` source-frame type with zero-based `pageIndex`, MediaBox/CropBox fields, rotation, UserUnit and top-left normalized coordinates. Unit tests validate only a synthetic metadata object; there is no real PDF parser/render test.
- The V2 source-region UI currently filters to `image/*`, requires `pixelSize`, and saves only `image-pixels`. No PDF page selector, renderer or page-specific region list exists.
- V1 file attachment accepts PDF as a Blob but does not parse it or populate `pageCount`. Current browser tests verify only the PDF attachment card, not PDF rendering.
- Existing V2 source-region operations and persistence already provide immutable revisions, metadata-only atomic writes, persisted Undo/Redo and reference-safe deletion. D6-B should reuse them.

### Design decisions
1. Use exact-pinned `pdfjs-dist@6.5.438`, loaded lazily; bundle a matching local worker and use the legacy build for the Safari path. Keep PDF.js out of the initial application bundle. Align the Node engine floor with the package requirement (22.13+); validate the CI Node 22 runtime.
2. Use PDF.js public `PDFPageProxy.view` as the visible page bounds, plus `rotate`, `userUnit` and `getViewport`. The public API describes `view` as the visible page portion; it does not expose raw MediaBox and CropBox as two independent public values. Do not fabricate those two fields from one visible rectangle. Replace the preliminary schema's dual-box assumption with an accurately named `visibleBox` frame (or retain explicit backward compatibility if any real stored PDF regions are discovered).
3. Store page indexes zero-based in the workspace; convert to PDF.js's one-based page number only at the API boundary. Persist rotation/UserUnit and normalized coordinates relative to the visible page after rotation, top-left origin. Use PDF.js viewport transforms; no hand-coded rotation math.
4. Render only the selected page, cancel superseded render tasks, release PDF.js resources on page/document changes, and keep the original PDF Blob immutable. No raster replacement, OCR, text extraction, engineering semantics or FEM integration in D6-B.
5. Filter and display regions by both `assetId` and `pageIndex`. Preserve the existing metadata-only operations, Undo/Redo, revision safety and relationship/provenance deletion guards.
6. Verify multi-page PDFs, non-zero visible-box origins, 0/90/180/270 rotation, page-index boundaries, normalized-coordinate round trips, reload, reference-safe deletion and byte-for-byte original Blob preservation. Run Chromium and WebKit browser coverage, followed by manual iPhone Safari acceptance; PDF.js documents Safari 18+ as mostly supported on its legacy build, with no main automated Safari matrix.

### Next implementation steps
- Implement the `visibleBox` source-frame contract and unit tests.
- Add a lazy PDF.js helper with a locally bundled, version-matched worker and explicit load/render/cancel/destroy lifecycle.
- Add PDF page selection and page-specific polygon overlay in the V2 source-region UI.
- Add real multi-page/rotated PDF fixtures and browser tests for persistence, Undo/Redo, reload, deletion guards and original Blob byte preservation.
- Do not mark D6-B complete until exact-head CI and browser E2E pass. Do not start D7 until D6-B is verified. FEM validation remains independent and must continue in parallel.


## D6-B implementation progress — PDF.js loader (2026-12-16)

**Status: IMPLEMENTATION IN PROGRESS; PDF viewer and page-region UI are not yet implemented.**

- Added `src/input/pdfjs-loader.ts` in commit `5a30effbf3b4025485aa28fefa47e21c8d95bbbd`.
- PDF.js `6.5.438` is loaded dynamically from the pinned local dependency. Matching legacy parser and renderer worker assets are bundled locally; no CDN worker URL is used.
- `openPdfBlob` reads a byte copy from the original Blob; the stored Blob is not modified.
- `preparePdfPage` accepts a zero-based workspace page index, converts to PDF.js one-based page number, uses PDF.js page geometry/viewport, and caps the rendered canvas at 8,000,000 pixels by default.
- `startPdfPageRender` returns the cancellable PDF.js render task; `destroyPdfDocument` releases document resources.
- TypeScript validation passed on the commit. Product browser E2E run [49860017288](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49860017288) completed SUCCESS, including existing product/freeform/V2 storage checks; it does not yet test PDF rendering.
- General CI [49860017163](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49860017163) was still running its unit/integration test step at the time of this note.
- The current V2 source-region UI still filters to image assets only. No PDF page selector, canvas renderer, PDF-specific overlay, or PDF browser test has been added. D6-B remains open.
- Next: complete CI; implement the PDF-specific V2 source-region editor using the new loader; add real multi-page and rotated PDF fixtures; verify page-specific regions, undo/redo, reload, deletion guards and byte-for-byte Blob preservation in Chromium/WebKit; then update this record with exact-head evidence. Manual iPhone Safari acceptance remains required.

## D6-B implementation progress — PDF source-region editor (2026-12-16)

**Status: PDF page selection, rendering and source-region interactions IMPLEMENTED; exact-head CI and Chromium browser E2E VERIFIED. D6-B remains open pending WebKit/iPhone Safari acceptance and final performance review.**

- Exact tested main head:  b8670aeb83593d15ead6dc508d1ff683587c64fb.
- PDF.js 6.5.438 remains pinned and dynamically imported. Matching local parser and renderer worker assets are bundled; no CDN dependency is used.
- Added real PDF page selection/rendering and a page-specific normalized polygon overlay in the V2 source-region workspace. Only the selected page is rendered; page index is zero-based in the workspace.
- Geometry is based on PDF.js visible-page bounds, rotation, UserUnit and viewport transforms. The persisted frame uses visibleBox; it does not pretend the public page.view API independently supplies MediaBox and CropBox.
- PDF region selection state is isolated from image-region selection. Undo/delete invalidation clears stale selected-region state.
- PDF regions remain visual source metadata only. Operations reuse the existing V2 revision-safe editor action pipeline and metadata-only IndexedDB persistence. Original PDF Blob bytes remain unchanged.

### Exact-head verification
- General CI [49864578917](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49864578917): **SUCCESS** on exact head b8670aeb83593d15ead6dc508d1ff683587c64fb. TypeScript validation and production bundle passed. Vitest: **137 test files passed, 11 skipped; 951 tests passed, 11 skipped**.
- Product browser E2E [49864579003](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49864579003): **SUCCESS** on the same exact head. Product browser, freeform-input browser and V2 IndexedDB transaction harness all passed.
- PDF-specific rendered browser evidence included:
  - real first-page PDF rendering;
  - a rotated page with a non-default visible CropBox frame and persisted region;
  - multi-page regions remaining scoped to their own page;
  - Undo/Redo, reload recovery and byte-for-byte original PDF Blob preservation;
  - editing a persisted page-2 polygon after reload while preserving its stable region ID;
  - deleting only the page-2 region while preserving the page-1 region and original PDF Blob bytes.
- The wider E2E harness also passed image source regions, groups, storage rollback, stale-tab conflict handling, mobile layout and existing freeform regressions. Browser report: HTTP 200, viewport 390×844, **no page errors, console errors or failed requests**.
- V2 IndexedDB transaction harness: rollback, atomic first-use migration, stale-action rejection, transition-gate behavior, undo/reload, and original Blob byte preservation all passed.
- Evidence artifact [product-browser-e2e, ID 17031330553](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49864579003/artifacts/17031330553), retained through 2027-01-15.

### Remaining acceptance and performance work
- Chromium automated coverage is green. WebKit automated coverage and manual iPhone Safari acceptance have **not** yet been completed; keep D6-B open until browser compatibility is checked.
- Production build succeeds and PDF.js stays outside the initial application chunk. The build emits separate local assets: PDF renderer worker about 424 kB, PDF parser worker about 2.44 MB, and lazy PDF module about 500 kB. The main application JS chunk is about 709 kB (201 kB gzip), triggering Vite's non-blocking >500 kB chunk warning. Record this as a performance/code-splitting follow-up; do not hide it by merely raising the warning threshold.
- No deployment, branch creation, real-user IndexedDB mutation, original Blob rewrite, or FEM numerical-kernel change was made.

### Next
1. Inspect the final PDF editor and test instrumentation for cleanup; keep only diagnostics that materially improve regression detection.
2. Run WebKit browser coverage if supported by the current CI setup, and document the result.
3. Perform manual iPhone Safari acceptance for PDF open, page switch, region drawing/editing, Undo/Redo and reload.
4. Review the initial application chunk warning and PDF worker asset delivery without compromising lazy loading or local/offline behavior.
5. Only after these checks, close D6-B and begin D7 Spatial Relationships. Keep FEM numerical validation independent and progressing.


## D6-B WebKit IndexedDB save diagnostic — 2026-12-17

**D6-B remains ACTIVE; WebKit compatibility is NOT VERIFIED.** The previous Chromium/WebKit E2E run has now completed and produced a useful failure trace.

- Run [49895183458](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/49895183458), job `153766403054`, completed **FAIL** at the WebKit freeform-input save check. Chromium product/freeform checks passed. The isolated IndexedDB diagnostics passed in both Chromium and WebKit for open, scalar put/get, PDF Blob put/get, multi-request atomic transaction and close.
- The application-level WebKit trace shows the first workspace read and an earlier complete write transaction succeeding. In the next readwrite transaction, the workspace record put succeeded, then an `assets` store put request failed with `UnknownError`; the transaction emitted `error`/abort and the UI remained in `saving`. There were no page errors, console errors or failed network requests.
- This rules out a blanket inability to use IndexedDB or store ordinary PDF Blobs in the tested WebKit environment. It does **not** yet identify which asset record or Blob property caused the failing request, and it does not prove a PDF.js worker or WebKit engine defect.
- Diagnostic-only commit `5a73cd5dc4afc4eeb97d21ecf16e640e3ca4491b` extends the WebKit E2E trace to record safe metadata for each `assets.put` request (record ID, filename, MIME type, Blob tag/constructor/size/type and request/transaction error messages). It does not record file contents and does not change application behavior.
- Exact-head WebKit E2E using this richer instrumentation is still **PENDING**. The next action is to run the Product browser E2E workflow on this commit, inspect the failing asset metadata, then isolate that specific record/Blob in a minimal test before considering any application fix.
- Preserve the current atomic workspace+asset transaction, FIFO queue, revision checks, Undo/Redo, original Blob bytes and rollback guarantees. Do not split transactions, replace IndexedDB, add automatic retries, or mask the error with a longer timeout without evidence. No FEM/solver changes, no deployment, no branch, and no real-user IndexedDB data was touched.
