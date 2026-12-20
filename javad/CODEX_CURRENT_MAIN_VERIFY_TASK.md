# Codex Task — Current Main Diagnostic Verification

**Assignment ID:** CURRENT-MAIN-DIAGNOSTIC-VERIFY-01  
**Repository:** `kalaghkocholo/-Civil-Engineering-Solver`  
**Branch:** `main` only  
**Mode:** STRICTLY READ ONLY

## Objective

Check whether this Codespaces workspace is exactly synchronized with the latest `origin/main`. Only if the repository-state gate passes, perform a targeted static re-review of the prior diagnostic report at `javad/DIAGNOSTIC_REPORT.md` against the current source.

## Phase 1 — mandatory state gate

Run only these commands:

```bash
git branch --show-current
git rev-parse HEAD
git rev-parse origin/main
git status --short
```

Report the exact outputs.

**STOP immediately** if:
- the branch is not `main`;
- the working tree is not clean;
- local `HEAD` does not exactly equal `origin/main`;
- `origin/main` is unavailable or the state cannot be established reliably.

If any stop condition occurs, report the blocker and do nothing else. Do not attempt to synchronize or repair the workspace.

## Phase 2 — targeted static review (only if Phase 1 passes)

Use the exact synchronized commit SHA as the audit base. Recheck these prior-report topics against current source:

1. Existing build-output and bundle-size observations. Do not build or regenerate `dist`.
2. PDF.js loading and emitted-asset references. Distinguish source facts from old build-output observations.
3. PWA Service Worker precache construction, manifest handling, runtime-cache rules, and cache-version policy.
4. Rust Q4/WASM adapter registration, experimental/opt-in status, solver-class restrictions, resource/deadline handling, and fallback behavior.
5. FEM verification and qualification claims. Distinguish implemented tests/fixtures from executed evidence and engineering qualification.
6. CI claims. Do not infer current CI status from old report text; do not query or run CI.
7. Findings materially affected by changes since the prior audited SHA. Label each: **still valid**, **changed/outdated**, **not reproduced**, or **unverifiable**. Cite current paths/functions/line numbers where possible.

Do not expand into a general architecture review.

## Strict permissions

- Read-only only. Do not create, edit, rename, delete, stage, unstage, commit, push, merge, or publish any file.
- Do not switch branches or change refs.
- Do not run `git pull`, `fetch`, `reset`, `clean`, `checkout`, `stash`, or `rebase`.
- Do not install dependencies or run tests, builds, typechecks, lint, benchmarks, or CI.
- Do not modify application code, configuration, package files, lockfiles, Service Worker, solver/FEM algorithms, documentation, or reports.
- Do not use GitHub API to publish anything.
- If evidence is unavailable, state that explicitly; do not guess.

## Required report to terminal only

Provide:
1. Phase 1 command outputs and pass/stop decision.
2. Exact audited branch and commit SHA, only if Phase 1 passes.
3. Files/functions inspected.
4. A comparison table: prior conclusion, current evidence, status, and impact.
5. Material changes that invalidate earlier conclusions.
6. Remaining risks and evidence gaps.
7. Explicit confirmation that no repository files or Git state were changed and no tests/builds/typechecks/lint/benchmarks/CI were run.

**Acceptance rule:** A stale or dirty workspace is not a current-main audit. If Phase 1 fails, stop after documenting the blocker. This task authorizes no code changes or implementation proposal.
