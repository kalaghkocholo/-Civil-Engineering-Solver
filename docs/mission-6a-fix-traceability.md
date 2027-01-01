# Mission 6A-FIX: requirement-to-test traceability

Branch: `claude/mission-6a-fix`. Status words: **Covered** (a test asserts it), **Partial** (asserted only
indirectly or for part of the requirement), **Gap** (no test found), **Not verified** (test may exist but was not
inspected). Paths are relative to `src/fem/` unless noted. This table was produced by reading the test sources;
it is NOT a record of a test run.

## 1A. Cholesky factorization

| Requirement | Test | Status |
|---|---|---|
| Factorization observed, matrix class basis is `factorization-observed` | `truss-hardening.test.ts` > reports observed Cholesky factorization and both deterministic condition estimates | Covered |
| Asymmetric matrix rejected | `truss-hardening.test.ts` > reports symmetry, non-positive pivot and near-zero pivot factorization failures | Covered |
| Non-positive pivot / near-zero relative pivot rejected with typed error | same test (`TrussSolveError`, message checks) | Covered |
| Mechanism rejected with stable code `truss-mechanism` | `truss-independent-verification.test.ts` > rejects mechanism | Covered |
| Factorization success is distinct from a condition failure | `truss-hardening.test.ts` > keeps successful factorization distinct from a high condition estimate failure | Covered |
| Scale-varied models | `truss-hardening-fix.test.ts` (180 values of E on one joint), ladder of 276 DOF; `truss-scale-invariance.test.ts` (length scaling 1e-2 .. 1e4) | Covered (E and length scaling); force-scaling case only in the Mission 5 evidence tests |
| Error code for non-finite solve | none found | Gap (low risk: solve already rejects non-finite values) |

## 1B. Condition estimation

| Requirement | Test | Status |
|---|---|---|
| Raw and Jacobi-scaled estimates reported | `truss-hardening.test.ts` (first test) | Covered |
| Estimator never exceeds the exact inverse 1-norm (lower bound) | `truss-hardening-fix.test.ts` > Hager/Higham inverse 1-norm estimator (2x2 case and 100 random SPD matrices) | Covered |
| Estimate never below 1 (clamp) | `truss-hardening-fix.test.ts` > condition estimates are never below 1 | Covered |
| Scaled estimate inside [WARN, FAIL) gives warning only | `truss-hardening.test.ts` > warns on a scaled condition estimate in the screening band | Covered (numpy check: cond_1 scaled = 1.2e8, raw = 3.1e11) |
| Scaled estimate >= FAIL gives failed status and stable code | `truss-hardening.test.ts` > keeps successful factorization distinct... (numpy check: scaled 4.0e12) | Covered |
| Raw estimate >= `TRUSS_CONDITION_RAW_WARN` gives a non-failing contrast warning | `truss-hardening-fix.test.ts` > near-mechanism: Jacobi scaling hides the soft DOF | Covered |
| Ordinary models carry no contrast warning | `truss-hardening-fix.test.ts` > ordinary models carry no stiffness-contrast warning | Covered |
| Exact equality at the condition thresholds (== WARN, == FAIL) | none | Gap (needs the classification pulled into a pure function; the estimate cannot be tuned to an exact threshold) |
| Invariance of both estimates under length scaling | `truss-scale-invariance.test.ts` | Covered (new) |

## 1C. Small-displacement validity

| Requirement | Test | Status |
|---|---|---|
| Constants 1e-2 / 1e-1 | `truss-hardening.test.ts` > applies displacement warning and failure thresholds | Covered |
| below WARN, exactly WARN, between, exactly FAIL, above FAIL | same test (0.005, 0.01, 0.05, 0.1, 0.2) | Covered |
| Critical member and ratio reported | same test (`criticalMemberId`, ratio value) | Covered |
| Long flexible member is not rejected | `truss-hardening.test.ts` > allows a long flexible member | Covered |
| Mission 5 near-mechanism fixture no longer a reliable completed result | `truss-hardening.test.ts` > fails the required near-mechanism fixture; `truss-hardening-fix.test.ts` | Covered |
| Hand-derived nonorthogonal joint keeps its original numbers (kernel), is rejected by the adapter, passes when E is scaled by 1e6 | `truss-hardening-fix.test.ts` (3 tests) | Covered |
| Ratio is invariant under length scaling and linear in load | `truss-scale-invariance.test.ts` | Covered (new). NOTE: the earlier requirement text "scale lengths and forces consistently keeps the ratio" was wrong: that multiplies the ratio by the factor |
| Limitation: the ratio only fires when the load excites the soft DOF | documented in solver.ts comment; no dedicated test | Partial |

## 1D. Result validation

| Requirement | Test | Status |
|---|---|---|
| Wrong dimensions (displacements, reactions, forces, stresses, strains) | `truss-hardening.test.ts` > rejects malformed dimensions... (pop mutations) | Covered |
| Non-finite values (NaN, +/-Infinity) | same test | Covered |
| Duplicate, missing and unexpected entity IDs | same test | Covered |
| Nonzero reaction at a free DOF | same test | Covered |
| Request id / model revision mismatch | same test | Covered |
| Force/stress inconsistency, convergence flag, invalid diagnostics | same test | Covered |
| Validation on the workspace restore path (stale identity rejected) | `truss-hardening.test.ts` > validates independently on the workspace result restore path | Covered |
| Validation independently re-run in the orchestrator (adapter result tampered, orchestrator must reject) | `solver-orchestrator.test.ts` | Not verified |
| Energy / residual fields negative or missing | none found | Gap |

## Evidence-quality finding (6B, affects the meaning of "independent")

`truss-independent-verification.test.ts` builds every NumPy fixture with `modelFor`: 3 nodes (A, B, C), nodes A and B
fully fixed, one free joint C. Each fixture is therefore a 2-free-DOF system and member AB (between two fixed nodes)
carries no force. The assertion `maxNodeCount <= 40` does not change that. The differential reference has not
yet exercised assembly or Cholesky on a multi-DOF system, although the mission required models "up to ~40
nodes". Its tolerance floor (2e-8 relative) and the comparison of the Hager estimate with the exact NumPy condition
number at 2e-8 are only justified for n = 2. Required follow-up: regenerate fixtures from the Python generator with
grid/Warren-type trusses of 10 to 40 nodes (mixed supports, random E and A, exactly horizontal and vertical
members), compare the condition estimate only as a lower bound, and derive tolerances from the documented
cond * eps policy.

## Not done in this branch

- Splitting slow Q4 benchmark tests from `npm test` (requires measured per-file durations; do not guess file names).
- Exact-threshold tests for the condition classification.
