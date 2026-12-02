# Civil benchmark and evidence index

**Reviewed:** 2026-12-02  
**Branch:** `main`  
**Purpose:** one navigation point for benchmark definitions, automated test locations, production workflow runs and retained machine-readable artifacts. This is an evidence index, not a combined scorecard or qualification certificate.

## 1. How to read this index

Civil keeps three evidence channels distinct:

1. **Ordinary CI** checks TypeScript, unit/integration tests and production bundling. It does not automatically execute every opt-in production study.
2. **Dedicated evidence workflows** run longer benchmark studies and retain JSON/log artifacts. Their exact input parameters, source commit, run ID and artifact must be reviewed together.
3. **Benchmark definitions and interpretation documents** state the mathematical reference, QoI, sampling convention, assumptions and limitations. A green workflow does not override those limitations.

The same benchmark may have several runs. Prefer the latest run that matches the current implementation and exact documented protocol; do not combine preliminary and strengthened formulations or pool distinct mesh families.

## 2. Benchmark catalogue

| Benchmark ID | Problem / formulation | Primary QoI and reference | Test / definition | Interpretation boundary |
|---|---|---|---|---|
| CST-PATCH | CST plane-stress/plane-strain affine patch | Constant strain/stress and reactions / exact affine field | `src/fem/plane-stress-cst.test.ts`, `src/fem/plane-strain-cst.test.ts` | Code verification for affine fields, not general stress-gradient accuracy |
| CST-MMS | CST plane stress and plane strain | Relative displacement L2 error / exact manufactured field | `src/fem/benchmarks/cst-manufactured-solution.test.ts` | Solution verification for named regular mesh sequence; not experimental validation |
| Q4-PATCH | Standard Q4 affine, skew and distorted patches | Displacement, stress and reactions / exact affine field | `src/fem/q4-element.test.ts`, `src/fem/plane-stress-q4.test.ts` | Tests mapping/patch consistency for named geometries |
| Q4-MMS | Q4 plane stress and plane strain | Relative displacement L2, energy and stress norms / exact manufactured field | `src/fem/benchmarks/q4-manufactured-solution.test.ts` | Exact field and mesh sequence are case-bounded |
| Q4-COOK | Standard Q4 and alternative Q4 formulations; Q8 numerical comparison | Loaded-edge midpoint vertical displacement / published Cook membrane reference; stress tensor/energy comparisons against finite Q8 reference | `src/fem/benchmarks/q4-cook-membrane.test.ts`, `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` | Q8 reference is numerical, not exact; not an independent-software or experimental validation |
| Q4-KIRSCH | Q4 circular-hole mesh | Fixed physical ring hoop stress / infinite-plate Kirsch field | `src/fem/benchmarks/q4-kirsch.test.ts` | Finite domain and faceted hole differ from infinite analytical domain |
| Q4-INGLIS | Q4 elliptical-hole stress concentration; CST cross-check; adaptive strategies | `sigma_yy` at fixed physical major-axis points / Oore & Oore analytical field | `src/fem/benchmarks/q4-inglis-ellipse.test.ts`, `q4-inglis-adaptive*.test.ts`, `docs/benchmark-comparison-matrix.md` | Finite square domain and faceted ellipse; heuristic estimator; equal-DOF matching must be reported explicitly |
| Q4-LAME | Q4 plane-strain quarter-annulus | Inner/outer radial displacement / Lamé thick-cylinder solution | `src/fem/benchmarks/q4-lame-cylinder.test.ts` | Polygonal annulus and linear-elastic assumptions; not a pressure-vessel validation |
| Q4-CANTILEVER | Q4 bending response | Tip displacement / Timoshenko beam approximation | `src/fem/benchmarks/q4-cantilever.test.ts` | Beam approximation includes 2D end effects; useful as a locking diagnostic, not exact 2D reference |
| Q4-LSHAPE | Q4 re-entrant-corner singularity | Principal stress at finite radii / Williams asymptotic exponent | `src/fem/benchmarks/l-shape-singularity.test.ts` | Never use singular corner peak as a finite convergence QoI |
| MAT-INTERFACE | Two-material CST/Q4 patch | Displacement compatibility and traction continuity / exact affine field | `src/fem/benchmarks/material-interface-patch.test.ts` | Does not verify debonding or general interface-aware adaptivity |
| Q4-SPARSE | Q4 sparse PCG versus sparse-direct Cholesky | Displacement/reaction agreement, residual, equilibrium, runtime and fill | `src/fem/benchmarks/q4-sparse-solver-comparison.test.ts` | Selected SPD fixtures and one runner; peak memory not measured |
| Q4-ORDERING | Natural, RCM and simple minimum-degree ordering | Factor fill, residual, runtime and solution agreement | `src/fem/benchmarks/q4-sparse-ordering.test.ts` | Simple minimum-degree is not AMD; no universal ordering winner |
| Q4-LOCKING | Standard Q4 versus EAS5 and Pian–Sumihara Q1/PS | Cook midpoint and slender-cantilever displacement errors | `src/fem/q4-eas5.test.ts`, `src/fem/q4-pian-sumihara.test.ts`; production review below | Only tested linear-elastic geometries; no universal locking cure |
| Q8-MMS | Q8 plane stress and plane strain | Displacement L2, strain-energy and tensor-stress errors / exact manufactured field | `src/fem/benchmarks/q8-mms.test.ts`, `docs/q8-mms-stress-verification.md` | Exact smooth field; rates are descriptive, not GCI or experimental validation |
| Q8-DISTORT | Q8 bilinear-angular, affine-skew, random, curved-top, parasitic internal-edge and tangential mesh families | Separate displacement/energy/stress errors, interpolant diagnostics, Jacobian quality and equilibrium | `docs/q8-distorted-mesh-research-and-verification-plan.md` | Families must remain separate; no universal distorted-mesh claim |
| Q8-Q9-TANGENTIAL | Matched Q8/Q9 tangential-interior and tangential-boundary MMS | Five-level errors and 3×3/5×5 stiffness sensitivity | Same research plan, Section 8; code commit `44b6c9194ca1c412ee7c788056d5eccd02eb1937` | Q9 remains a comparison kernel, not a general production solver |
| Q8-Q9-QUAD | Q9 3×3 versus 5×5 stiffness quadrature | Nodal displacement and independent displacement/energy/stress error norms | Same research plan, V&V Plan Section 10.1 | Sensitivity result is specific to the tested smooth fields and two mesh families |
| Q4-Q8-COOK | Q4 formulations versus Q8 numerical reference | Mid-edge displacement, sampled stress and overlay-integrated tensor/energy differences | `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` | Finite numerical reference; not exact or certified error bound |

