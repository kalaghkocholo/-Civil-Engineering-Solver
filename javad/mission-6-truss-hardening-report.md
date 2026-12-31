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


## Mission 6B — Independent truss verification (implementation and CI result)

**Base:** `main` at `9515b85bdc558a9f5fbce5d4462c717904f11720`.  
**Final verification commit:** `79bbf5275e83594e7badd60d82380646b4870a30`.  
**CI:** run #3407 — [successful GitHub Actions run](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/52933576629).

### Implemented and verified
- Four analytical symmetric three-bar cases at 15°, 30°, 45° and 60°. Checked signed member forces, vertical displacement, support reactions, free-DOF residual and equilibrium against the closed-form equations:
  - `uy = -P L / [E A (1 + 2 cos^3(theta))]`
  - `Nv = -P / (1 + 2 cos^3(theta))`
  - `Ni = -P cos^2(theta) / (1 + 2 cos^3(theta))`
  - each inclined support vertical reaction is `P cos^3(theta) / (1 + 2 cos^3(theta))`.
- Added an independent Python/NumPy direct-stiffness generator. Seed `20261231`; 32 valid rotated 3-node triangular truss fixtures and 7 invalid-input fixtures; 17-significant-digit JSON references. It records displacements, member forces, reactions, residuals, equilibrium, and raw/Jacobi-scaled 1-norm condition numbers.
- Added 44 TypeScript verification tests: 4 analytical cases, fixture manifest, 32 NumPy differential cases, and 7 invalid-input rejection cases. The differential checks use scale-aware tolerances and compare condition estimates against the independent references.
- CI now installs NumPy and generates the JSON fixture before typecheck/tests; the generated fixture is uploaded as artifact `mission-6b-numpy-reference-fixtures` (artifact ID `18316637824`).

### Numerical issue found and corrected
- The independent condition-number comparison exposed an unnormalized alternating seed in the inverse 1-norm estimator. Its magnitude could inflate the estimated condition number and create false screening warnings.
- The alternating seed is now normalized to unit 1-norm in `src/solver.ts`. The estimate remains an estimator, not a certified upper bound for arbitrary matrix sizes.
- This correction also exposed that the old warning-band fixture had an actual scaled condition number of about `5.19948e7`, below the unchanged `1e8` warning threshold. The fixture's second member modulus was updated from `1.3e13` to `3e13`; its independent scaled condition number is about `1.19988e8`. The warning/failure thresholds were not weakened or changed.

### GitHub Actions evidence — run #3407
- Python `3.14.4`; NumPy `2.3.5`.
- Fixture generation: 32 valid, 7 invalid, seed `20261231`, maximum 3 nodes per fixture.
- TypeScript validation: passed.
- Unit/integration tests: **173 files passed, 11 skipped; 1,235 tests passed, 11 skipped; 92.57 seconds**.
- Mission 6B verification file: 44 tests passed.
- Vite production build: passed (existing chunk-size advisory remains).
- Fixture artifact upload: passed.

### Explicitly unresolved
- **Textbook benchmark (Task 2B):** no exact textbook problem/page/edition and matching published reference values were verified. No source or numerical answer is invented; this task remains open.
- **Unit-comment correction (Task 2D):** the tracked `src/solver.test.ts` has no non-orthogonal fixture with a mismatched mm/m comment, and the expected older qualification test paths are absent from current `main`. No unrelated comment was changed. Task 2D remains open pending the exact target fixture.
- The 32 differential fixtures are 3-node triangle trusses. They do not establish large-model coverage.
- No new FEM formulation or product capability was added. `typescript-truss-dense` remains **Experimental — Not Production Qualified**.


## Mission 6B — CI execution addendum (2026-12-31)

**Final tested commit:** `79bbf5275e83594e7badd60d82380646b4870a30` on `main`.  
**GitHub Actions run:** CI #3407, run ID `52933576629`, conclusion **success**.

### Verified CI evidence

- Independent NumPy reference generation passed: 32 valid and 7 invalid records; fixed seed `20261231`; Python `3.14.4`, NumPy `2.3.5`.
- TypeScript validation passed.
- Vitest: **173 files passed, 11 skipped**; **1,235 tests passed, 11 skipped**; 92.57 seconds.
- The new `truss-independent-verification.test.ts` passed all 44 tests: four closed-form analytical cases, 32 NumPy differential cases, one fixture metadata check, and seven invalid-input rejection cases.
- Production bundle passed.
- The generated fixture JSON was preserved as CI artifact `mission-6b-numpy-reference-fixtures` (artifact ID `18316637824`).

### Defects discovered and corrected during CI

1. The alternating starting vector in the deterministic Hager/Higham-style inverse-norm estimator was not normalized to unit 1-norm. It was normalized in commit `155eaab3f289cf9ead024463ffe8277b46f68028`. This corrected a scale-dependent overestimate in condition diagnostics; the 32 NumPy condition comparisons now pass.
2. A pre-existing warning-threshold test fixture did not actually exceed the documented (10^8) scaled-condition warning threshold. Its material property was adjusted in commit `79bbf5275e83594e7badd60d82380646b4870a30` so the test represents the intended warning case. The threshold itself was not lowered.
3. JSON fixture import/type assertions were corrected in commits `592ad1bfa1d2a187047e03f5348a100ff44d87e5` and `923beec028be1cf17eb0b43462150d60fc1ae021`; no numerical tolerance was loosened.

### Scope limitations and open items

- All 32 differential fixtures are **3-node triangle trusses**. They do not provide large-node-count stress coverage. The generated metadata explicitly reports `maxNodeCount: 3`; no claim of 35-node coverage is made.
- Task 2B (verified textbook problem with exact edition/page and published reference values) remains open; no unverifiable source or answer was fabricated.
- Task 2D (unit-comment correction) remains open because the previously identified candidate fixture was not found in the current tracked source. No unrelated comment was changed.
- No solver qualification status was upgraded. `typescript-truss-dense` remains **Experimental — Not Production Qualified**.
