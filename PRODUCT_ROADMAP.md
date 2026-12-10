# Civil — Product Vision and Development Roadmap

> Status: APPROVED PRODUCT DIRECTION — implementation proceeds one phase at a time.
> Canonical repository: `kalaghkocholo/-Civil-Engineering-Solver`.
> Work only on `main`; no unnecessary branches. This document records the user's product direction and is subordinate to verified numerical qualification and safety gates in `PROJECT_STATE.md`.

## Product definition

Civil is intended to become an accessible, intelligent Civil Engineering problem-solving and analysis system. A user should be able to submit a problem through text, photographs, diagrams, tables, graphs, or a touch/stylus drawing workspace. Civil interprets the input, extracts the engineering information, constructs an editable engineering model, presents that model for user confirmation, chooses a suitable solver engine and numerical method automatically, solves and checks the problem, and produces understandable results and professional reports.

The user must not need to know solver names, FEM element names, or specialist software terminology to begin. Advanced controls remain available progressively for expert users.

## Product-wide principles

1. **Universal input:** accept text, images/photos, diagrams, graphs, tables and structured data; support touch/stylus drawing.
2. **Accessible interaction:** plain language, recognizable icons, large touch targets, guided steps, undo/redo, and optional voice interaction/read-out where practical. Do not assume engineering or software literacy.
3. **Interpret, do not guess:** extract dimensions, units, materials, loads, supports, axes, scales and other critical data. When confidence is insufficient or information is missing, ask a clear, simple question. Never silently invent critical engineering inputs.
4. **Traceability:** retain the original input/sketch and show how it was interpreted. Extracted entities and values must be editable.
5. **Confirm before solve:** display the generated engineering model and important assumptions for review before starting a consequential analysis.
6. **Automatic routing:** users describe or draw the problem; Civil determines the problem domain, model family, compatible engine and numerical method. Engine choice is not a required user task. Expert override may exist as an advanced option, not as the default flow.
7. **Evidence-based solver use:** select only engines/formulations compatible with the problem and their verified qualification scope. Distinguish implemented, tested, verified, validated and production-qualified capabilities. A failed solve must not trigger an unsafe or silent engine switch.
8. **Broad scope, modular delivery:** the long-term product may cover structural, geotechnical, hydraulic, transportation, materials, dynamics and other Civil Engineering domains, but each domain is introduced only when its model and solver capability are implemented and qualified. Do not imply unsupported domains are already solved.
9. **Understandable results:** provide a simple guided explanation for beginners and detailed technical fields/plots for expert users.
10. **Local-first direction:** preserve the established Civil goal of PWA/offline use and local project storage where technically appropriate, without compromising numerical reliability or device performance.

## Ordered development phases

### Phase 1 — Product definition and requirements
- Freeze target users, supported input types, initial engineering domains, simple/guided/expert interaction levels and accessibility requirements.
- Define what the system must do automatically and what requires user confirmation.
- Define the first release boundary separately from the long-term vision.
- Deliverable: approved product requirements and acceptance criteria.

### Phase 2 — Universal input workspace
- Create one clear entry point for text, photo/image, diagram, graph, table and file input.
- Support importing and preserving source material.
- Deliverable: input workspace and normalized source-document representation.

### Phase 3 — Smart drawing studio
- Build a touch/stylus-friendly, Paint-like workspace with freehand drawing and selectable engineering tools.
- Candidate tools: select/move, erase, undo/redo, nodes/joints, members and structural shapes, supports, point/distributed/moment loads, dimensions and units, graph axes/curves/data points, tables, grid and snapping.
- Preserve the original strokes while allowing conversion to structured objects.
- Deliverable: editable drawing document and structured drawing entities.

### Phase 4 — Multimodal understanding
- Interpret text, images, symbols, engineering sketches, graph axes/curves, tables and units.
- Attach confidence and provenance to extracted values and entities.
- Ask simple clarification questions for ambiguous or missing critical information.
- Deliverable: structured interpretation with uncertainty and source traceability.

### Phase 5 — Engineering model builder and review
- Convert the interpretation into a domain-specific, editable engineering model.
- Check completeness, units, geometry, constraints, loads and consistency.
- Show a comprehensible preview and assumptions; require user confirmation before solving.
- Deliverable: versioned, validated model input contract plus review interface.

### Phase 6 — Intelligent solver orchestration
- Classify the problem and choose a compatible solver engine and numerical method automatically.
- Consider physics/domain, model and element family, formulation, DOFs, matrix structure, resource limits, device capabilities and qualification status.
- Keep engine selection distinct from numerical-method selection.
- Provide transparent reasons for the chosen route and safe, explicit handling of unsupported cases or numerical failure.
- Deliverable: tested automatic routing policy with auditable decisions.

### Phase 7 — Solve, verify and analyze
- Execute the selected solver and perform applicable numerical checks: residuals, equilibrium, reactions, energy, mesh/model quality and other domain-specific checks.
- Present results in beginner-friendly and expert modes, with plots and field visualizations where relevant.
- Never label a result as validated or production-qualified beyond its evidence.
- Deliverable: result package with checks, limitations and provenance.

### Phase 8 — Reporting, projects and offline workflow
- Generate professional, reproducible reports (including PDF where appropriate).
- Save and reopen projects; support export/import and robust local storage.
- Develop PWA/offline operation progressively, with explicit resource and device constraints.
- Deliverable: portable project package and professional report workflow.

## Step-by-step execution rule

- Work on one phase at a time.
- For each phase: agree on requirements → inspect current implementation → identify gaps → propose a narrow plan → implement only after approval where code changes are involved → test → record evidence and update project documentation.
- Do not skip ahead or silently expand scope.
- Do not rewrite existing solver architecture merely to fit the roadmap; first audit what already exists and reuse sound components.
- Keep the roadmap as the product target, but do not claim a phase is implemented until repository evidence supports it.

## Immediate next step

Start with **Phase 1 — Product definition and requirements**. Define and approve the initial release boundary, target user journeys, first supported problem domains, and acceptance criteria before changing application code.
