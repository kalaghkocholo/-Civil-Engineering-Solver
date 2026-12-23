# Phase 2A — Universal Model to Solver Bridge Audit

Audit type: Read only; no converters implemented.
Repository: /workspaces/-Civil-Engineering-Solver
Branch / HEAD: main / b09be1a7e15f5788b3662d09e26a49478716fb50

## 1. State check and inspected sources

The Phase 1 baseline still matches: same branch and HEAD; pre-existing modified files and evidence artifacts remain, and Phase 1 src/engineering modules plus javad/universal-input-phase-1-report.md are present. javad/check1.md is an untracked instruction file. No unexpected source modification or branch/HEAD movement was found, so the audit proceeded.

Inspected files and symbols:

- src/engineering/model.ts: EngineeringModelDocument, CoordinateFrame, EngineeringPoint, EngineeringGeometry, EngineeringMaterial, EngineeringAction, EngineeringCodecRegistry.validate (1-107).
- src/engineering/capabilities.ts: EngineeringCapability, EngineeringCapabilityRegistry, built-in capability records, assessSolverCompatibility (3-82).
- src/engineering/classification.ts: EngineeringEvidenceFact, classifyEngineeringProblem, meshToCapability (3-41).
- src/domain/model.ts: Node2D, Truss Model, continuum material, CST/Q4/Q8 elements, loads and supports (8-213).
- src/fem/solver-contract.ts: SolverAnalysis, SolverModelData, SolverRequest, family payload validators, validateSolverModelEnvelope, validateSolverRequest, isSolverRequestSupported (13-73, 223-495, 565-697).
- src/fem/typescript-truss-solver-adapter.ts: Truss adapter capabilities and solve boundary (19-56 onward).
- src/fem/typescript-solver-adapter.ts: continuum capabilities and CST/Q4/Q8 branches (22-42, 68-87, 137-160, 198-210).
- src/fem/rust-q4-wasm-adapter.ts: experimental Q4 capability declaration (22-45).
- src/project.ts: project union, validators, creators and parser (1-32, 51-264, 272-347).
- src/solver.ts: legacy Truss SI convention and execution contract.

No tests or builds were run; this is static inspection.

## 2. Overall bridge finding

No safe converter exists. The universal document is not yet a lossless normalized form of the family models.

1. CoordinateFrame contains dimension, metre unit, Cartesian handedness and a global/local label, but no transform, parent frame, axis map, calibration, rotation or scale (model.ts:6-13). Point coordinates can map only when already in the same resolved global frame.
2. EngineeringGeometry contains a free kind string, ordered point IDs and frame ID, but no codec or semantic payload (model.ts:15-20). It cannot prove member endpoint roles, continuum element node ordering, or Q8 corner/midside roles.
3. EngineeringMaterial and EngineeringAction carry codec IDs and JSON-shaped values but no physical dimensions or unit declaration (model.ts:22-35).
4. The document stores common points/geometries/materials/loads/constraints and also a capability extension (model.ts:37-50). The capability guards expect a second legacy-shaped copy of nodes/materials/elements or members/loads/supports (capabilities.ts:32-43). There is no consistency rule or source-of-truth. Both representations can disagree while passing separate shallow checks.
5. Capability guards check basic arrays, material scalar ranges and node tuple length, but not all references, load/support semantics or uniqueness/order (capabilities.ts:30-53). This cannot admit a solver request safely.
6. EngineeringCodecRegistry checks generic references and codec presence but does not check geometry-kind semantics, units, frame transforms, typed load/support targets, analysis parameters, or consistency with the family payload (model.ts:70-105).

## 3. Truss mapping matrix

