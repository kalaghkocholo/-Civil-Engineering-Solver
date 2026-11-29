# Production evidence review — 2026-11-29

**Repository:** kalaghkocholo/-Civil-Engineering-Solver  
**Branch:** main  
**Review baseline:** commit da4e15daa63401541beb7bf953eae4ea94c58a33  
**Purpose:** Record the first production-only runs of the Inglis adaptive studies and Q4 sparse-ordering benchmark. This is numerical verification/performance evidence for the stated fixtures, not independent software validation, experimental validation, code compliance or design certification.

## 1. Run and artifact register

| Study | Workflow run | Commit | Result | Artifact |
|---|---:|---|---|---|
| Inglis adaptive mesh/domain matrix | 46296856071 | 58c3e014e9333e0cf9e715ebb433d03b80ff7e87 | success | 15323748117 |
| Inglis achieved-DOF budget sweep, two cycles | 46297085574 | da4e15daa63401541beb7bf953eae4ea94c58a33 | success | 15324587188 |
| Q4 sparse-ordering, five repetitions | 46297085604 | da4e15daa63401541beb7bf953eae4ea94c58a33 | success | 15324795002 |

The production workflows are separately triggered from the ordinary CI workflow. Their JSON artifacts are retained for 90 days. The CI run 46297085720 for commit da4e15daa63401541beb7bf953eae4ea94c58a33 completed successfully: 57 test files passed, 340 tests passed, 3 opt-in production tests remained skipped in the ordinary suite, TypeScript/Vite production build passed, and npm audit reported zero vulnerabilities. The three production studies above were executed by their dedicated workflows, not counted as ordinary CI tests.

## 2. Inglis adaptive mesh/domain matrix

**Configuration:** sparse IC(0)-PCG; one adaptive cycle; maximum 3,500 DOFs per adaptive solve; Q4 mesh families 16×4, 24×6 and 32×8; square-domain half-widths 4 and 6; exact physical major-axis stress samples at x = a + {0.1, 0.25, 0.5}, y = 0. The reference is the infinite-plate analytical field in Oore & Oore (2024), Eq. 37. Finite square boundaries and straight-sided Q4 ellipse geometry remain sources of discrepancy.

RMS normalized QoI errors and achieved DOFs:

| Half-width | Mesh | Global Dörfler DOF / RMS | Critical-zone DOF / RMS | DOF gap |
|---:|---:|---:|---:|---:|
| 4 | 16×4 | 302 / 0.131359 | 296 / 0.147603 | 1.99% |
| 4 | 24×6 | 592 / 0.030522 | 564 / 0.060746 | 4.73% |
| 4 | 32×8 | 960 / 0.096444 | 864 / 0.112862 | 10.00% |
| 6 | 16×4 | 300 / 0.194362 | 290 / 0.285768 | 3.33% |
| 6 | 24×6 | 608 / 0.129034 | 584 / 0.175291 | 3.95% |
| 6 | 32×8 | 948 / 0.053199 | 860 / 0.037937 | 9.28% |

- Global Dörfler has lower RMS error in five of six cases. Critical-zone weighting is better only for the 32×8 mesh in the half-width-6 domain.
- For half-width 6, RMS error decreases across these three mesh levels for both strategies. For half-width 4, both sequences are non-monotone.
- The largest reported PCG relative residual is about 9.57e-10; the largest relative force-balance measure is about 2.14e-9.
- This is a one-cycle study and the two strategies do not have equal achieved DOFs. It does not establish universal superiority, certified estimator effectivity or independent validation.

## 3. Inglis achieved-DOF budget sweep

**Configuration:** half-width 6; 32×8 base mesh; two adaptive cycles; ceilings 1,500, 2,000, 2,500, 3,000 and 3,500 DOFs; matching tolerance 3%; sparse IC(0)-PCG.

| Strategy | Achieved DOF | Cycles | RMS normalized error | Relative residual | Relative force balance | PCG iterations |
|---|---:|---:|---:|---:|---:|---:|
| Global Dörfler | 1,454 | 2 | 0.036117 | 9.61e-10 | 3.99e-10 | 83 |
| Critical-zone weighted | 1,412 | 2 | 0.042401 | 9.20e-10 | 1.24e-9 | 85 |