## 3. Production workflow and artifact register

All run IDs below were confirmed as completed successfully in the repository's recorded evidence or by current GitHub workflow metadata. Artifact IDs identify retained workflow artifacts; GitHub retention is finite, so download and archive required release evidence before expiry.

### Q4 adaptive, sparse and formulation evidence

| Study | Workflow run | Source commit | Artifact | Primary source |
|---|---:|---|---:|---|
| Inglis adaptive mesh/domain matrix, one cycle | [46296856071](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46296856071) | `58c3e014e9333e0cf9e715ebb433d03b80ff7e87` | `15323748117` | `docs/production-evidence-review-2026-11-29.md` |
| Inglis achieved-DOF budget sweep, two cycles | [46297085574](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46297085574) | `da4e15daa63401541beb7bf953eae4ea94c58a33` | `15324587188` | Same |
| Q4 sparse ordering, five repetitions | [46297085604](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46297085604) | `da4e15daa63401541beb7bf953eae4ea94c58a33` | `15324795002` | Same |
| Q4 IC(0)-PCG versus sparse-direct Cholesky | [46310192608](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310192608) | `abd333e42ea54e10f5cc90565a04740580248f90` | [15329647024](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310192608/artifacts/15329647024) | Same, Section 7 |
| Q4 standard locking diagnostics | [46310851590](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310851590) | `47023b442a2de61e7b3e70e7767911a6ee823109` | `15329538441` | Same, Section 8 |
| Q4 Pian–Sumihara comparison | [46312166876](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46312166876) | `8f393f771d869c9698714b120a0d255bf3cce460` | `15329598806` | Same, Section 9 |
| Q4 near-incompressible Lamé / auto-preconditioner | [46313018383](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46313018383) | `cfb9db3e3b3d31f3848a8a0b4f2f6787cd28809e` | `15330742350` | Same, Section 10 |
| Q4/Q8 Cook membrane integrated comparison | [46356633403](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403) | `1b9e4c22f741bd5a9b42a2833593fbcff0de16f8` | [15348538265](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46356633403/artifacts/15348538265) | `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` |

