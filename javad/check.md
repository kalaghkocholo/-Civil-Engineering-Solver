Civil — Phase 1: Universal Engineering Input Architecture

You are authorized to implement Phase 1 of the new Civil input architecture.

Main objective

Build the foundation for ONE universal, solver-independent engineering input system.

The user must describe or draw an engineering problem without knowing FEM terminology, element types, analysis names, or solver names.

Civil must progressively understand the problem, construct an engineering model, identify the appropriate analysis, validate it, and select a compatible registered solver.

Never create separate user-facing input systems for Truss, CST, Q4, Q8, LCT, or future capabilities.

Mandatory architecture

Implement these architectural layers:

1. Universal input layer
    * Independent of solver families.
    * Must support future text, sketch, table, image, and file input.
    * Do not redesign the existing UI in this phase.
2. Versioned engineering model
    * A shared, extensible engineering data envelope.
    * Explicit geometry, topology, materials, loads, constraints, units, coordinate systems, and analysis-relevant information.
    * Stable IDs and schema versioning.
    * Support validated, typed, capability-specific extensions through registered schemas/codecs.
    * Do NOT create another closed union that requires editing the central model whenever a new analysis family is added.
    * Do NOT use unrestricted, unvalidated JSON or unknown as a substitute for a proper extensibility contract.
3. Capability registry
    * Each analysis capability declares its requirements, supported formulations, input requirements, limitations, and compatible solver adapters.
    * Existing Truss, CST, Q4, and Q8 capabilities must be represented accurately according to actual implementation.
    * LCT must be representable as a future capability without pretending its solver is implemented.
4. Problem understanding and classification
    * Implement a deterministic, testable classification foundation.
    * Classification must use engineering evidence, not merely drawing appearance or user-selected solver names.
    * Return candidate interpretations, supporting evidence, missing information, confidence/ambiguity status, and reasons.
    * Do not force users to know or select terms such as CST, Q4, Q8, LCT, plane stress, or plane strain.
    * When essential information is missing, produce a plain-language clarification requirement.
    * Do not silently convert uncertain assumptions into engineering facts.
    * AI-based interpretation may be added later; do not make an external AI service a dependency.
5. Solver selection
    * Select only a registered solver whose declared capabilities satisfy the validated model requirements.
    * Separate physical analysis selection, element/formulation selection, and numerical linear-solver selection.
    * Never route unsupported models to an incompatible solver.
    * Preserve the existing solver registry and adapters. Add compatibility layers where needed; do not replace working solver implementations.

First implementation scope

Implement the smallest production-quality foundation that establishes:

* Versioned shared engineering model contract.
* Extensible typed capability/codec registration.
* Capability registry and accurate declarations for existing implemented capabilities.
* Deterministic problem-classification result contract and initial rules.
* Solver compatibility assessment that explains accepted and rejected candidates.
* Unit tests for registration, schema compatibility, classification ambiguity, missing information, and solver selection.

Do not attempt to implement a complete natural-language parser, OCR, image recognition, CAD importer, LCT solver, or a new FEM engine in this phase.

Critical existing-project protections

Before editing:

* Inspect the actual current branch, HEAD, git status, and existing uncommitted changes.
* Read the current domain model, project schema/parser, input schemas, solver contract, solver registry, orchestrator, and relevant tests.
* Reconcile the current working tree with existing reports.
* Do not assume GitHub main and the Codespaces working tree are identical.
* Preserve all existing user changes and untracked evidence files.
* Do not overwrite or delete existing reports or project files.
* Do not create a new branch or switch branches.

The current implementation has separate solver-specific model contracts and a canvas-based InputWorkspace whose symbols are annotations, not solver semantics. Preserve these distinctions. Do not treat canvas annotations as approved engineering constraints or loads.

The existing project persistence supports several versions, while Q8 persistence has a known gap. Do not silently change or invalidate existing project formats in this phase.

The Rust/WASM Q4 engine is not yet qualified for general production use. Do not register it as a general production solver or change its activation status.

Implementation rules

* Work on the current main branch only.
* Prefer new, focused modules over enlarging already large files.
* Do not perform a broad rewrite or unrelated refactoring.
* Maintain backward compatibility with existing projects and solver requests.
* Keep existing solver-specific execution models at the execution boundary.
* Add explicit converters only when their semantics are safe and testable.
* Keep classification separate from engineering approval.
* Never claim that a capability is implemented merely because it can be registered.
* Record status accurately: planned, implemented, tested, or validated.
* Do not modify dependencies or package-lock unless strictly necessary and explicitly justified.

Verification

Run the smallest relevant targeted tests first, then the appropriate project checks if feasible.

Report exact commands, exit codes, test counts, failures, and limitations.

Do not describe passing software tests as scientific validation.

Deliverables

Create a concise implementation report:

javad/universal-input-phase-1-report.md

Include:

1. Initial branch, HEAD, and Git status.
2. Architecture implemented.
3. Exact files created and modified.
4. Compatibility with existing Truss/CST/Q4/Q8 paths.
5. How a future LCT capability can be registered without redesigning the universal input core.
6. Classification and solver-selection behavior.
7. Tests and exact results.
8. Remaining limitations and next recommended phase.
9. Final Git status, including all pre-existing and newly created changes.

Strict restrictions

* No commit.
* No push.
* No merge.
* No deployment.
* No branch creation or switching.
* No deletion of existing files.
* No broad UI redesign.
* No changes to unrelated solver mathematics.
* No claiming LCT or other unimplemented analyses are operational.

Begin implementation now, within this scope. If an existing architectural limitation makes a safe implementation impossible, stop at that boundary, explain the exact blocker, and do not work around it by weakening validation or breaking compatibility.