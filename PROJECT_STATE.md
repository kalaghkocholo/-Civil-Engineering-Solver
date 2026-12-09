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

## 3. Active workstream — Rust/WASM qualification gate

**Status: ACTIVE**

Objective: close the end-to-end qualification sequence in the agreed order. Do not jump ahead or start a parallel workstream.

### RUST-E2E-01 — Re-run Browser UI E2E on latest main

- Status: **OPEN**
- Required action: trigger/re-run the Browser UI E2E workflow against the exact current `main` head.
- Acceptance: workflow completes and the Browser UI E2E job itself is green. If the run fails, classify it as a product/test failure or infrastructure failure using job steps/logs; do not infer from a missing artifact alone.
- Record: run ID, head SHA, job conclusion, and relevant logs/artifacts.
- Do not create a commit just to trigger the workflow if a manual workflow-dispatch/re-run action is available.

### RUST-VERCEL-02 — Verify actual Vercel Production deployment

- Status: **QUEUED — blocked until RUST-E2E-01 is closed**
- Required action: inspect the Vercel project/deployment records and verify the actual Production deployment serving the current approved `main` commit.
- Acceptance: record deployment ID, URL/domain, environment = Production, source branch, source commit SHA, deployment/build status, and a live smoke-test result.
- A Vercel Preview deployment, local build, or CI build alone does not satisfy this gate.
- Do not deploy/promote/rollback or change Vercel settings without explicit authorization.

### RUST-QOI-03 — Broaden independent engineering QoI comparisons

- Status: **QUEUED — blocked until RUST-VERCEL-02 is closed**
- Required action: extend independent comparisons for larger meshes and multi-element problems.
- Acceptance: define the quantities of interest, reference source/method, mesh sizes, tolerances, and reproducible artifacts before interpreting results. Separate verification from validation; report numerical differences rather than claiming universal accuracy.
- Record each benchmark and its evidence artifact/commit.

## 4. Queued workstream — L-shape stress-fit study

**Status: QUEUED / PAUSED while the active qualification gate is in progress.**

This is a separate numerical-study workstream, not a continuation of the Rust/WASM E2E sequence. Do not silently substitute it for the active task.

Known recent repository work:
- Commits `7bc24c54d8bba0ebb8d9f42244fb97814b3170ba`, `1dd25be1e2aaecf6322a664dea2023307f676bd1`, and `8520ac8069dde0b024bb4351029934c65bdfa8ed` refine the L-shape near-corner stress-fit evidence and add/assert a background-adjusted power-law fit.
- The L-shape formulation evidence workflow passed on current head (run 48323607720).
- This passing workflow is not, by itself, proof that all requested sensitivity studies are complete.

When this workstream is reactivated, proceed in this order:
1. **LSTRESS-01 — Radial sampling stability:** increase radial sample count and quantify changes in fitted order, amplitude, background, R², and RMSE.
2. **LSTRESS-02 — Mesh-size sensitivity:** compare the current 64-resolution study with finer meshes; record convergence and cost.
3. **LSTRESS-03 — Stress-component separation:** examine relevant stress components independently and establish whether the apparent fit is driven only by maximum principal stress.
4. Summarize evidence and limitations before recommending any formulation/default change.

Do not change the default Q4 formulation until the evidence supports it and the decision is explicitly reviewed.

## 5. Completed / established decisions

- Main-only workflow; no unnecessary branches.
- TypeScript remains the production/reference solver.
- Rust/WASM is experimental and must remain isolated until qualification gates are satisfied.
- The Rust/WASM JSON contract mapping for `edgeTractions` and `bodyForces` was already implemented and tested in earlier work; do not repeat that fix absent a regression.
- The current L-shape study includes a background-adjusted radial power-law fit and corresponding evidence assertions (see the code baseline commit above).

## 6. Session start protocol

At the start of every Civil work session:
1. Fetch this file from `main`.
2. Fetch the latest `main` commit; do not rely on a remembered SHA.
3. Read the status of the single ACTIVE task and its dependent tasks.
4. Inspect the latest relevant workflow/deployment evidence.
5. State the active task and its acceptance criteria before acting.
6. If the user's request explicitly changes priority, update this file's workstream statuses and explain the change; otherwise continue the current ACTIVE task.

## 7. Session close / handoff protocol

Before ending a work session or moving to a new conversation:
1. Update this file on `main` with completed work, exact evidence, failures, and remaining work.
2. Record the new head SHA after the update.
3. Keep unfinished tasks OPEN/QUEUED/BLOCKED; never mark them complete based on intention or partial execution.
4. Set exactly one next ACTIVE task.
5. Include a short handoff statement in the final response: active task ID, last verified commit, evidence, and exact next action.

## 8. Change log

- 2026-12-09: Initial central project-state register created from live GitHub main head and verified workflow records. Register creation commit: `d7fd3fb7e92da2c30f28af8c3ca018da79ecfaf0`. No solver/application code changed.
- 2026-12-09: Clarified that the recorded code baseline is the pre-register application commit; the live `main` HEAD must always be fetched because every state-register update itself creates a new commit.