### Q8 and Q9 verification evidence

| Study | Workflow run | Source commit | Artifact | Primary source |
|---|---:|---|---:|---|
| Q8 regular-grid five-level MMS | [46730892168](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46730892168) | `f851b83a3de07fd8db84cfb1153b755b32db3e9a` | `15534080909` | `docs/q8-mms-stress-verification.md` |
| Q8 strengthened six-level angular-distortion MMS | [46739754270](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46739754270) | `3f1a6fff2d1cf97277d4f9c343c08eacdf208ee4` | `15536709883` | Same |
| Q8 affine-skew control | [46740450632](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46740450632) | `900367212debb4c30fc5303756be245f8462b248` | `15538551701` | Same |
| Q8 3×3 versus 5×5 stiffness quadrature sensitivity | [46741159774](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46741159774) | `e9ce48576d415704c4670c7f972d79fb60586040` | `15537868219` | Same |
| Q8 single-seed random-corner distortion (seed 20261202, amplitude 0.06) | [46742584541](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46742584541) | `40ac4a39aa5ee8e727cf9850036b558deaadca1a` | `15538482470` | Same |
| Q8 physical curved-top and parasitic internal-curved-side families | [46744377823](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377823) | `d09f95cfccb75cb3f6bb5ce20f2a751e7aa041e5` | `15538808699` | `docs/q8-distorted-mesh-research-and-verification-plan.md` |
| Matched tangential Q8/Q9 MMS families | [46750309099](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309099) | `44b6c9194ca1c412ee7c788056d5eccd02eb1937` | `15541254232` | Same |
| Q8/Q9 3×3 versus 5×5 sensitivity | [46751860421](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860421) | `d5dd298802b7a07106a379a545043d7d36453a96` | [15542434518](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860421/artifacts/15542434518) | Same; V&V Plan Section 10.1 |
| Q8 crossed random ensemble: 3 seeds × 3 amplitudes × 2 formulations (18 studies / 90 rows) | [46755244315](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46755244315) | `0a01e2762d970bc360c28089dc2cfa15dbaae42e` | [15545502486](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46755244315/artifacts/15545502486) | `docs/q8-distorted-mesh-research-and-verification-plan.md` |

The latest Q8 crossed random ensemble artifact was confirmed present and unexpired during this review; its recorded expiry is 2027-03-01. The Rust P0 artifact has a 30-day retention window. Other artifact expiry dates are governed by their workflow retention settings and should be rechecked before a release archive is assembled.

## 4. Ordinary CI evidence

| Run | Commit | Result | Meaning |
|---|---|---|---|
| [46827565447](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46827565447) | `b956b34e99d438062f03e8f6b37bdf6a2e12e610` | Completed / success | Latest code CI at the 2026-12-02 audit: TypeScript validation, unit/integration tests and production build passed |
| [46751860419](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860419) | `d5dd298802b7a07106a379a545043d7d36453a96` | Completed / success | CI paired with Q8/Q9 sensitivity evidence |
| [46750309105](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309105) | `44b6c9194ca1c412ee7c788056d5eccd02eb1937` | Completed / success | CI paired with matched tangential Q8/Q9 evidence |
| [46744377846](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377846) | `d09f95cfccb75cb3f6bb5ce20f2a751e7aa041e5` | Completed / success | CI paired with curved-top/internal-curved-side evidence |

The current CI workflow ignores Markdown/documentation-only changes. This index and the other governance documents therefore do not require a new numerical CI run.

## 5. Rust/WASM second-engine P0–P3 feasibility evidence

### P0 — sparse library and target smoke

