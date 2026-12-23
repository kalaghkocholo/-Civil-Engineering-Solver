# Phase 2B — Canonical Engineering Model Report

## Repository state

- Initial branch: `main`
- Initial HEAD: `b09be1a7e15f5788b3662d09e26a49478716fb50`
- Initial status was consistent with the Phase 1 and Phase 2A reports. Existing modifications: `javad/check.md`, `package-lock.json`, `scripts/e2e/input-workspace.mjs`, and `src/input/InputWorkspace.tsx`.
- Existing untracked work included the E2E JSON/PNG artifacts, `javad/check1.md`, `javad/check2.md`, the Phase 1/2A and input audit reports, `src/engineering/` and `tsconfig.app.tsbuildinfo`.
- No reset, clean, stash, branch switch, or commit was used. Existing solver, project and workspace paths were not edited.

## Canonical ownership rules

Schema version 2 stores points, geometries, materials, loads, constraints, coordinate frames, analysis identity and analysis parameters in the document's shared collections. Each has a stable ID; geometry references point and material IDs, and actions reference one target ID. Duplicate IDs, missing references, repeated connectivity IDs and incompatible capability geometry kinds block validation.

Capability extensions remain registered, versioned typed payloads for family-specific parameters. The model rejects unknown codecs, unsupported versions, invalid payloads and common shared-data keys embedded in extensions. It does not reconcile duplicate data by precedence. This reserved-key check is intentionally conservative; future family payloads should use their own namespaced fields.

## Units and coordinates

`Quantity` carries a numeric value, physical dimension and unit. Supported dimensions include length, area, force, pressure/stress/modulus, volume force density and dimensionless values. Known units convert explicitly to SI using `quantityToSI`; dimension mismatch, non-finite values and unsupported units fail validation. Canvas-source points require an explicitly calibrated frame.

Frames have stable IDs, global/local roles, dimensions, right-handed Cartesian axes, origins, orientation matrices, optional parent references and calibration state. `resolvePointGlobal` follows parent transforms deterministically and rejects unresolved ancestry or cycles. The validation path checks frame references, dimensions, finite transforms and proper 2D rotations. 3D orthonormality and transform consistency checks remain limited (see limitations).

## Geometry and topology

`GeometrySemanticRegistry` is open for registered codecs with explicit kind, version, ordered node count and positional roles. Built-ins define ordered two-endpoint Truss members, three-corner CST triangles, four-corner Q4 quads, and Q8's four corners followed by midsides 12/23/34/41. Registration validates node-role count, geometry validation checks unique references and exact cardinality, and input connectivity is never sorted or rewritten. Capability validation uses the corresponding family semantic codec. No meshing or solver converter was added.

## Materials, loads and constraints

Material records state a constitutive model and typed parameter quantities. Loads state kind, one canonical target, frame, direction, sign convention and typed values. Constraints state kind, one target, frame, direction, sign convention, typed prescribed values and explicit DOFs. The validator checks references, frame existence, direction/sign presence, quantity dimensions and unique non-empty constraint DOFs. It blocks missing or ambiguous shared declarations; it does not assert solver-level support for every declared physical law.

## Codecs, capabilities and separation of operations

Codec IDs and positive versions are mandatory; payloads must pass the matching registered runtime validator. Unknown versions and rejected payloads produce path-specific blocking issues. Capability validation checks its analysis identity at compatibility assessment and reads canonical geometry/material/load/constraint collections, including family topology validation. Classification remains a separate evidence-based operation; engineering validation and solver compatibility are separate functions. No dispatch path or LCT capability was introduced.

## Files created and modified

Modified the new Phase 1 engineering foundation:

- `src/engineering/model.ts`
- `src/engineering/capabilities.ts`
- `src/engineering/engineering.test.ts`

Created:

- `javad/phase-2b-canonical-model-report.md`

`src/engineering/classification.ts` was left unchanged. No solver models/contracts/adapters, `src/project.ts`, InputWorkspace, persistence, or project formats were modified.

## Verification

- `npx vitest run src/engineering/engineering.test.ts` — exit code **0**; 1 test file passed, **6 tests passed**.
- `npx tsc --noEmit -p tsconfig.app.json` — exit code **0**.
- No broader test suite or scientific validation was run.

The focused cases cover duplicate IDs and extension duplication, dangling geometry references, valid and invalid dimensions, unit conversion, local frame resolution, missing/cyclic/invalid transforms, Truss/CST/Q4/Q8 connectivity and Q8 corner/midside role order, codec version and payload rejection, canonical capability checks, and independent classification.

## Compatibility and limitations

This is a breaking change to the previously unpersisted Phase 1 engineering API: schema version is now 2, data shapes are typed, and internal tests were updated. Existing solver and project APIs remain unchanged. No persistence or migration exists, so no stored v1 engineering document migration is provided.

Further hardening should validate 3D rotation orthonormality and transform consistency, enforce action-kind-specific allowed target types and DOFs, and fully validate constitutive parameter sets and supported load semantics through registered typed codecs. Current load/constraint records provide explicit basic semantics but cannot establish scientific adequacy. Capability compatibility describes declared software paths and is not scientific approval or validation.

Recommended next phase: add adversarial unit/frame/action semantic coverage and define typed, family-specific parameter codecs against the shared canonical entities before considering any solver converter.

## Final repository state

Branch and HEAD remain `main` / `b09be1a7e15f5788b3662d09e26a49478716fb50`. Existing user changes and untracked files were preserved. The three engineering files listed as modified above remain untracked from Phase 1; this task added no other source paths. This report is newly untracked. No commit, push, merge, deployment, branch creation or branch switch occurred.