One one-to-one pair was found, with a 2.8886% achieved-DOF gap; there were no unmatched candidates in this run. Global Dörfler has the lower RMS error for this single pair. Although the workflow passed and the pair meets its declared tolerance, one pair from one mesh/domain family is insufficient for a general strategy ranking or trend claim. Additional mesh families and multiple matched pairs remain necessary.

An earlier one-cycle run (46296856142) passed its assertions but produced no pair within 3%: it yielded 948 versus 860 DOFs (about 9.28% gap). This is why a green test alone is not a sufficient interpretation of achieved-budget evidence.

## 4. Q4 sparse Cholesky ordering benchmark

**Configuration:** one warm-up per ordering, five measured repetitions; divisions 12, 16 and 20; affine patch and loaded cantilever; Natural, RCM and the exact minimum-degree heuristic; sparse-direct Cholesky. Times below are medians in milliseconds from the successful run.

| Scenario | Divisions | Total / free DOF | Natural ms / fill | RCM ms / fill | Minimum-degree ms / fill |
|---|---:|---:|---:|---:|---:|
| Affine patch | 12 | 338 / 242 | 43.307 / 3,630 | 39.198 / 4,412 | 48.226 / 2,629 |
| Cantilever | 12 | 338 / 312 | 25.147 / 5,316 | 26.040 / 6,416 | 80.333 / 4,201 |
| Affine patch | 16 | 578 / 450 | 62.831 / 10,250 | 30.887 / 12,797 | 66.259 / 7,569 |
| Cantilever | 16 | 578 / 544 | 29.890 / 13,499 | 38.852 / 16,718 | 107.831 / 10,368 |
| Affine patch | 20 | 882 / 722 | 41.947 / 22,093 | 52.257 / 28,007 | 161.202 / 14,825 |
| Cantilever | 20 | 882 / 840 | 45.840 / 27,429 | 92.226 / 35,866 | 216.967 / 18,255 |

Interpretation:
- Minimum-degree reduced factor fill in all six fixtures but was slower in all six measured medians. Reduced fill did not translate into lower runtime in this implementation/run.
- RCM did not consistently improve Natural ordering: its timing and fill varied by scenario and mesh size.
- Maximum relative factor residual across the recorded cases was about 7.15e-14. Maximum free-DOF residual was about 7.34e-9. Maximum absolute force-balance residual was about 2.51e-8 N.
- Maximum displacement difference between orderings was about 2.06e-18 m; maximum reaction difference was about 1.95e-9 N.
- These are runner-specific timings from a small 2D fixture set. The benchmark does not measure peak memory, does not compare Cholesky with PCG, and does not establish a universal ordering winner.
- The minimum-degree implementation is not AMD and must not be described as production AMD.

## 5. Timeout correction

The first production Q4 ordering attempt (run 46296856094) completed the numerical calculations and printed the JSON report, but Vitest terminated the test at its default 5-second timeout. The test timeout was raised to 60 seconds; the workflow was also changed to retain the raw log artifact even when the test fails. The rerun (46297085604) passed and uploaded both JSON and log. This was a test-harness timeout, not a numerical solver failure.

## 6. Decisions and remaining work

1. Keep global Dörfler as the default adaptive strategy; do not promote critical-zone weighting from these results.
2. Keep sparse-direct Cholesky experimental. Do not select Natural, RCM or minimum-degree as a universal default from this small fixture set.
3. Do not claim AMD: implement or integrate a real AMD ordering only after separate technical and license review.
4. Extend achieved-DOF studies to produce multiple matched pairs across more than one mesh family/domain before drawing strategy conclusions.
5. Benchmark sparse Cholesky against IC(0)-PCG on identical assembled systems and representative sizes/topologies; include achieved DOFs, fill, runtime, memory where measurable, residual, force/moment equilibrium and a predeclared QoI.
6. Continue Q4 shear-locking and distorted-mesh evidence independently from the existing plane-strain volumetric B-bar consistency tests.

**Claim boundary:** these runs are reproducible verification/performance fixtures for the implemented TypeScript Q4 and adaptive paths. They are not independent software validation, experimental validation, code compliance, safety certification or evidence of equivalence to a commercial FEM package.