- P0 source commit: `d9211331aca679f4f53a91cec1eb061c9151209f`; regenerated-lock revalidation commit: `5980e4fb2b233c9c3bd43b93853be768149cd079`.
- First successful workflow: [46830894398](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46830894398). Regenerated-lock revalidation: [46832031626](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626).
- Revalidation artifact: [15580278712](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46832031626/artifacts/15580278712); expires 2027-01-01; 120,092 bytes compressed.
- Artifact contents: workflow-generated Cargo.lock (18,095 bytes) and WASM release module (404,734 bytes). SHA-256: `2fd462a18652575a5ba5ea111aa6e596b2e3925a08f475165ab50553ada2263f`.
- Native sparse LLT probe, WASM build and faer Rayon exclusion passed. A browser Worker load/call smoke test remains outstanding; therefore P0 is not fully closed.
- Manual lockfile transcription failed checksum verification in runs [46831482910](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46831482910) and [46831637123](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46831637123). The copied file was removed; the workflow regenerates Cargo.lock and retains the exact generated file with the artifact.

### P1 — independent Q4 element verification

- Element-kernel implementation: commit 0eaa5065b3d772a06ab279b57b5e971f3f6b83a9; affine patch and stronger verification tests added in commit 5f63bc8800c643b3c4e3d573942cbd5f22737fb0.
- Latest native/WASM verification: [run 46836102450](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836102450), artifact [15583030647](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836102450/artifacts/15583030647), expires 2027-01-01; 230,472 bytes compressed.
- Passed checks: nodal interpolation, partition of unity, derivative identities, Jacobian positivity/rejection, stiffness symmetry, positive energy, three rigid-body modes, analytic first-row stiffness reference, invalid material/geometry rejection and one-element affine strain/stress/internal-force patch.
- Target WASM size 405,790 bytes; SHA-256 1257f5e1441de49e50dd6e5193ba0b597a494324cb387aacd7fc958473dd27d5. The generated Node binding WASM is 387,077 bytes; SHA-256 0729ddef22b94ae57dd1753ce4891afac5fcbdf88a10820e3d615e72dd1b810a.
- Element-level verification is complete for the stated tests. The bounded two-element global sparse solve is separately recorded under P3; global MMS, Gauss-point result recovery and contract-v1 adapter remain open.
### P0b — Node Worker ABI smoke

- Worker-thread smoke added in commit bbc6f75aa3fcdc6c0904d49320e9b793f06a678f. It loads the wasm-bindgen Node wrapper in a separate Node Worker, checks both known solution components and the residual, and has a 15-second timeout.
- Passed in [run 46836936183](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183); artifact [15581393927](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183/artifacts/15581393927), expires 2027-01-01; 230,472 bytes compressed.
- Artifact contents: workflow-generated Cargo.lock (18,095 bytes), target WASM (402,510 bytes; SHA-256 62a08e347362cef2c2887ca212f7bec4a624440c18bb8fa668e84eed29f5f433), wasm-bindgen Node glue (2,700 bytes), nested CommonJS package metadata (20 bytes), and generated binding WASM (383,001 bytes; SHA-256 7566425c1cfec05d0f2faefb3d889ce8d91d770b46967d3d9df9d363e28913ee). The current Node Worker still invokes only the sparse LLT smoke export; the global Q4 solve is not yet exported to JS.
- Native LLT, Q4 element tests, affine element patch, rigid-body nullspace, analytic stiffness reference, wasm32 release build, official wasm-bindgen release checksum, Node Worker call and no-Rayon feature check all passed.
- Earlier attempts exposed three harness issues: CommonJS output under the root ESM package (runs 46832658407 and 46832953961), the release checksum's gh-release/ path (run 46833555693), and an ambiguous float type in the new analytic-reference test (run 46834675351). The workflow and test code were corrected; the latest run passed.
- This validates Node Worker ABI/isolation only, not a browser Worker.

### P3 — global sparse Q4 assembly and solve

- Implementation: `rust/wasm-q4-prototype/src/q4_global.rs`; public API `solve_q4_plane_stress_global`.
- The prototype assembles full element triplets, forms the reduced upper-triangular sparse matrix after prescribed-displacement elimination, and solves it with faer sparse LLT. Duplicate element contributions are coalesced by the sparse triplet constructor.
- The two-element affine patch uses six nodes, two adjacent Q4 elements, nonzero prescribed displacements on the left edge, and equivalent nodal loads on every free boundary node. It checks all nodal displacements, support reactions, free-DOF residual, four Gauss-point strain/stress states per element, element/global strain-energy consistency and global force/moment balance.
- Passed in [run 46836936183](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183), artifact [15581393927](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183/artifacts/15581393927), expires 2027-01-01; 230,472 bytes compressed. Native test, wasm32 build, Node sparse-probe Worker smoke and no-Rayon check passed.
- The global Q4 function is currently a pure Rust API; it is not yet exported through wasm-bindgen or called by the Node Worker. Supported scope is standard plane stress, nodal loads and prescribed nodal displacements. Body forces, edge tractions and contract-v1 JSON are not implemented.

