# Phase 2C — Semantic Validation Report

## Repository baseline

- Branch: `main`
- HEAD: `b09be1a7e15f5788b3662d09e26a49478716fb50`
- The initial worktree was already extensively modified. It matched the Phase 2B report: existing input/UI and package changes, E2E artifacts, audit reports, and untracked `src/engineering/` files. All were preserved.
- No branch switch, reset, clean, deletion, commit, push, merge, deployment, or protected solver/project/persistence edit was made.

## Implemented

- Added registered semantic rules for isotropic linear elastic materials, load kinds and target types, load dimensions and signs, constraint kinds, targets and DOFs, plus extensible geometry/analysis compatibility predicates. Unknown constitutive models and action kinds fail with path-specific issues.
- Material validation checks required `E` and `nu`, positive pressure for `E`, and the isotropic elastic range for Poisson ratio. Action directions must be finite unit vectors in their declared frame dimensions.
- Coordinate validation now checks 2D and 3D orthonormality and determinant +1, parent/child dimensions, missing parents, cycles, and resolution of local chains to a global frame.
- Added a capability evidence predicate registry. Classification consumes registered predicates and keeps physical evidence interpretation separate from formulation and solver compatibility checks. Unknown unmatched evidence is explained as unsupported; missing physical evidence and ambiguous candidates retain clarification results.
- No LCT capability or solver was registered. No converters or dispatch were added.

## Files changed

- Modified `src/engineering/model.ts`
- Modified `src/engineering/classification.ts`
- Modified `src/engineering/engineering.test.ts`
- Created this report

All existing solver contracts, adapters, project formats, InputWorkspace, and persistence paths were left untouched.

## Verification

- `npx vitest run src/engineering/engineering.test.ts` — final exit code **0**; **1 test file passed, 10 tests passed, 0 failed**. The first sandboxed attempt exited **1** because Vite could not write its temporary config under read-only `node_modules/.vite-temp`; the same command then passed with the required filesystem permission.
- `npx tsc --noEmit -p tsconfig.app.json` — exit code **0**.
- These are software checks and do not claim scientific validation.

## Final repository state

- Branch and HEAD remain `main` / `b09be1a7e15f5788b3662d09e26a49478716fb50`.
- The initial dirty and untracked files remain present. The four Phase 2C files above are additional uncommitted changes; there are no other intended modifications from this task.
