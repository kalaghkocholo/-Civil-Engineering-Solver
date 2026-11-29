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
