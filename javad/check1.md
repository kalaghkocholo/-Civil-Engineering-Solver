Implement Phase 3B: resolve the Truss converter readiness blockers.

Repository: /workspaces/-Civil-Engineering-Solver
Branch: main

Objective

Strengthen the canonical engineering model so a future 2D Truss converter can map data without assumptions or loss.

Do not implement the converter in this phase.

1. Protect repository state

Inspect branch, HEAD and complete Git status.
Preserve all existing modified and untracked files.
Do not reset, clean, stash, switch branches or overwrite existing work.
Stop if the baseline differs materially.

2. Truss member and material semantics

Add a registered, typed Truss-member semantic contract.

Require:

* Exactly two ordered endpoint references.
* Exactly one positive cross-sectional area quantity with area dimension.
* An explicit, valid material reference.
* A registered isotropic linear-elastic material with positive pressure-valued Young’s modulus.
* No missing, ambiguous or duplicated member properties.

Do not infer area or material from geometry or numeric values.

3. Coordinate units and vector resolution

Add explicit length units to coordinate frames and validate frame origins and transforms dimensionally.

Provide deterministic conversion of coordinates to SI metres.

Add global vector resolution for loads and constraints:

* Respect frame rotation and direction.
* Preserve magnitude, sign and physical dimension.
* Reject unresolved frames, invalid directions and incompatible dimensions.

Do not confuse point coordinate resolution with vector resolution.

4. Truss load semantics

Define a typed nodal-force schema.

For Truss conversion, accept only exactly representable nodal forces in global x/y components in newtons.

Reject distributed loads, moments, thermal actions and unsupported load records.

Do not silently discard additional fields or actions.

5. Truss constraint semantics

Define an explicit mapping to the existing Boolean ux/uy support representation.

* Zero prescribed displacement maps to restrained.
* Explicitly free translation maps to free.
* Nonzero prescribed displacement must block conversion.
* Unsupported DOFs, springs, MPCs and rotated constraints must block conversion.
* DOF/value key mismatches must fail validation.

Do not interpret missing or ambiguous constraint information as a fixed support.

6. Separate execution options

Keep physical engineering data separate from solver execution controls.

Define a typed AnalysisExecutionOptions contract, supplied explicitly at conversion/execution time, containing:

* Requested output quantities.
* Numerical solver choice.
* Tolerances.
* Required DOF/resource limits.
* Optional runtime and memory limits.

Validate every required field. Do not silently supply defaults.

Check the selected numerical solver against registered capability and adapter declarations.

Do not change the existing solver adapter’s experimental status.

7. Validation and tests

Add adversarial tests for:

* Missing or invalid member area.
* Missing or invalid material reference.
* Invalid length units and frame transforms.
* Local-to-global vector resolution.
* Unsupported force types and targets.
* Nonzero prescribed displacement.
* DOF/value mismatch.
* Missing execution options.
* Unsupported numerical solver selections.

The canonical model must reject invalid data before any converter can consume it.

8. Boundaries

Do not implement a Truss converter.
Do not modify solver mathematics, existing solver contracts, adapters, project formats, InputWorkspace or persistence.
Do not add CST/Q4/Q8/LCT semantics beyond changes strictly required to preserve generic architecture.
Do not register LCT as active.

9. Report

Create:
javad/phase-3b-truss-readiness-hardening-report.md

Include exact changes, data ownership, validation rules, tests, remaining blockers and final Git status.

Run focused engineering tests and TypeScript check. Report exact commands, exit codes and counts.

No commit, push, merge, deployment, branch switch, reset, clean or deletion.