## 7. Q4 sparse IC(0)-PCG versus direct Cholesky comparison

**Workflow run:** [46310192608](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310192608) — success  
**Commit:** `abd333e42ea54e10f5cc90565a04740580248f90`  
**Artifact:** `15329647024` (JSON report and raw log; retained 90 days)

**Configuration:** identical Q4 SPD models for both methods; affine patch and loaded cantilever; structured mesh divisions 12, 16, 20, 24 and 28; 338–1,682 total DOFs and 242–1,624 free DOFs; one warm-up and five measured repetitions per method/model; PCG with explicit IC(0), tolerance (10^{-11}), and direct sparse Cholesky with RCM ordering. The production assertions include relative solver residual, free-DOF residual, absolute and normalized force/moment equilibrium, displacement/reaction agreement and a predeclared QoI comparison.

| Scenario | Divisions | Total / free DOF | IC(0)-PCG median ms | Direct Cholesky median ms | PCG iterations | Cholesky fill-in | Relative QoI difference |
|---|---:|---:|---:|---:|---:|---:|---:|
| Affine patch | 12 | 338 / 242 | 51.42 | 35.29 | 13 | 4,412 | 0 |
| Cantilever | 12 | 338 / 312 | 21.21 | 45.53 | 24 | 6,416 | 4.32e-14 |
| Affine patch | 16 | 578 / 450 | 65.74 | 59.61 | 15 | 12,797 | 0 |
| Cantilever | 16 | 578 / 544 | 37.43 | 58.09 | 30 | 16,718 | 1.53e-14 |
| Affine patch | 20 | 882 / 722 | 29.88 | 54.03 | 18 | 28,007 | 0 |
| Cantilever | 20 | 882 / 840 | 27.08 | 59.75 | 36 | 35,866 | 8.87e-15 |
| Affine patch | 24 | 1,250 / 1,058 | 34.28 | 108.72 | 21 | 52,180 | 0 |
| Cantilever | 24 | 1,250 / 1,200 | 42.45 | 122.95 | 41 | 61,868 | 5.97e-15 |
| Affine patch | 28 | 1,682 / 1,458 | 63.11 | 186.42 | 23 | 87,136 | 0 |
| Cantilever | 28 | 1,682 / 1,624 | 60.53 | 216.17 | 47 | 100,658 | 7.48e-14 |

**Observed evidence:**
- IC(0)-PCG had a lower median time in 8 of 10 cases; direct Cholesky was faster in the two smaller affine-patch cases. This is runner-specific and does not justify a universal automatic solver threshold.
- Maximum PCG relative residual was approximately (8.99\times10^{-12}); maximum direct residual was approximately (1.26\times10^{-13}).
- Maximum normalized force imbalance was approximately (1.21\times10^{-11}) for PCG and (2.16\times10^{-14}) for direct Cholesky. Maximum normalized moment imbalance was below (1.7\times10^{-14}) for both methods.
- Maximum relative QoI difference was approximately (7.5\times10^{-14}); displacement and reaction comparisons also passed the declared tolerances.
- Direct Cholesky factor fill-in increased to 100,658 entries in the largest cantilever fixture. PCG iteration count increased from 24 to 47 over the cantilever sequence.
- Peak memory was not instrumented; PCG preconditioner storage was not recorded. No memory-efficiency claim is made.
- Direct Cholesky was tested with RCM only in this comparison. The minimum-degree heuristic is not AMD; AMD evaluation remains separate.

**Interpretation and limitations:** this is an initial matched benchmark for two 2D Q4 SPD topologies and five structured mesh sizes on one hosted runner. It supports keeping IC(0)-PCG as the practical baseline for the tested range while retaining sparse-direct Cholesky as an available experimental path. It does not establish a universal crossover point, memory crossover, performance on irregular/unstructured meshes, or industrial validation. The failed preceding run (46310085172) exposed a cancellation-sensitive moment normalization denominator; the denominator was corrected to use sums of absolute moment contributions, and this successful run passed the unchanged (10^{-8}) normalized equilibrium limit.


## 8. Q4 shear-locking diagnostic matrix

