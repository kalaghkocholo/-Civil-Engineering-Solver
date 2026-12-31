# Mission 6A — Truss Solver Numerical Hardening

**Overall status: Done.** Task 0 and Tasks 1A–1D were completed and verified within the scope of this mission. The `typescript-truss-dense` engine remains Experimental — Not Production Qualified.

## Initial repository state

- Branch: `main`
- Initial HEAD: `77ce29cc00654c07a6302d0a0b6afbcb2f02c35b`
- Initial `git status --short --branch`: `## main...origin/main`; modified `tsconfig.app.tsbuildinfo`; untracked `javad/dastor6.md`, `javad/dastor7.md`, `javad/mission-5-truss-solver-qualification-report.md`, `src/fem/typescript-truss-qualification-evidence.test.ts`, and `src/fem/typescript-truss-qualification.test.ts`.
- All pre-existing user files were retained. `tsconfig.app.tsbuildinfo` was already modified initially and remains modified; typecheck/build may regenerate it, so its initial contents were not reconstructed.
- No branch change, commit, or push was made.

## Task 0 — Test completion failure

**Status: Done.** Vitest includes `src/**/*.test.ts` and `scripts/**/*.test.ts`; the `npm test` script is `vitest run`. Recent commits did not show a recent truss change causing a regression. The two pre-existing untracked truss evidence tests were inspected and left intact.

The controlled serial reproduction was:

```text
timeout 180s npm test -- --reporter=verbose --no-file-parallelism
```

It exited `124` at 180 seconds without a summary. The last visible output was successful Q8 manufactured-solution work. The run had already spent tens of seconds in Q4 benchmark cases, including approximately 41.2 seconds in a critical-zone study and 68.1 seconds in a locking study. No hanging truss Promise, worker, or open handle appeared.

The full default-parallel suite did finish when allowed to run longer:

```text
timeout 360s npm test -- --reporter=verbose
```

Final result: **174 test files passed, 11 skipped; 1,201 tests passed, 11 skipped; duration 270.48 seconds; exit 0.** The 11 skips were the repository's gated production/integration evidence runs. This reproduces the reported symptom under a 180-second external limit and shows that normal Vitest execution reaches its summary at roughly 4.5 minutes. The supported cause is suite duration under the shorter limit, not a test hang. No timeout setting was increased and no test was removed or skipped.

## Task 1 — Numerical and engineering reliability

### 1A — Cholesky factorization

**Status: Done.** Replaced Gauss–Jordan with Jacobi-scaled Cholesky and triangular solves. The reduced matrix symmetry check uses `64 * Number.EPSILON * max(1, maxAbs(Kscaled)) * n`. Relative pivots at or below `2 * Number.EPSILON * n` on the scaled matrix are rejected. Stable failure codes are `truss-mechanism`, `truss-singular-stiffness`, and `truss-factorization-failed`. Successful factorization is recorded and the SPD class is based on the observed factorization.

### 1B — Condition estimation

**Status: Done.** Computes exact raw and Jacobi-scaled matrix 1-norms and deterministic Hager/Higham-style inverse-norm estimates using uniform, alternating, and basis starting vectors. Reports `conditionEstimate1Raw`, `conditionEstimate1Scaled`, estimation method, and factorization status. The scaled estimate alone gates warning at `1e8` and failure at `1e12`; raw condition is informational. Factorization failure occurs before estimation. The estimator is not a guaranteed upper bound, and a result below WARN does not prove the exact condition number is below WARN. Thresholds are initial screening criteria, not universal engineering limits.

### 1C — Small-displacement validity

**Status: Done.** Computes the controlling maximum relative end displacement per member and reports maximum node displacement divided by shortest member length as information. Thresholds are `1e-2` warning and `1e-1` failure. Both threshold equality cases, values below/between/above, a long flexible bar, and the required two-member `0` / `1e-7` rad, `EA=1e6 N`, `(1,1) N` case are covered. The near-mechanism result is failed with exactly `truss-small-displacement-invalid` in its engine diagnostics. The condition and displacement checks remain independent.

### 1D — Reusable result validator

**Status: Done.** Added `validateTrussRequestResult` / `validateTrussResult` and invoke it independently in the adapter, orchestrator, and `restoreTrussWorkspaceResult`. It checks requested displacement/reaction/stress/strain dimensions, mandatory member-force dimensions, exact unique node/member IDs, finite nested numeric values, requested energy and residuals, convergence and factorization diagnostics, free-DOF reactions with a scale-relative tolerance, request/model/revision identity, and member-force/stress consistency. The workspace adds a per-solve `modelRevisionId` token and checks it again at restore. Backward-compatible external requests may omit revision metadata; in that case revision ownership cannot be established by the contract.

## Verification ledger

