# Civil benchmark and evidence index

**Reviewed:** 2026-12-09  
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
| RUST-Q4-BBAR-MMS | Experimental Rust/WASM Q4 plane-strain B-bar; divergence-free quadratic field on smooth-warp meshes | Relative L2 displacement, Gauss-point strain/stress, strain energy, volumetric strain and equilibrium / exact manufactured field | `rust/wasm-q4-prototype/src/q4_global.rs::plane_strain_bbar_divergence_free_mms_qualifies_distorted_meshes_near_incompressibility` | `nu=0.30–0.499`, 2/4/8/16 divisions, warp amplitude 0.08; not a universal locking claim |
| Q4-COOK | Standard Q4 and alternative Q4 formulations; Q8 numerical comparison | Loaded-edge midpoint vertical displacement / published Cook membrane reference; stress tensor/energy comparisons against finite Q8 reference | `src/fem/benchmarks/q4-cook-membrane.test.ts`, `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` | Q8 reference is numerical, not exact; not an independent-software or experimental validation |
| Q4-KIRSCH | Q4 circular-hole mesh | Fixed physical ring hoop stress / infinite-plate Kirsch field; three-level observed order uses measured first-annular-layer maximum edge length | `src/fem/benchmarks/q4-kirsch.test.ts` | Local h does not characterize the full graded mesh; finite domain and faceted hole differ from infinite analytical domain; no GCI claim |
| Q4-INGLIS | Q4 elliptical-hole stress concentration; CST cross-check; adaptive strategies | `sigma_yy` at fixed physical major-axis points / Oore & Oore analytical field | `src/fem/benchmarks/q4-inglis-ellipse.test.ts`, `q4-inglis-adaptive*.test.ts`, `docs/benchmark-comparison-matrix.md` | Finite square domain and faceted ellipse; heuristic estimator; equal-DOF matching must be reported explicitly |
| Q4-LAME | Q4 plane-strain quarter-annulus; standard, Pian–Sumihara and EAS5 | Inner/outer radial displacement plus radial/hoop stresses at three fixed physical radii / exact plane-strain Lamé field | `src/fem/benchmarks/q4-lame-cylinder.test.ts` | Nearest-Gauss-point offsets are reported; polygonal annulus and linear-elastic assumptions; not pressure-vessel or experimental validation |
| Q4-CANTILEVER | Q4 bending response; three mesh levels with measured maximum edge length | Tip displacement and successive relative changes / Timoshenko beam approximation | `src/fem/benchmarks/q4-cantilever.test.ts` | Beam approximation includes 2D end effects; useful as a locking diagnostic, not exact 2D reference; monotonic error decay is not assumed |
| RUST-TS-Q4-DIFF | Contract-v1 matched standard plane-stress Q4; regular 1×1 through 16×16, distorted 8×8 and combined edge/body loads | Full nodal displacement/reaction fields, Gauss stress/strain, von Mises, independently integrated strain energy, area/Jacobian and force/moment residual | `scripts/benchmarks/rust-q4-qoi.integration.test.ts`; browser E2E `scripts/e2e/rust-q4-browser.mjs`; `docs/rust-q4-qoi-comparison-fa.md` | **Passed for seven stated cases** in run 48381400514; max field differences about 1e-13, far below predeclared 5e-8 tolerance. TypeScript↔Rust differential only; not external-solver parity or experimental validation; Rust remains experimental |
| CIVIL-CALCULIX-Q4-CANTILEVER | 4×2 regular cantilever bending, 8 Q4/CPS4 elements, 15 nodes, nonuniform in-plane stress; standard isotropic and orthotropic plane-stress-compliant CalculiX material paths | Full nodal displacements/reactions, thickness-averaged Gauss-point in-plane stress/strain, von Mises, energy, force/moment | `src/fem/benchmarks/calculix-q4-cantilever-bending.test.ts`; `verification/calculix/q4-cross-engine/run_calculix_q4_patch.py`; `docs/calculix-q4-cantilever-bending-fa.md` | Orthotropic diagnostic path **passed 264/264** in run 48391281903 (max normalized difference 0.399); standard isotropic CPS4 path **failed 248/264**. The orthotropic workaround is not the standard isotropic material and requires parameter/thickness sensitivity; no production qualification or experimental validation claim |
| CIVIL-CALCULIX-Q4-CPS4 | 2×2 structured multi-element uniaxial plane-stress affine patch; 4 elements, 9 nodes, 18 DOF; matched geometry/material/thickness/nodal loads/supports | Full nodal displacements, support reactions, all 32 CPS4 integration-point records mapped by physical COORD to 16 Civil Q4 Gauss points, stress/strain, von Mises, energy, force/moment; 284 scalar comparisons | `src/fem/benchmarks/calculix-q4-patch.test.ts`; `verification/calculix/q4-cross-engine/run_calculix_q4_patch.py`; `docs/calculix-q4-multielement-patch-fa.md` | **Passed** CalculiX 2.21 versus Civil standard Q4 in run 48383902714; maximum normalized difference 0.30 of allowed tolerance. Affine uniform patch only; nonuniform stress, distorted meshes and distributed loads remain open; not experimental validation |
| Q4-LSHAPE | Q4 re-entrant-corner singularity | Principal stress at finite radii / Williams asymptotic exponent | `src/fem/benchmarks/l-shape-singularity.test.ts` | Never use singular corner peak as a finite convergence QoI |
| MAT-INTERFACE | Two-material CST/Q4 patch | Displacement compatibility and traction continuity / exact affine field | `src/fem/benchmarks/material-interface-patch.test.ts` | Does not verify debonding or general interface-aware adaptivity |
| Q4-SPARSE | Q4 sparse PCG versus sparse-direct Cholesky; three requested PCG tolerances on one fixed model | Displacement/reaction agreement, residual, equilibrium, runtime/fill and tolerance sensitivity | `src/fem/benchmarks/q4-sparse-solver-comparison.test.ts` | Selected SPD fixtures and one runner; peak memory not measured; tolerance study is case-specific |
| Q4-ORDERING | Natural, RCM and simple minimum-degree ordering | Factor fill, residual, runtime and solution agreement | `src/fem/benchmarks/q4-sparse-ordering.test.ts` | Simple minimum-degree is not AMD; no universal ordering winner |
| Q4-LOCKING | Standard Q4 versus EAS5 and Pian–Sumihara Q1/PS | Cook midpoint and slender-cantilever displacement errors | `src/fem/q4-eas5.test.ts`, `src/fem/q4-pian-sumihara.test.ts`; production review below | Only tested linear-elastic geometries; no universal locking cure |
| Q4-ADAPTIVE-ESTIMATOR | Q4-only ZZ/SPR plus equilibrium, interior/material-interface traction jumps and Neumann residuals | MMS true-stress error effectivity; Kirsch fine-reference element-ranking correlation; near-hole error capture and budget-matched marking | `src/fem/q4-stress-error.test.ts`, `src/fem/q4-residual-error.test.ts`, `src/fem/benchmarks/q4-manufactured-solution.test.ts`, `src/fem/benchmarks/q4-adaptive-vs-uniform.test.ts` | `heuristic-not-certified`; no guaranteed upper bound, reliability constant or generalization to CST/Q8; adaptive is not universally superior |
| Q8-MMS | Q8 plane stress and plane strain | Displacement L2, strain-energy and tensor-stress errors / exact manufactured field | `src/fem/benchmarks/q8-mms.test.ts`, `docs/q8-mms-stress-verification.md` | Exact smooth field; rates are descriptive, not GCI or experimental validation |
| Q8-DISTORT | Q8 bilinear-angular, affine-skew, random, curved-top, parasitic internal-edge and tangential mesh families | Separate displacement/energy/stress errors, interpolant diagnostics, Jacobian quality and equilibrium | `docs/q8-distorted-mesh-research-and-verification-plan.md` | Families must remain separate; no universal distorted-mesh claim |
| Q8-Q9-TANGENTIAL | Matched Q8/Q9 tangential-interior and tangential-boundary MMS | Five-level errors and 3×3/5×5 stiffness sensitivity | Same research plan, Section 8; code commit `44b6c9194ca1c412ee7c788056d5eccd02eb1937` | Q9 remains a comparison kernel, not a general production solver |
| Q8-Q9-QUAD | Q9 3×3 versus 5×5 stiffness quadrature | Nodal displacement and independent displacement/energy/stress error norms | Same research plan, V&V Plan Section 10.1 | Sensitivity result is specific to the tested smooth fields and two mesh families |
| Q4-Q8-COOK | Q4 formulations versus Q8 numerical reference | Mid-edge displacement, sampled stress and overlay-integrated tensor/energy differences | `docs/q4-q8-cook-membrane-evidence-2026-11-30.md` | Finite numerical reference; not exact or certified error bound |
| IC6-S4-CALCULIX | Independent CalculiX 2.21 S4 shell study on a provisional Autodesk Robot-style reconstruction | Recovered nodal `Syy(D)` versus vendor-reported −53.2 MPa; adjacent-element DAT section/integration-point stresses; support force balance; four-level mesh sensitivity | `verification/nafems/ic6-calculix/run_calculix_ic6.py`, `verification/nafems/ic6-calculix/mesh_sensitivity.py`, `docs/nafems-p07-ic6-q4-q8-discrepancy.md` | Exploratory external-code evidence only; geometry/UCS are not proven against original NAFEMS P07/FEBSTA input; not Civil native solver qualification or original IC6 qualification |