| Universal field | Existing solver field and mapping | Exactness / missing data |
|---|---|---|
| Points | Node2D id/x/y (domain/model.ts:8-12,34-39) | Exact only for finite 2D global metre coordinates. IDs may map directly if stable and globally unique. No local-frame transform exists. |
| Geometry | TrussMember2D id/a/b/E/A (domain/model.ts:14-20) | Requires exactly two ordered endpoints and a mapping from geometry ID to member ID. Current generic geometry has no two-point invariant. Endpoint order must be preserved. |
| Materials | E and A are embedded per member; no shared material ref exists (domain/model.ts:14-20). | E can map from an explicitly validated axial modulus in Pa. Area A in m² is missing from shared material core and must be carried by a typed member/section codec. Differing member areas must be preserved. |
| Loads | Nodal fx/fy in N (domain/model.ts:22-26). | Only node-targeted forces with resolved global components map exactly. Distributed member, moment, thermal or non-nodal loads are unsupported and must block. |
| Constraints | Boolean ux/uy restraints (domain/model.ts:28-32). | Only fixed zero or free translations. Numeric prescribed displacement, rotated support, spring, MPC or non-node constraints cannot map. |
| Analysis and numerical settings | Linear static Truss; SolverRequest carries tolerances, quantities, resource limits and preferences (solver-contract.ts:13-14,54-73). | Converter must receive these explicitly. Dense adapter has a 300 DOF ceiling and is marked experimental (typescript-truss-solver-adapter.ts:1-3,19-32). |
| Units / validation | SI: coordinates m, E Pa, A m², loads N (domain/model.ts:1-5; solver-contract.ts:32-36). Validator checks IDs, refs, E/A positive, nonzero length, boolean supports and finite nodal forces (solver-contract.ts:223-272). | Reject unknown units/frames, unsupported action kinds and conflicts between shared and extension copies. Always run final solver validation. |

## 4. CST mapping matrix

| Universal field | Existing solver field and mapping | Exactness / missing data |
|---|---|---|
| Points | Node2D id/x/y (domain/model.ts:8-12,94-104) | Same global 2D metre-frame requirement. |
| Geometry | CSTElement2D id, ordered 3-node tuple, material ID (domain/model.ts:62-67). | Must preserve tuple order; no sorting. Requires existing node and material refs. Generic geometry does not define material assignment or prove 3-node semantics. |
| Materials | E Pa, dimensionless nu, thickness m (domain/model.ts:54-60). | Exact only for isotropic linear elasticity. Other laws or missing values block. Formulation belongs to analysis. |
| Loads | Nodal fx/fy N; edge traction tx/ty Pa on edge 0..2 in connectivity order; body force bx/by N/m3 (domain/model.ts:22-26,69-85,94-104). | Kind, target, direction, frame, units and edge order must all be explicit. A generic target ID is insufficient. |
| Constraints | Per-node prescribed ux/uy in metres or null/free (domain/model.ts:87-92). | Boolean Truss restraint is not equivalent to continuum supports. Rotation and arbitrary MPC are unsupported. |
| Analysis / solver | Plane stress or plane strain; TypeScript adapter supports dense direct and sparse PCG for CST, rejects sparse direct (solver-contract.ts:15; typescript-solver-adapter.ts:68-80). | Preserve formulation and request tolerances/resources/preferences explicitly. CST has no element-formulation field. |
| Validation | Project validator checks three distinct nodes, material and refs, nonzero area, loads/supports and optional actions (project.ts:95-186); solver contract has family checks. | Add schema/unit/action semantics and equality of duplicated fields; final solver validator remains mandatory. |

Unsupported CST actions include edge pressure and any action not represented by nodal force, constant global edge traction or constant element body-force density.

## 5. Q4 mapping matrix

| Universal field | Existing solver field and mapping | Exactness / missing data |
|---|---|---|
| Points | Node2D id/x/y (domain/model.ts:8-12,142-150). | Finite 2D global metres required. |
| Geometry | Q4Element2D id, four ordered nodes, material ref (domain/model.ts:119-124). | Preserve CCW order because edge indices depend on it. Validate distinct nodes, material refs, non-degenerate geometry and solver Jacobian. Generic points list alone cannot establish these. |
| Materials | E Pa, nu dimensionless, thickness m (domain/model.ts:54-60). | Same constitutive limitations as CST. |
| Loads | Nodal force N; edge traction tx/ty Pa on edge 0..3; body force bx/by N/m3 (domain/model.ts:126-150). | Preserve element target and exact edge numbering; prove loaded edges are exterior. |
| Constraints | Numeric ux/uy in metres or null/free (domain/model.ts:87-92,142-150). | Reject unsupported DOF and constraint semantics. |
| Analysis | Plane stress/strain and Q4 element formulation standard/Pian-Sumihara/EAS5/B-bar/auto at contract level (solver-contract.ts:16,573-588). TypeScript adapter rejects B-bar (typescript-solver-adapter.ts:137-156). | Do not conflate element formulation with numerical solver selection. Rust Q4 remains experimental, plane-stress standard only. |
| Numerical settings | Dense direct, PCG or sparse direct, tolerance/resource limits/order preferences (solver-contract.ts:54-73; adapter:141-160). | Must be supplied or sourced from explicit versioned policy, never silently inferred. |
| Validation | Q4 project and solver validators enforce four-node geometry, CCW and action references (project.ts:189-264; solver-contract.ts:274-397). | Phase 1 guard checks only basic tuple length and arrays; insufficient alone. |