**Workflow run:** [46310851590](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46310851590) — success  
**Commit:** `47023b442a2de61e7b3e70e7767911a6ee823109`  
**Artifact:** `15329538441` (JSON report and raw log; retained 90 days)

### Cook membrane

The canonical quantity of interest is the vertical displacement at the **midpoint of the loaded right edge**, not the upper-right corner. The earlier study mistakenly used the corner while comparing against a mid-edge reference; this mismatch caused the apparent non-monotonic discrepancy. The report now records both probes and uses the midpoint for the reference comparison.

| Mesh | Mid-edge (u_y) | Relative error to 23.9642 |
|---:|---:|---:|
| 2×2 | 11.84518 | 50.57% |
| 4×4 | 18.29917 | 23.64% |
| 8×8 | 22.07918 | 7.87% |
| 16×16 | 23.43041 | 2.23% |
| 24×24 | 23.71360 | 1.05% |
| 30×30 | 23.79889 | 0.69% |

The sequence is monotonic toward the literature reference and meets the 2% diagnostic gate at 24×24 and 30×30. The upper-right corner displacement is also recorded separately; it is not the reference QoI used in this table.

### Slender cantilever

Four slenderness ratios (L/H=4,10,20,40) were studied. Each ratio uses three meshes with element aspect ratio 2: ((L/H)\times2), (2(L/H)\times4), and (4(L/H)\times8). The reference is a 1D Timoshenko beam approximation, so the error includes 2D end effects and should be interpreted diagnostically rather than as an exact continuum error.

| (L/H) | Mesh sequence | Finest relative error | Finest solver |
|---:|---|---:|---|
| 4 | 4×2, 8×4, 16×8 | 3.31% | IC(0)-PCG |
| 10 | 10×2, 20×4, 40×8 | 2.78% | IC(0)-PCG |
| 20 | 20×2, 40×4, 80×8 | 2.63% | IC(0)-PCG |
| 40 | 40×2, 80×4, 160×8 | 2.56% | IC(0)-PCG |

All cantilever meshes had max aspect ratio 2 and zero Q4 mesh-quality warnings. The largest cantilever had 2,898 total DOFs and used 271 PCG iterations; its relative solver residual was approximately (8.37\times10^{-9}). Across the matrix, force and moment equilibrium remained within the test's absolute limits.

**Interpretation:** the existing fully integrated Q4 shows strong coarse-mesh underprediction in bending-dominated cantilevers; refinement reduces the Timoshenko-reference error, but the finest (L/H=40) case still differs by about 2.56%. This is consistent with a remaining shear-locking sensitivity, not evidence that locking has been removed. The Cook midpoint convergence is satisfactory at 24×24 and 30×30, but it does not replace the slender-beam diagnostic.

**Limitations:** this study characterizes only the current standard Q4 formulation. It does not compare EAS, incompatible modes, assumed-strain, selective reduced-integration or stabilized Q4R formulations. No hourglass-control claim is made. Mesh distortion beyond the Cook trapezoid and broader aspect-ratio variation remain to be tested.


## 9. Standard Q4 versus Pian–Sumihara Q1/PS locking comparison

**Latest production workflow run:** [46312166876](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46312166876) — success  
**Validated commit:** `8f393f771d869c9698714b120a0d255bf3cce460`  
**Artifact:** `15329598806` (JSON report and raw log; retained 90 days). This run includes the Pian–Sumihara formulation and the current Q4 comparison matrix.

Pian–Sumihara Q1/PS was integrated as a separate element formulation in both dense and sparse Q4 solvers. The local five-parameter stress system is condensed to the same eight nodal displacement DOFs. The existing standard Q4 remains unchanged and remains the default.

### Cook membrane midpoint relative error

| Mesh | Standard Q4 | Pian–Sumihara Q1/PS |
|---:|---:|---:|
| 2×2 | 50.571% | 11.831% |
| 4×4 | 23.640% | 3.932% |
| 8×8 | 7.866% | 1.148% |
| 16×16 | 2.227% | 0.338% |
| 24×24 | 1.046% | 0.168% |
| 30×30 | 0.690% | 0.114% |

### Slender cantilever finest-mesh relative error to Timoshenko reference