## 3. Production workflow and artifact register

All run IDs below were confirmed as completed successfully in the repository's recorded evidence or by current GitHub workflow metadata. Artifact IDs identify retained workflow artifacts; GitHub retention is finite, so download and archive required release evidence before expiry.

### IC6 exploratory independent-code evidence

| Study | Workflow run | Source commit | Artifact | Primary source |
|---|---|---|---|---|
| CalculiX 2.21 S4 shell baseline plus four-level mesh sensitivity (16×2 through 128×16) | [47467886136](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47467886136) | `203aa40b43a736417bc159de6c471b63f040b6b4` | [15909209450](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47467886136/artifacts/15909209450) | `docs/nafems-p07-ic6-q4-q8-discrepancy.md` |

The finest recovered nodal `Syy(D)` was −53.4215 MPa (0.416% from the vendor-reported −53.2 MPa); the last two mesh levels differed by 0.0061 MPa. The four-level sequence is non-monotonic, so no GCI or monotone-convergence claim is made. Actual DAT stress rows and support-force balance are retained. This closes only the provisional exploratory reconstruction; original NAFEMS P07 IC6 remains unqualified because the original geometry and local coordinate-system definition are unresolved.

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

### Stage E — analytical benchmark gate (2026-12-05)

| Study | Workflow run | Source commit | Result / retained evidence |
|---|---|---|---|
| Stage E analytic benchmark suite: Kirsch, Inglis, Lamé, cantilever, Cook membrane and L-shape | [47516812750](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812750) | `9d49cf7e83751e2f58e8c2e80b78bb0c72ed6d82` | Completed / success; 104 test files passed, 754 tests passed, 7 skipped; TypeScript validation and production bundle passed |
| Q4 locking evidence paired with the Stage E commit | [47516812709](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812709) | `9d49cf7e83751e2f58e8c2e80b78bb0c72ed6d82` | Completed / success; locking-study job and evidence upload passed |