| Command | Actual result |
|---|---|
| `timeout 180s npm test -- --reporter=verbose --no-file-parallelism` | Exit 124 at 180s; no summary; still processing successful Q8 tests. Incomplete, not reported as a pass. |
| `npx vitest run src/solver.test.ts src/fem/truss-hardening.test.ts src/fem/typescript-truss-solver-adapter.test.ts src/fem/solver-orchestrator.test.ts src/fem/typescript-truss-qualification.test.ts src/fem/typescript-truss-qualification-evidence.test.ts src/fem/solver-contract.test.ts --reporter=verbose --no-file-parallelism` | 7 files passed; 76 passed, 0 failed, 0 skipped. |
| Individual `npx vitest run <file> --reporter=verbose` for the seven files above | All passed: solver 9, hardening 9, adapter 6, orchestrator 18, contract 24, qualification 7, evidence 3; **76 total passed**. |
| `timeout 360s npm test -- --reporter=verbose` | Exit 0; 174 files passed, 11 skipped; 1,201 tests passed, 11 skipped; 270.48s. |
| `npm run typecheck` | Passed after final code changes. |
| `npm run build` | Passed after final code changes; Vite retained its advisory that chunks above 500 kB exist. |
| `git diff --check` | Passed. |

During development, focused runs exposed outdated method/error-code expectations and test fixtures that crossed the newly required physical-validity threshold. Those assertions were updated only where the accepted algorithm or required status behavior changed; reference values were not weakened. The final focused and full suites above pass.

## Mission changes

Mission source/test/document changes:

- `src/solver.ts`
- `src/fem/solver-contract.ts`
- `src/fem/typescript-truss-solver-adapter.ts`
- `src/fem/solver-orchestrator.ts`
- `src/fem/solver-client.ts`
- `src/fem/truss-result-validator.ts` (new)
- `src/fem/truss-hardening.test.ts` (new)
- `src/fem/typescript-truss-solver-adapter.test.ts`
- `docs/AI_COLLABORATION_PROTOCOL.md` (appended under “اصلاحیه گام ۲”)
- `javad/mission-6-truss-hardening-report.md` (this report)

The original untracked qualification tests/reports and other user changes remain. No Q4, EAS5, Rust/WASM, unrelated architecture, or qualification record was changed. The build output under ignored `dist/` was generated by the requested build.

## Remaining engineering limits

- Hager/Higham estimates are not rigorous upper bounds.
- Pivot, condition, and displacement thresholds are screening defaults and require engineering judgment for specific models.
- The dense solver remains capped at 300 DOFs and experimental.
- Revision metadata remains optional for backward compatibility with external callers that do not provide it.

## Final Git state

- Branch: `main`
- Initial and final commit: `77ce29cc00654c07a6302d0a0b6afbcb2f02c35b`
- Final `git status --short --branch`: `## main...origin/main`; modified `docs/AI_COLLABORATION_PROTOCOL.md`, `src/fem/solver-client.ts`, `src/fem/solver-contract.ts`, `src/fem/solver-orchestrator.ts`, `src/fem/typescript-truss-solver-adapter.test.ts`, `src/fem/typescript-truss-solver-adapter.ts`, `src/solver.ts`, and `tsconfig.app.tsbuildinfo`; untracked the five initial user files plus this report and the two new truss validator/test files.
- No stage, commit, push, reset, clean, or branch operation was performed.


## Mission 6B — Independent truss verification (partial implementation)

**Base:** `main` at `9515b85bdc558a9f5fbce5d4462c717904f11720`.  
**Scope:** analytical symmetric three-bar benchmark, independent NumPy differential references, invalid-input rejection.  
**Status at implementation commit:** source changes committed; GitHub Actions execution is the required runtime verification. The mission is not fully closed until Actions passes and the remaining source-reference tasks below are resolved.

### Implemented
- Added four analytical symmetric three-bar cases at 15°, 30°, 45° and 60°. The central bar has length (L), the two inclined bars have vertical projection (L), and all three supports are fixed. With downward load magnitude (P), the signed compression forces and displacement are checked against:
  - (delta_y=-PL/[EA(1+2cos^3\theta)])
  - (N_v=-P/(1+2cos^3\theta))
  - (N_i=-P\cos^2\theta/(1+2\cos^3\theta))
  - each inclined support vertical reaction (P\cos^3\theta/(1+2\cos^3\theta)).
- Added a standalone NumPy direct-stiffness reference generator with fixed seed `20261231`, 32 valid triangle-truss fixtures, 7 invalid-input fixtures, and 17-significant-digit JSON output. The independent reference computes displacement, axial force, stress by (N/A), support reactions, force/moment balance, and raw/Jacobi-scaled 1-norm condition numbers.
- Added TypeScript differential tests with condition-aware, scale-relative tolerances. The fixture generator is run by CI before typecheck/tests; the generated JSON is preserved as a workflow artifact.
- The 32 generated models contain 3 nodes each (not a 35-node stress test). This is a deliberate limitation of this first independent differential set; it does not claim large-model coverage.

### Local generator evidence
- Python `3.13.5`, NumPy `2.3.5`.
- 32 valid + 7 invalid fixture records generated with seed `20261231`.
- Re-running the generator produced byte-identical JSON.
- Reference-solve residuals and force/moment balance were checked in the independent generator. This does **not** substitute for running the TypeScript tests against the production kernel.

### Explicitly unresolved
- **Textbook benchmark (Task 2B):** no exact textbook problem/page/edition and matching published reference values were verified. No source or numerical answer is invented; this task remains open.
- **Unit-comment correction (Task 2D):** the current tracked `src/solver.test.ts` contains no non-orthogonal fixture with a mismatched mm/m comment, and the expected older qualification test paths are not present on this `main`. No unrelated comment was changed. Task 2D remains unperformed pending identification of the exact fixture.
- No solver algorithm or production capability was changed. `typescript-truss-dense` remains Experimental — Not Production Qualified.