| (L/H) | Standard Q4 | Pian–Sumihara Q1/PS |
|---:|---:|---:|
| 4 | 3.310% | 0.890% |
| 10 | 2.781% | 0.297% |
| 20 | 2.632% | 0.139% |
| 40 | 2.562% | 0.067% |

Across the tested Cook and cantilever meshes, Q1/PS materially reduced the displacement error relative to standard Q4. The largest contrast is the coarse (L/H=40), 40×2 cantilever: 29.131% standard-Q4 error versus 0.170% Q1/PS error. The Timoshenko reference remains a 1D diagnostic approximation, not an exact 2D elasticity solution.

**Implementation checks:** the local Q1/PS matrix is 8×8 after condensation; its local five-parameter matrix is solved as an SPD system. Tests cover constant-strain patches on rectangular, skew and distorted convex quadrilaterals, plane stress and plane strain, stress recovery at Gauss points, stiffness symmetry and positive strain energy. A near-incompressible plane-strain finite-value test is included in the latest CI stream; it is not a volumetric-locking benchmark.

**Limitations:** this is one linear isotropic Q4 study on the specified Cook trapezoid and aspect-ratio-2 cantilevers. It does not establish nonlinear robustness, severe-distortion robustness, a near-incompressible volumetric-locking benchmark, EAS Q1/E4T behavior, hourglass stability, or universal performance. No timing superiority is claimed. Keep standard Q4 as the default until broader validation is complete; expose Q1/PS as an explicit user-selected formulation.


## 10. Near-incompressible plane-strain Lamé cylinder

**Latest auto-preconditioner workflow run:** [46313018383](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46313018383) — success  
**Commit:** cfb9db3e3b3d31f3848a8a0b4f2f6787cd28809e  
**Artifact:** 15330742350 (JSON report and raw log; retained 90 days). This run also asserts that automatic selection uses IC(0) on smaller cases and falls back to Jacobi-PCG on larger near-incompressible cases.

A quarter-annulus Q4 model with internal pressure, symmetry restraints and plane-strain material \(\nu=0.499\) was compared with the Lamé radial-displacement solution. Four radial/angular mesh pairs were run: 4×8, 8×16, 16×32 and 24×48. The pressure traction on each inner chord was oriented at its mid-angle; the resultant is consistent with the corresponding circular-arc pressure segment.

| Mesh | DOFs | Standard Q4 B-bar inner error | Pian–Sumihara Q1/PS inner error |
|---:|---:|---:|---:|
| 4×8 | 90 | 0.6366% | 1.2474% |
| 8×16 | 306 | 0.1610% | 0.3213% |
| 16×32 | 1,122 | 0.0404% | 0.0810% |
| 24×48 | 2,450 | 0.0179% | 0.0360% |

Both formulations showed monotonic reduction of inner- and outer-radius displacement error. The finest-mesh error was below 0.1% for both; standard Q4 with its plane-strain B-bar treatment was about twice as accurate as Q1/PS on this particular benchmark. This contrasts with the Cook and slender-cantilever shear-locking diagnostics, where Q1/PS was more accurate.

**Solver behavior:** the automatic preconditioner path used IC(0) on the two coarser standard-Q4 meshes and the coarsest Q1/PS mesh. IC(0) failed its positive-definiteness checks on larger near-incompressible systems, and the existing automatic path successfully fell back to Jacobi-PCG. Iterations were 18, 27, 1,009 and 1,833 for standard Q4, and 16, 337, 1,043 and 1,868 for Q1/PS. Relative residuals remained approximately \(10^{-10}\) or lower; force and moment balance remained within the production limits. This validates the existing auto-fallback behavior for this benchmark; explicit IC(0) still fails on the larger cases, while explicit Jacobi remains a valid fallback.

**Limitations:** the quarter-annulus boundaries are polygonal approximations of a circular geometry; the displacement comparison is a linear-elastic plane-strain benchmark, not a nonlinear pressure-vessel validation. Stress singularities at symmetry/pressure boundary junctions are not used as acceptance quantities. The benchmark demonstrates near-incompressible response and mesh convergence for this case, not universal volumetric-locking immunity.
