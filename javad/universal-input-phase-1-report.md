# Universal Input Architecture — Phase 1 Implementation Report

## 1. Initial repository state

- Branch: `main`
- HEAD: `b09be1a7e15f5788b3662d09e26a49478716fb50`
- Initial status: `## main...origin/main`
- Pre-existing modified files: `javad/check.md`, `package-lock.json`, `scripts/e2e/input-workspace.mjs`, `src/input/InputWorkspace.tsx`.
- Pre-existing untracked files: `input-workspace-e2e-webkit.json`, `input-workspace-e2e-webkit.png`, `input-workspace-e2e.json`, `input-workspace-e2e.png`, `javad/input-architecture-compatibility-audit-2026-12-22.md`, `javad/input-e2e-repair-report.md`, `javad/input-system-audit.md`, `product-browser-e2e.json`, `product-browser-e2e.png`, `tsconfig.app.tsbuildinfo`.
- Existing report reconciliation: the audit report correctly identified missing engineering-model, capability, classification, and conversion layers, and the Q8 project persistence gap. Phase 1 adds only foundation modules; it does not alter project schema or claim the existing Q8 persistence gap is fixed.

## 2. Architecture implemented

Added a new `src/engineering/` foundation, separate from the canvas input schema and solver execution contracts:

- `model.ts`: versioned `CIVIL_ENGINEERING_MODEL` v1 envelope with stable document/revision IDs, coordinate frames in SI metres, points, geometry/topology references, material records, loads, constraints, analysis selection and extension payloads. Payloads are JSON-shaped but are only accepted when a matching versioned codec is registered and validates them. The base document does not define a closed union of analysis-family payloads.
- `capabilities.ts`: versioned capability registry and compatibility assessment. Capabilities declare idealization, formulations, required model fields, limitations, compatible adapter IDs, numerical solver choices, and a typed family payload validator. Compatibility results report every mismatch or missing requirement.
- `classification.ts`: deterministic classifier over confirmed, typed engineering evidence. It does not infer engineering facts from canvas appearance, symbols, or unconfirmed recognition. Incomplete evidence returns plain-language clarification requirements; continuum evidence without confirmed discretization returns multiple candidates and an ambiguity.
- `engineering.test.ts`: focused tests for codec registration/validation, topology and frame references, open capability registration, ambiguity/clarification, and accepted/rejected solver compatibility.

No `InputWorkspace` or solver UI redesign was made. No canvas symbol is converted into a load or constraint. Existing solver-specific model contracts and adapters remain unchanged.

## 3. Capability declarations and compatibility

The built-in registry declares:

- **Truss 2D:** connected axial-member idealization; current TypeScript truss adapter; dense direct numerical solver; experimental adapter maturity; no bending behavior.
- **CST:** 2D continuum with plane-stress/plane-strain; current TypeScript continuum adapter; constant element strain limitation; no mixed/B-bar CST declaration.
- **Q4:** 2D continuum with plane-stress/plane-strain and supported standard, Pian–Sumihara and EAS5 options on the TypeScript continuum adapter. Rust/WASM remains explicitly experimental and limited to plane-stress standard formulation.
- **Q8:** 2D continuum with plane-stress/plane-strain; current TypeScript continuum adapter; experimental maturity and sparse-direct solver declaration.

These entries describe declared code paths and limitations; they do not assert scientific qualification or general design readiness. The current runtime solver still uses the existing v1 `SolverRequest` family unions. This phase does not convert the new universal document into those requests, so a model cannot yet be dispatched from this new layer.

## 4. Future LCT extension

A future capability can register a new namespaced capability ID, version, typed payload validator, requirements and compatible adapter declarations in `EngineeringCapabilityRegistry`. The shared engineering document remains unchanged because it stores capability identity and validated codec payloads rather than a central family union. The implementation does **not** register LCT as an active capability or solver. A real LCT implementation will still need its own schema/codec, physical requirements, validator, adapter, numerical implementation and tests before a solver can be selected.

## 5. Classification and solver compatibility behavior

Classification uses only confirmed evidence facts:

- connected axial members versus a deformable filled region;
- two- versus three-dimensional scope;
- confirmed mesh connectivity detail when available.

Missing idealization/dimension yields clarification; non-2D currently yields unsupported; continuum evidence without mesh evidence yields CST/Q4/Q8 candidates with an explicit discretization question. The output records confidence, source evidence IDs, reasons, missing information and ambiguity status. It does not approve engineering data.

Solver compatibility checks model/capability version, declared formulation, registered adapter, adapter formulation, numerical solver, required shared model fields and presence/shape of the typed capability payload. It returns explicit rejection reasons. It assesses compatibility only; it does not execute an adapter or replace current orchestration.

## 6. Exact files created and modified

Created:

- `src/engineering/model.ts`
- `src/engineering/capabilities.ts`
- `src/engineering/classification.ts`
- `src/engineering/engineering.test.ts`
- `javad/universal-input-phase-1-report.md`

No existing source, test, project, configuration, dependency, or lockfile was modified by this implementation. The pre-existing changes listed above remain present. No branch was created or switched.

## 7. Tests and checks

- `npx vitest run src/engineering/engineering.test.ts` — exit code **0**, 1 test file passed, **5 tests passed**.
- `npx tsc --noEmit -p tsconfig.app.json` — exit code **0**.
- `git diff --check` — exit code **0** for tracked changes. The new files are untracked, so this Git check does not inspect them; TypeScript and Vitest did read/compile the new TypeScript files.

An initial run of the new test suite had one failed assertion because the fixture still identified itself as CST while being checked against Q4. The test fixture was corrected, then the complete focused suite passed. These software checks are not scientific validation.

No full test suite, build, browser test, benchmark, or scientific validation was run.

## 8. Remaining limitations and next recommended phase

- The universal model has no UI, storage/persistence, revision migration, approval workflow, canonical hash, or InputWorkspace conversion yet.
- The classifier consumes structured confirmed facts; it is not a natural-language, sketch, OCR, image, table, or CAD interpreter.
- Built-in codec payload guards establish a typed family-specific boundary and key structural requirements, but they do not duplicate every solver validator. Any future converter must perform complete family validation and then pass through existing `validateSolverRequest` before dispatch.
- No safe universal-to-legacy solver converter exists yet. Implement it only after per-family field mapping, units/frames, load semantics, analysis parameters, and loss reporting are specified and covered by round-trip tests.
- Project formats v1–v4 remain unchanged; Q8 project persistence remains a known gap.
- The capability registry is additive and is not wired into the existing engine registry/orchestrator. Preserving the existing v1 solver boundary was deliberate for this first foundation slice; the next phase should introduce a compatibility bridge that refuses dispatch unless a complete validated conversion exists.

Recommended next phase: specify and test explicit Truss/CST/Q4/Q8 universal-payload converters into existing solver models, starting with fixtures that preserve every supported load, support, material, formulation and solver parameter. Then add separate engineering-model persistence and a reviewed workspace-to-model flow. Keep classification, approval and solver selection as separate gates.

## 9. Final repository state

- Branch remains `main`; HEAD remains `b09be1a7e15f5788b3662d09e26a49478716fb50`.
- Pre-existing modified/untracked files remain as recorded at start.
- Newly created paths: `src/engineering/` (four files) and `javad/universal-input-phase-1-report.md`.
- No commit, push, merge, deployment, branch creation, or branch switch occurred.