The Lamé benchmark now reports Q4 integration-point radial and hoop stresses at three fixed physical radii, with nearest-Gauss-point offsets, and checks exact analytical boundary stresses. The stage closes only the documented benchmark cases and assumptions; it does not establish experimental validation or universal element qualification.

### Stage F — mesh and solution verification (2026-12-05)

| Evidence | Workflow run | Source commit | Result / retained evidence |
|---|---|---|---|
| Ordinary CI: measured-h Kirsch, four-level Lamé, three-level cantilever, PCG tolerance sensitivity and all existing MMS/adaptive studies | [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240) | `79a74aec81660786b4c6173eb65d1094629ffd0f` | Completed / success; 104 test files passed, 756 tests passed, 7 skipped; TypeScript and production bundle passed |
| Q4 locking evidence paired with Stage F | [47518050264](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050264) | `79a74aec81660786b4c6173eb65d1094629ffd0f` | Completed / success; [artifact 15931797158](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050264/artifacts/15931797158) retained |

Lamé four-level data (near-incompressible plane strain, EAS5) records maximum Q4 edge lengths 0.39207, 0.19627, 0.09816 and 0.06545. Inner radial-displacement relative error decreases 0.806%, 0.194%, 0.0473%, 0.0209%; outer error decreases 0.726%, 0.175%, 0.0431%, 0.0191%. Radial-stress sample errors decrease across the four levels, while hoop-stress sample errors are non-monotonic; raw values remain in the CI log.

The PCG tolerance study on one fixed Q4 model compares requested tolerances (10^{-5}), (10^{-7}), (10^{-9}) with sparse-direct. Iterations are 12, 14 and 16; achieved residuals are (7.35\times10^{-6}), (7.69\times10^{-8}), (5.23\times10^{-10}); relative maximum displacement differences are (9.97\times10^{-7}), (6.84\times10^{-9}), (5.50\times10^{-11}).

No Richardson extrapolation or GCI is claimed: local sampling, non-monotonic stress sequences, finite-domain references and asymptotic-range assumptions do not support a universal GCI across these cases. Adaptive Q4 retains an explicitly labelled area-based (hProxy), not a local mesh-size field. Stage F closes only the documented cases and verification metrics, not general mesh independence or qualification.

### Stage G — estimator effectivity and adaptive-ranking evidence (2026-12-05)

| Evidence | Workflow run | Source commit | Result / interpretation |
|---|---|---|---|
| Q4 residual/SPR estimator, manufactured-solution effectivity, Kirsch reference ranking, critical-zone marking and budget-matched adaptive/uniform comparisons | [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240) | `79a74aec81660786b4c6173eb65d1094629ffd0f` | Completed / success; 104 test files passed, 756 tests passed, 7 skipped; TypeScript and production bundle passed |

Q4 MMS combined-estimator effectivity (estimator energy / exact stress-error energy) was approximately 4.57–5.13 on the regular family, 4.99–5.17 on the distorted plane-stress family and 5.45–5.69 on distorted plane-strain B-bar. The estimator therefore overestimates the exact stress error by a factor around 4.6–5.7 in these tested families. The ratio is reported as case-bounded behavior, not a reliability bound.

For the Kirsch critical-zone marking study, Spearman ranking correlations against a same-family fine-Q4 reference ranged from 0.402 to 0.756. Selecting roughly half the indicator energy captured around 0.252–0.483 of the reference error energy. Budget-matched critical-zone refinement was better in some cases and worse in others. The adaptive-vs-uniform test explicitly preserves cases where uniform refinement has lower physical QoI error.

The SPR-only Kirsch recovery effectivity (recovery difference / exact reference error) ranged approximately 0.285–0.666; it is a different quantity from the combined Q4 MMS estimator effectivity and must not be conflated. Residual decomposition tests separately cover element/body-force equilibrium, same-material interior traction jumps, material-interface traction jumps and Neumann boundary mismatch.

The estimator is Q4-only and remains `heuristic-not-certified`, with `guaranteedUpperBound=false`. Singularity/data oscillation, equilibrated-stress reconstruction and a computable reliability constant remain omitted. This evidence does not extend to CST or Q8 and does not establish universal adaptive superiority.

## 4. Stage H — TypeScript/Rust/CalculiX differential evidence