## 6. Q8 mapping matrix

| Universal field | Existing solver field and mapping | Exactness / missing data |
|---|---|---|
| Points | Node2D id/x/y (domain/model.ts:8-12,198-207). | Finite 2D global metres required. |
| Geometry | Q8Element2D ordered tuple: four CCW corners, then midsides 12/23/34/41 (domain/model.ts:159-165). | Generic ordered pointIds cannot prove corner/midside roles. Shared adjacent edges must share the same midside ID. Contract checks topology/manifold conditions (solver-contract.ts:398-495). |
| Materials | E Pa, nu dimensionless, thickness m (domain/model.ts:54-60,198-207). | Same isotropic linear elasticity restrictions. |
| Loads | Nodal force N; edge traction Pa; inward-positive edge pressure Pa; body force N/m3 (domain/model.ts:167-189,198-207). | Preserve Q8 edge order, element location, direction, sign and unit. Pressure convention is not represented by universal core. |
| Constraints | Per-node ux/uy metres or null/free (domain/model.ts:191-207). | Only in-plane translations; no general MPC/rotation. |
| Analysis | Plane stress/strain, integration order 3/5, boundary integration order 3/5 and uncertain-Jacobian flag (solver-contract.ts:18-24,589-594). | All must be explicit or from recorded, versioned capability policy. Adapter currently defaults orders to 3, ordering to RCM and uncertain Jacobian false (typescript-solver-adapter.ts:198-209); bridge must not silently adopt defaults. |
| Numerical settings | Sparse-direct Cholesky only; max DOF and ordering passed separately (typescript-solver-adapter.ts:198-209; solver-contract.ts:63-72). | Do not inherit Q4 algorithm options. Q8 remains experimental. |
| Persistence | No Q8 project variant/parser path; ProjectDocument is versions 1–4 for Truss/CST/Q4 (project.ts:10-32,314-348). | In-memory conversion would not imply project round-trip. |

## 7. Unit, frame and data-loss risks

Solver domain fields are bare SI numbers; solver envelope says only units SI. Engineering frame supports metres but has no transform or calibration. Safe mapping is limited to an explicit resolved global frame. Reject local/source-derived frames until transforms are specified.

Required dimensional distinctions: coordinates m; E Pa; truss A m2; nodal load N; edge traction/pressure Pa; body force N/m3; continuum thickness m; nu dimensionless. Current universal codec values do not express these dimensions. A bridge must not infer them from numeric values or a generic SI envelope.

The extension duplicates common core entities. Before any converter, define a single source of truth or strict equality checks across all duplicated fields. Unknown codec/version, unrecognized material law, unsupported loads/constraints, missing connectivity roles, unresolvable frame, or any unmapped field must return a blocking issue. No partial solver request should escape a failed conversion.

The project formats remain unchanged: v1 Truss, v2/v3 CST, v4 Q4. Q8 persistence remains a known gap.

## 8. Classifier extensibility

The classifier uses registry.list() for capabilities with one of two closed idealization values, so a future registered capability reusing the continuum idealization may appear among generic continuum candidates. This is only partial discovery.

It hard-codes mesh detail values and their mapping to cst-2d/q4-2d/q8-2d in classification.ts:4-7,24-28. A new LCT idealization or mesh evidence signature requires editing the classifier. An LCT reusing continuum may appear ambiguously without mesh detail, but the current capability contract has no evidence predicates to distinguish it. The classifier also does not check adapter registration before returning a physical candidate. Report physical interpretation separately from solver availability; add versioned evidence requirements/predicates for truly plug-in-discovered classification.