### P3 — global sparse Q4 assembly and solve

- Implementation: `rust/wasm-q4-prototype/src/q4_global.rs`; public pure-Rust API `solve_q4_plane_stress_global`.
- The prototype assembles full element triplets, forms the reduced upper-triangular sparse matrix after prescribed-displacement elimination, and solves it with faer sparse LLT. Duplicate element contributions are coalesced by the sparse triplet constructor.
- The two-element affine patch uses six nodes, two adjacent Q4 elements, nonzero prescribed displacements on the left edge, and equivalent nodal loads on every free boundary node. It checks all nodal displacements, support reactions, free-DOF residual, strain energy and global force/moment balance.
- Passed in [run 46836936183](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183), artifact [15581393927](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46836936183/artifacts/15581393927), expires 2027-01-01; 230,472 bytes compressed. Native test, wasm32 build, Node sparse-probe Worker smoke and no-Rayon check passed.
- The global Q4 function is currently a pure Rust API; it is not yet exported through wasm-bindgen or called by the Node Worker. Supported scope is standard plane stress, nodal loads and prescribed nodal displacements. Body forces, edge tractions, Gauss-point stress/strain recovery and contract-v1 JSON are not implemented.

### P0c — browser Worker integration

- Still open: load the generated module in the actual browser Worker used by the app; verify CSP, module loading, cancellation, message transfer and deterministic output.

## 6. Reproduction entry points

Run the standard code-health gate from the repository root:

```bash
npm ci
npm run typecheck
npm test
npx vite build
```

Dedicated evidence tests are intentionally opt-in and should be invoked with the exact workflow inputs and environment flags recorded in their corresponding workflow and benchmark documents. Do not run all long-duration studies as an unbounded local batch.

Primary reproduction specifications:
- `docs/production-evidence-review-2026-11-29.md`
- `docs/q8-mms-stress-verification.md`
- `docs/q8-distorted-mesh-research-and-verification-plan.md`
- `docs/q4-q8-cook-membrane-evidence-2026-11-30.md`
- `docs/benchmark-comparison-matrix.md`

## 7. Evidence retention and release packaging

1. Preserve the exact source commit, workflow run, artifact ID, input parameters, mesh family, material, boundary conditions, solver/preconditioner and tolerances.
2. Download artifacts before their 90-day expiry when they are required for a release or qualification record.
3. Retain the raw JSON and complete workflow log; do not preserve only screenshots or a summary table.
4. Keep artifacts from preliminary formulations separate from the current accepted protocol.
5. Record skipped tests, runner failures and missing artifacts as such; never recast them as numerical passes.
6. Re-run a benchmark only when source, input, dependency, runner or protocol changes materially, or when the artifact is missing/expired and the evidence is needed.
7. Do not repeatedly poll completed runs or launch CI for documentation-only changes.

## 8. Open evidence gaps

- A single controlled archive/reproducibility manifest that bundles input model, mesh, dependencies, environment, solver settings, raw results and hashes is not yet implemented.
- Some benchmark documents have workflow/artifact references but do not yet share one machine-readable metadata schema.
- The Q4 adaptive production evidence is limited to the documented mesh/domain and achieved-DOF fixtures; more matched pairs and independent topologies are needed for general strategy conclusions.
- Sparse solver benchmarks do not yet instrument peak memory across all methods and representative topologies.
- Q8 random evidence now has a crossed 3-seed/3-amplitude ensemble, but it does not qualify Q8 as a general production element or validate physical predictions.
- Q9 remains a comparison kernel; its evidence does not establish a general Q9 solver.
- No controlled experimental validation dataset is indexed.

## 9. Change control

Whenever a new benchmark or evidence workflow is added:
- add its problem definition and QoI to the catalogue;
- add exact test paths and reference provenance;
- record code commit, run ID, status and artifact ID;
- summarize numerical results and limitations in a dedicated report;
- update the capability qualification register and traceability matrix;
- do not change acceptance thresholds after observing the result without a documented engineering change.