| Evidence | Run | Commit | Result |
|---|---|---|---|
| Rust/WASM native, Node Worker and real-browser cross-engine checks | [47353146979](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146979) | `dd6fc1a060202f9dd6c5fc0c6c07287125928eb2` | Completed / success; Chromium, Firefox and WebKit Worker comparisons passed; artifacts [15848979680](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146979/artifacts/15848979680) and [15852330257](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146979/artifacts/15852330257) |
| Production-style browser UI / WASM path | [47353146828](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146828) | `dd6fc1a060202f9dd6c5fc0c6c07287125928eb2` | Completed / success; browser artifact [15852175119](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47353146828/artifacts/15852175119) |

Seven matched contract-v1 Q4 plane-stress cases were compared: single-element nodal load, edge traction, body force, combined edge/body loads, regular 2×2 mesh, distorted 2×2 mesh and a mesh-aligned two-material interface with edge/body loads. Each case compared 54 or 177 quantities. The maximum normalized difference (absolute difference divided by the predeclared mixed absolute/relative tolerance) was 0.0145519. This is 1.46% of the allowed tolerance, **not** a 1.46% physical relative error.

The larger same-model/same-load browser comparison used Rust faer sparse LLT and TypeScript sparse Cholesky with RCM:

| Mesh | Elements | DOF | Compared quantities | Maximum normalized difference |
|---|---:|---:|---:|---:|
| 8×8 | 64 | 162 | 2,553 | 0.0027285 |
| 16×16 | 256 | 578 | 10,089 | 0.0039790 |
| 24×24 | 576 | 1,250 | 22,617 | 0.0110845 |

The comparison includes nodal displacements, support reactions, Gauss-point stress/strain components, von Mises stress, strain energy, element area and Jacobian, and global force/moment residuals. The same browser workflow passed on Chromium, Firefox and WebKit. Plane-stress MMS uses the same standard Q4 formulation; the four-level relative L2 error difference was at most about 3.8 × 10⁻¹³. For plane-strain, Rust B-bar and TypeScript standard Q4 are different formulations, so only monotone error reduction and observed convergence order are compared—not pointwise equality.

Timing evidence is descriptive only: Rust kernel time excludes Worker round-trip while TypeScript timing includes synchronous assembly, factorization, solve and recovery. No general speedup claim is made. The earlier CalculiX IC6 S4/CPS4 reconstruction is a different model and is **not** counted as matched parity.

### Matched Civil Q4 ↔ CalculiX CPS4 patch

| Evidence | Run | Commit | Result |
|---|---|---|---|
| One-element unit-square uniaxial plane-stress patch; 72 scalar comparisons | [47520476118](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118) | `c56a938eb3bcedf83d37c0112a7c726c938f619b` | Completed / success; CalculiX 2.21; artifact [15932369233](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476118/artifacts/15932369233) |

The same Q4/CPS4 geometry, material (E = 210 GPa, nu = 0.3, thickness 0.01 m), nodal loads and supports were used. The maximum normalized difference was 0.30000000003 of the allowed tolerance; maximum absolute displacement difference was 4.2857 × 10⁻¹³ m and CalculiX relative force-balance error was 1.7457 × 10⁻¹⁴. The eight CalculiX integration-point records were compared with the constant Civil/analytical patch field. This is a one-element differential patch only; it does not qualify multi-element CalculiX parity.

Ordinary CI for the final code commit: [47520476254](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476254), completed / success; 105 test files passed, 757 tests passed, 7 skipped; TypeScript validation and production bundle passed.

A matched third-party CalculiX case is now complete for this single-element patch; multi-element CalculiX and Abaqus/ANSYS comparisons remain open. The broad commercial comparison remains scheduled after all verification stages. This gate is not experimental validation or Production qualification.

## 5. Stage I — experimental validation candidate screening (not yet validated)