## 9. Required pre-dispatch validation and converter contract

Before dispatch, require:

1. Known model, capability and codec versions; valid IDs and references.
2. Explicit resolved global 2D frame and finite metre coordinates.
3. Every material, load, constraint, geometry and analysis payload accepted by its registered codec.
4. A single authority for duplicated common/family fields, or canonical equality checks; reject mismatch.
5. Family-specific connectivity order, material law, load location/direction/sign/unit and support DOFs.
6. Explicit analysis/formulation and caller-provided quantities, tolerances, resource limits and solver preferences. Any defaults must come from versioned policy and be recorded; otherwise reject.
7. Adapter capability compatibility, experimental opt-in, numerical algorithm and resource checks.
8. Construction of a legacy solver request followed by existing validateSolverRequest. No request on any blocking issue.

Suggested design:

    type ConversionIssue = {
      code: string;
      severity: "error" | "warning";
      sourcePath: string;
      targetPath?: string;
      message: string;
      dataLoss: boolean;
    };
    type ConversionResult =
      | { ok: true; request: SolverRequest; sourceRevisionId: string;
          mappingVersion: string; fieldMap: Array<{sourcePath: string; targetPath: string}>;
          appliedPolicies: string[]; issues: [] }
      | { ok: false; sourceRevisionId: string; issues: ConversionIssue[] };

    convertEngineeringModelToSolverRequest(model, {
      codecs, capabilities, solverRegistry,
      request: { quantities, tolerances, resourceLimits, solverPreferences }
    }): ConversionResult

Keep it pure; validate and map without side effects. Only success returns a dispatchable SolverRequest. Use the existing SolverEngineRegistry to select a solver; do not duplicate selection policy in the converter.

## 10. Safe implementation order

1. Resolve authority/duplication and add cross-field consistency tests. Add geometry and analysis codec semantics if necessary.
2. Truss first: ordered endpoints, explicit E/A, exact nodal forces and Boolean supports; require resolved global frame and explicit request controls. Keep adapter 300 DOF cap and experimental status.
3. CST: three-node order; material E/nu/thickness; plane formulation; nodal/edge traction/body force; prescribed displacement semantics.
4. Q4: preserve CCW four-node order and edge numbering; map supported loads, formulation and separately selected numerical algorithm.
5. Q8 last: corner/midside roles, shared midside topology, pressure sign, integration orders, Jacobian policy and sparse-direct-only solver constraints.
6. Each family gets positive round-trip and adversarial loss tests, followed by existing solver request validation and adapter selection tests. Then consider workspace integration.

## 11. Limitations and conclusion

No converter was run because none exists; no tests/builds were run. Current family extension guards are too shallow to permit safe dispatch by themselves.

No family can currently be converted from the universal model without assumptions or possible loss. Truss is the simplest first target, but only after area, endpoint order, frame, load/support semantics and duplicated source-of-truth are resolved. CST/Q4/Q8 each add distinct load, formulation and connectivity constraints. The classifier is only partly dynamic and cannot discover arbitrary future LCT evidence signatures by registration alone.

## 12. Final Git status

Initial status:

    ## main...origin/main
     M javad/check.md
     M package-lock.json
     M scripts/e2e/input-workspace.mjs
     M src/input/InputWorkspace.tsx
    ?? input-workspace-e2e-webkit.json
    ?? input-workspace-e2e-webkit.png
    ?? input-workspace-e2e.json
    ?? input-workspace-e2e.png
    ?? javad/check1.md
    ?? javad/input-architecture-compatibility-audit-2026-12-22.md
    ?? javad/input-e2e-repair-report.md
    ?? javad/input-system-audit.md
    ?? javad/universal-input-phase-1-report.md
    ?? product-browser-e2e.json
    ?? product-browser-e2e.png
    ?? src/engineering/
    ?? tsconfig.app.tsbuildinfo

Final status is the same plus the newly created javad/phase-2a-solver-bridge-audit.md. No existing file was modified. No commit, push, merge, deployment, branch switch or deletion occurred.