The initial source screen is documented in [experimental-validation-dataset-screening-fa.md](experimental-validation-dataset-screening-fa.md). The leading full-field candidate is the [CLOVER PMMA experiment](https://zenodo.org/records/7564984), DOI [10.5281/zenodo.7564984](https://doi.org/10.5281/zenodo.7564984): a four-hole plate with raw load/displacement, FE-DIC data and VTK output. Its related 2026 paper describes a 44×35.65 mm ROI, 4.8 mm thickness, nominal PMMA properties and an uncertainty model for DIC/cell measurements. The Zenodo page lists RAW_DATA.zip (149.1 kB), DIC_DATA.zip (7.3 MB), VTK.zip (45.4 MB), two small PDFs and a 1.2 GB images.zip; the reuse license still needs verification. Mendeley Data V1, [DOI 10.17632/p5tknb3tkm.1](https://doi.org/10.17632/p5tknb3tkm.1), is the secondary sparse-strain candidate because its public description explicitly lists 24 rosette locations and `LE_0`, `LE_45`, `LE_90` channels under CC BY 4.0. V2 does not explicitly list those raw strain channels. No raw archive has been inspected at file level, and no Validation result has been produced.

The ETH Zürich Plate Tensile Test dataset is a second candidate. Its ReadMe describes raw time/force/displacement and 14-channel strain-gauge CSVs with XML metadata (units, sampling period, channel labels and sensor coordinates), plus full-field DIC displacement/strain and matching-quality data. The technical report identifies six tests (one undamaged, five cracked), non-synchronous DIC and strain-gauge acquisition, nonuniform DIC sampling, a 300×850 mm experimental plate versus a 300×800 mm two-hole simulation plate, and an unspecified test-machine model. Actual XML specimen/material/thickness values, raw archive, calibration, uncertainty and reuse license remain to be inspected; it is not yet adopted. The Liverpool thesis provides six repeated strain-gauge sets and parameter uncertainty ranges, but the public values are presented in figures rather than a raw CSV. MIT Lab 4 provides a useful specimen/test description but not the raw measured strain table.

## 6. Ordinary CI evidence

| Workflow run | Commit | Result | Scope |
|---|---|---|---|
| [47600276355 — CI #2302](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276355) | `85824f2f7fe815a0b6a976632c13b5feb281fb92` | Completed / success | TypeScript validation, unit/integration tests and production bundle passed; this is the latest reviewed ordinary code CI baseline |
| [47520476254](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47520476254) | `c56a938eb3bcedf83d37c0112a7c726c938f619b` | Completed / success | 105 test files passed, 757 tests passed, 7 skipped; TypeScript validation and production bundle passed |

| Run | Commit | Result | Meaning |
|---|---|---|---|
| [47518050240](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47518050240) | `79a74aec81660786b4c6173eb65d1094629ffd0f` | Completed / success | Stages F and G: mesh/solution verification and Q4 estimator audit; 104 files, 756 tests passed, 7 skipped; TypeScript and production bundle passed |
| [47516812750](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47516812750) | `9d49cf7e83751e2f58e8c2e80b78bb0c72ed6d82` | Completed / success | Stage E analytical benchmarks; 104 files and 754 tests passed, 7 skipped; TypeScript and production bundle passed |
| [46956793059](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793059) | `cb8a3d28978dc102c6e06f102a1687e48a4a3639` | Completed / success | TypeScript validation, 629 tests passed, 7 intentional skips and production bundle; includes B-bar no-locking regression threshold |
| [47467886136](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47467886136) | `203aa40b43a736417bc159de6c471b63f040b6b4` | Completed / success | TypeScript validation, unit/integration tests and production bundle passed; paired with the independent CalculiX IC6 S4 study |
| [46827565447](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46827565447) | `b956b34e99d438062f03e8f6b37bdf6a2e12e610` | Completed / success | Latest code CI at the 2026-12-02 audit: TypeScript validation, unit/integration tests and production build passed |
| [46751860419](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46751860419) | `d5dd298802b7a07106a379a545043d7d36453a96` | Completed / success | CI paired with Q8/Q9 sensitivity evidence |
| [46750309105](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46750309105) | `44b6c9194ca1c412ee7c788056d5eccd02eb1937` | Completed / success | CI paired with matched tangential Q8/Q9 evidence |
| [46744377846](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46744377846) | `d09f95cfccb75cb3f6bb5ce20f2a751e7aa041e5` | Completed / success | CI paired with curved-top/internal-curved-side evidence |

The current CI workflow ignores Markdown/documentation-only changes. This index and the other governance documents therefore do not require a new numerical CI run.

## 6.1 S235 reproducibility evidence — 2026-12-07

- [S235 run #48](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/47600276321) completed successfully on code commit `85824f2`; the Zenodo CSV retrieval, reproducibility/spatial-calibration tests and report artifact uploads passed.
- This confirms repeatability of the software workflow for the registered S235 fixture. It does **not** establish independent experimental validation: the spatial hold-out is from the same specimen/acquisition, DIC uncertainty/artifacts and boundary/load ambiguity remain, and an independent experimental stress field is unavailable.
- Scientific status remains `insufficient_evidence`; do not promote `VALIDATION-2D` or any capability to `Validated for stated use`.

## 7. Rust/WASM second-engine P0–P5 feasibility evidence

### P0 — sparse library and target smoke

- Native faer sparse LLT probe, wasm32 release build and faer no-Rayon feature check pass.
- The prototype pins Rust 1.100.1 (`rust-toolchain.toml`), target `wasm32-unknown-unknown`, faer 0.24.4 and wasm-bindgen 0.2.130. `rust/wasm-q4-prototype/Cargo.lock` is committed at `c7bdeedbc512c8fb452b03b55b8481e5f3367c41` (SHA-256 `4b90f28eaaf295c4a930ae16aca3c24db05463d2442db03ad067e5a9c0febec4`). Workflow run [46935220132](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46935220132) confirmed locked native tests and wasm32 build. The final workflow uses `contents: read`, asserts that the lockfile is tracked, and never pushes commits or regenerates dependencies; this read-only hardening passed in [Rust run 46935733936](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46935733936), including 34 native tests, wasm32 release build and Chromium Worker. Rust 1.100.1 is pinned in `rust-toolchain.toml` and was verified in [Rust run 46936970960](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936970960): 34 native tests, wasm32 release build and both Chromium Worker jobs passed. Ordinary CI [46936971054](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936971054) then passed 620 tests, with 7 intentional gated skips, and completed the production build.

### P0b — Node Worker ABI and Q4 contract smoke

- The isolated Node Worker loads the generated wasm-bindgen module, checks the known 2×2 sparse LLT solution/residual, and calls the contract-v1 Q4 JSON adapter.
- Passed in [run 46841015636](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636), artifact [15583597880](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636/artifacts/15583597880), expires 2027-01-01.
- The Q4 Worker case verifies a complete result envelope, four nodal displacements, the affine reference displacement, four Gauss-point stress records and four integration points.

### P1 — independent Q4 element verification

- The independent Q4 plane-stress element kernel passes nodal interpolation, partition of unity, derivative identities, Jacobian validation/rejection, stiffness symmetry, positive energy, three rigid-body modes, analytic stiffness-row reference and invalid material/geometry tests.
- One-element affine patch recovers constant Gauss-point strain/stress and consistent internal forces with zero resultant/moment.

### P3 — global sparse Q4 assembly and solve

- Implementation: `rust/wasm-q4-prototype/src/q4_global.rs`; public API `solve_q4_plane_stress_global`.
- The prototype assembles adjacent Q4 elements into a sparse global matrix, eliminates prescribed displacement DOFs including nonzero values, and solves the reduced SPD system with faer sparse LLT.
- The two-element/six-node patch checks all nodal displacements, support reactions, free-DOF residual, four Gauss-point stress/strain states per element, element/global energy consistency and global force/moment balance.
- Constant body-force density is integrated with Q4 shape functions, det(J), thickness and 2×2 Gauss quadrature. Constant edge traction is integrated consistently over edges 0–3 with the correct edge-node pairs and thickness.
- Tests verify the body-force resultant/moment, each of the four edge-traction resultants/moments, global reactions/equilibrium and invalid load references/edge indices.
- The global path rejects load accumulation overflow and non-finite residual/equilibrium diagnostics. Both standard and B-bar paths now share full-domain Jacobian validation at all four reference corners and all four Gauss points; a regression covers positive Gauss determinants with a negative corner determinant.
- P1/P2/P3 native tests, body/edge load tests and wasm32 build passed in [run 46844715748](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46844715748), artifact [15586625464](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46844715748/artifacts/15586625464).

### P4 — contract-v1 JSON adapter

- Implementation: `rust/wasm-q4-prototype/src/contract.rs`; primary wasm-bindgen export `solve_q4_contract` (the legacy plane-stress-only export is retained for compatibility).
- Accepts a plain contract-v1 SI request and returns a contract-v1 result envelope. It maps nodes, isotropic materials, Q4 connectivity, nodal loads, constant edge tractions, constant body forces and prescribed nodal displacements to the independent Rust global solver.
- It emits requested displacements, reactions, Gauss-point stress/strain, element integration-point records, strain energy, equilibrium and solver diagnostics.
- Native adapter tests and the Node Worker end-to-end Q4 contract smoke passed in [run 46841015636](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636), artifact [15583597880](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46841015636/artifacts/15583597880).
- Explicit limits: standard plane-stress Q4 and explicitly selected plane-strain B-bar only; standard displacement-based plane strain and non-standard Q4 formulations are rejected. Edge pressure and ordering overrides are not implemented. `maxMemoryBytes` is enforced against a versioned conservative working-set estimate with a 384 MiB engine ceiling; the compiled WASM linear-memory maximum is 512 MiB and checked from the actual binary. The browser Worker reports `peakWasmLinearMemoryBytes` after each solve, and TypeScript validates it, the memory estimate and the caller's budget. `maxRuntimeMs` is enforced by a Worker deadline plus a Rust elapsed-time check; the queue is one active plus two waiting requests. Rust run [46958011893](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46958011893) passed 38 native tests, WASM release, Node and Chromium Worker; ordinary CI [46959850592](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46959850592) passed 630 tests, 7 skips and production bundle. Resource benchmarking remains open: no JS heap/RSS or allocator-used-byte measurements, and no cooperative cancellation inside faer.

### P0c — browser Worker integration

- The opt-in main-thread API is `src/fem/rust-q4-wasm.ts`; the dedicated module Worker is `src/fem/rust-q4-wasm.worker.ts`. It lazily loads the generated web-target wasm-bindgen module from `public/wasm/rust-q4/`, validates contract-v1 envelopes, enforces a timeout and exposes explicit disposal.
- Real Chromium loaded the web-target module from the Vite-served public path, instantiated WASM inside the dedicated browser Worker and executed the Q4 contract-v1 affine tension case. It verified the complete result envelope, four displacements, four Gauss-point stresses and four integration points in [run 46843741371](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741371), artifact [15584309457](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741371/artifacts/15584309457).
- TypeScript validation, unit/integration tests and production bundling passed in [CI run 46843741603](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46843741603). The browser job pins Playwright 1.65.1, which supports the Ubuntu 26.04 runner image.
- **Still open:** production preview/deployment path and CSP qualification, including a non-root base path. The Worker queue is bounded (one active plus two waiting); an active timeout terminates its Worker, while queued requests execute sequentially afterward. There is no cooperative cancellation inside the synchronous faer solve. Actual JS heap/RSS, allocator-used memory and multi-size performance benchmarking remain open.

### P5 — global MMS and TypeScript cross-engine qualification

- Plane-stress quadratic MMS passed on 2/4/8/16 divisions in Rust run [46845771676](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46845771676), artifact [15586536541](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46845771676/artifacts/15586536541). Relative L2 errors were 0.1052254346, 0.02630635865, 0.006576589662 and 0.001644147416; observed order was 2.00000000000163.
- Fixture: `src/fem/benchmarks/fixtures/rust-q4-mms-evidence.json`. Cross-engine test: `src/fem/benchmarks/rust-q4-mms-cross-engine.test.ts`.
- TypeScript and Rust relative L2 errors differed by at most 3.8e-13 relative on the four matching meshes; observed orders agreed to below 1e-12. The comparison test, all unit/integration tests and production bundle passed in [CI run 46846098740](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46846098740).
- Plane-strain B-bar MMS also passed in Rust on 2/4/8/16 divisions in run [46848253943](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46848253943), artifact [15588005358](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46848253943/artifacts/15588005358), with final observed L2 order 1.9999999999996316. The TypeScript cross-engine test compares monotone error reduction and observed order, not pointwise error magnitude, because Rust B-bar and TypeScript standard Q4 are different formulations; both four-level sequences and equilibrium checks passed in [CI run 46930314752](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46930314752).
- **Near-incompressible distorted-mesh B-bar MMS:** [Rust run 46956793115](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793115), artifact [15646986998](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793115/artifacts/15646986998), passed 38 native tests, wasm32 release, Node Worker and real Chromium Worker. The divergence-free exact field was solved on a smoothly warped unit-square mesh (warp amplitudes +0.08/-0.06), with `nu=0.30, 0.45, 0.49, 0.499` and 2/4/8/16 divisions. Final displacement L2 orders ranged from 1.996101 to 1.996626; the fine-mesh displacement error ratio `nu=0.499 / nu=0.30` was 0.995345, below the 1.10 regression threshold. Displacement, Gauss strain/stress, energy and volumetric-strain errors decreased monotonically; residual and force/moment imbalance remained within test limits. Ordinary CI [46956793059](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46956793059) passed 629 tests, 7 intentionally gated skips and the production bundle. This is case-bounded verification, not universal locking qualification.
- The full-domain Jacobian regression and pinned-lockfile native/WASM/Chromium workflow passed in [Rust run 46935220132](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46935220132): 33 Rust tests passed, wasm32 release build and Chromium Worker passed. Contract tolerance/quantity parity and the local browser build script passed in [Rust run 46935491360](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46935491360): 34 Rust tests, locked wasm32 build, Node Worker and real Chromium Worker passed; artifact [15637301972](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46935491360/artifacts/15637301972). Still open: more severe/skew/trapezoidal mesh families, independent stress/energy references, production CSP/non-root base path and resource qualification. Keep production registration disabled.

## 8. SuiteSparse AMD C/WASM ordering evidence (separate from Rust Q4)

- Dedicated workflow [46936225955](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955) passed native C smoke, Emscripten WASM smoke, 9 Vitest files/53 tests, actual SuiteSparse AMD 3.3.4 Node integration, Q4 reduced-system benchmark and real Chromium module-Worker smoke. Artifact: [15637094800](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936225955/artifacts/15637094800).
- A second independent workflow execution [46936832825](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825) also passed the full build, Node integration, Q4 benchmark and Chromium Worker smoke. Artifact: [15638815487](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46936832825/artifacts/15638815487).
- A third execution [46937591606](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606) passed the 9-file/53-test suite, actual WASM integration and Chromium Worker. Artifact: [15638936266](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46937591606/artifacts/15638936266).
- A fourth run [46938409389](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389), artifact [15638557274](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938409389/artifacts/15638557274), passed 10 Vitest files/56 tests including the three malformed Worker-request tests, actual WASM Q4/MPC integration and real Chromium Worker smoke.
- A fifth run [46938764742](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742), artifact [15639105252](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46938764742/artifacts/15639105252), also passed the 10-file/56-test suite, actual WASM Q4/MPC integration and real Chromium Worker smoke.
- The first CMake failure was caused by upstream `SuiteSparse__blas_threading.cmake` requiring `BLA_VENDOR` even with `SUITESPARSE_REQUIRE_BLAS=OFF`; `wasm/suitesparse-amd/build.sh` now sets metadata-only `BLA_VENDOR=Generic`. BLAS remains disabled and unlinked. See upstream issue https://github.com/DrTimothyAldenDavis/SuiteSparse/issues/1013.

### Q4 12×4 cantilever (5 measured repetitions, 1 warm-up per run)

| Ordering | Run 46936225955 (ms) | Run 46936832825 (ms) | Run 46937591606 (ms) | Run 46938409389 (ms) | Run 46938764742 (ms) | Factor nonzeros | Fill-in nonzeros |
|---|---:|---:|---:|---:|---:|---:|---:|
| Natural | 17.869 | 27.138 | 28.414 | 23.852 | 15.703 | 2704 | 1775 |
| RCM | 10.022 | 7.066 | 8.983 | 8.959 | 4.959 | 1528 | 599 |
| Exact minimum degree | 13.696 | 19.332 | 19.723 | 13.357 | 12.397 | 1507 | 578 |
| SuiteSparse AMD 3.3.4 | 13.664 | 12.405 | 9.023 | 7.597 | 8.010 | 1607 | 678 |

Across five Q4 runs AMD was slower than RCM in four and faster in one (7.597 vs 8.959 ms in run 46938409389); it had more factor fill than RCM in every run. The absolute timing spread across runners shows why one short benchmark is not a universal performance claim. Relative displacement/reaction differences versus Natural were 5.55e-11/6.34e-11, and all residual/equilibrium gates passed. The separate nonconforming 3-element MPC fixture had relative residual 1.53e-14 and force imbalance 1.50e-11 N. This is one representative 2D fixture, not a universal ordering ranking.

### Graph-only SPD fixture

For a 144-DOF structured graph Laplacian plus identity, AMD/RCM total times were 2.712/4.960 ms (run 46936225955), 4.295/3.691 ms (46936832825), 3.578/3.893 ms (46937591606), 2.588/4.405 ms (46938409389) and 1.424/2.818 ms (46938764742). AMD was faster in four of five graph samples, but this graph-only result is not a finite-element Q4 matrix and cannot decide Q4 default ordering. Three later documentation-triggered full reruns [46939895075](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075), [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221) also passed 10 files/56 tests and the Chromium Worker; their Q4 AMD/RCM medians were 18.751/8.052, 8.806/10.178 and 11.466/9.360 ms. Across all eight Q4 samples, AMD was slower in six and faster in two, while its factor fill remained higher in every Q4 sample. They are supplemental reruns, not part of the five-run comparison table. Three further documentation-triggered runs [46939895075](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46939895075), [46940130849](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940130849) and [46940539221](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46940539221) also passed the 10-file/56-test suite and real Chromium Worker. Their Q4 AMD/RCM medians were 18.751/8.052, 8.806/10.178 and 11.466/9.360 ms respectively. Across all eight samples, AMD was slower in six and faster in two, while its factor fill remained higher in every Q4 sample.

**Decision:** retain the current ordering default; AMD remains optional/experimental. Worker-inclusive timing, larger and irregular Q4 meshes, peak memory, cross-run stability, production CSP/non-root base path and broader qualification remain open.

## 9. Reproduction entry points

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

## 10. Evidence retention and release packaging

1. Preserve the exact source commit, workflow run, artifact ID, input parameters, mesh family, material, boundary conditions, solver/preconditioner and tolerances.
2. Download artifacts before their 90-day expiry when they are required for a release or qualification record.
3. Retain the raw JSON and complete workflow log; do not preserve only screenshots or a summary table.
4. Keep artifacts from preliminary formulations separate from the current accepted protocol.
5. Record skipped tests, runner failures and missing artifacts as such; never recast them as numerical passes.
6. Re-run a benchmark only when source, input, dependency, runner or protocol changes materially, or when the artifact is missing/expired and the evidence is needed.
7. Do not repeatedly poll completed runs or launch CI for documentation-only changes.

## 11. Open evidence gaps

- A single controlled archive/reproducibility manifest that bundles input model, mesh, dependencies, environment, solver settings, raw results and hashes is not yet implemented.
- Some benchmark documents have workflow/artifact references but do not yet share one machine-readable metadata schema.
- The Q4 adaptive production evidence is limited to the documented mesh/domain and achieved-DOF fixtures; more matched pairs and independent topologies are needed for general strategy conclusions.
- Sparse solver benchmarks do not yet instrument peak memory across all methods and representative topologies.
- Q8 random evidence now has a crossed 3-seed/3-amplitude ensemble, but it does not qualify Q8 as a general production element or validate physical predictions.
- Q9 remains a comparison kernel; its evidence does not establish a general Q9 solver.
- No controlled experimental validation dataset is indexed.

## 12. Change control

Whenever a new benchmark or evidence workflow is added:
- add its problem definition and QoI to the catalogue;
- add exact test paths and reference provenance;
- record code commit, run ID, status and artifact ID;
- summarize numerical results and limitations in a dedicated report;
- update the capability qualification register and traceability matrix;
- do not change acceptance thresholds after observing the result without a documented engineering change.


### Rust/WASM Q4 full-field QoI differential (2026-12-09)

| Study | Workflow run | Source commit | Artifact | Primary source |
|---|---:|---|---:|---|
| Full-field TypeScript↔Rust/WASM Q4 differential: five regular mesh sizes, distorted mesh and combined distributed loads | [48381400514](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400514) | `64d592345814f69ccc7deedee7302f389f056f9c` | [16324605810](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400514/artifacts/16324605810) | `docs/rust-q4-qoi-comparison-fa.md`; CSV `docs/rust-q4-qoi-comparison-summary.csv` |

All seven scenarios passed the predeclared field, geometry, residual and equilibrium tolerances. The largest tested model had 256 Q4 elements and 578 DOFs. This is case-bounded cross-engine verification, not an external-code or experimental validation.

General CI run [48381400513](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48381400513) on the same source commit had successful TypeScript validation but failed one unrelated paused Sketch schema test (`ENTITY_REVIEW_REQUIRED` expected); 112 test files passed and 11 were skipped. Do not interpret that run as a Rust/Q4 QoI failure.

### CalculiX CPS4 multi-element Q4 patch (2026-12-09)

| Study | Workflow run | Source commit | Artifact | Primary source |
|---|---:|---|---:|---|
| 2×2 four-element affine uniaxial plane-stress patch; coordinate-based mapping of 8 CPS4 points per element to four Q4 in-plane Gauss points | [48383902714](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902714) | `aca74cf4357063a3b6512481b54f9f90dd8958a1` | [16326630142](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/48383902714/artifacts/16326630142) | `docs/calculix-q4-multielement-patch-fa.md`; summary JSON in the workflow artifact |

All 284 scalar comparisons passed. The worst normalized difference was 0.30 of its allowed tolerance. This verifies the affine multi-element patch only; the next external case must have a non-uniform stress field to challenge Gauss-point matching.