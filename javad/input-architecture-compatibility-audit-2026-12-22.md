# Civil Input Architecture Compatibility Audit — 2026-12-22

## 1. Executive summary

The repository has useful, working solver-specific engineering models and a distinct freeform input workspace, but the proposed `EvidenceDocument` / `EngineeringModelDocument` architecture in `docs/INPUT_EVIDENCE_AND_ENGINEERING_GRAPH_SCHEMA_PROPOSAL_2026-12-18.md` is a proposal only. No canonical graph type, graph validator, approval gate, graph-to-solver converter, or workspace-to-engineering converter is implemented. Consequently, the proposal cannot currently represent and execute any of Truss, CST, Q4, or Q8 end-to-end. The existing solver contracts can execute the four model families through family-specific unions, though project persistence omits Q8.

The proposed generic property bag and generic point/polyline/polygon geometry are not sufficient alone as solver-ready canonical data: they do not enforce element connectivity arity/order, material constitutive semantics, load integration domains, DOF constraints, analysis formulation, or solver-control parameters. These must be explicit typed engineering concepts or lossless typed extension payloads, with adapters to existing model types. Keep the present solver types as a proven execution boundary while introducing a versioned intermediate model and explicit converters.

No source changes, tests, builds, or fixes were made. The only intended new file is this report. Pre-existing working tree changes were present and preserved.

## 2. Scope and inspected files

Inspected the proposal and its cited input/evidence contracts, core model and project parsing/persistence, solver contracts/registry/orchestration, UI workspaces and adapters. Principal evidence: `docs/INPUT_EVIDENCE_AND_ENGINEERING_GRAPH_SCHEMA_PROPOSAL_2026-12-18.md`; `src/domain/model.ts`; `src/project.ts`; `src/project-storage.ts`; `src/input/schema.ts`; `src/input/schema-v2.ts`; `src/input/recognition-schema.ts`; `src/input/storage.ts`; `src/input/InputWorkspace.tsx`; `src/fem/solver-contract.ts`; `src/fem/solver-registry.ts`; `src/fem/solver-orchestrator.ts`; `src/fem/typescript-solver-adapter.ts`; `src/fem/typescript-truss-solver-adapter.ts`; `src/PlaneStressWorkspace.tsx`; `src/PlaneStressQ4Workspace.tsx`; `src/PlaneStressQ8Workspace.tsx`.

Line references below were checked against this working tree using numbered source output. The working tree has user changes, including `src/input/InputWorkspace.tsx` and solver-adjacent scripts/config artifacts; therefore this describes the checked-out files at audit time, not an assumed clean `main` snapshot.

## 3. Current architecture map

1. **Freeform source**: `src/input/schema.ts:1-7,48-95,121-141` models logical-canvas strokes, typed text, assets and symbols. Coordinates are logical units, and the symbol comment explicitly says symbols do not have solver semantics by themselves.
2. **Workspace V2**: `src/input/schema-v2.ts:74-84` adds z-order, groups, source regions, spatial relationships and provenance. `:391-446` dispatches V1/V2 parsing and performs an explicit V1→V2 migration. These are document/editing semantics, not an engineering model.
3. **Recognition**: `src/input/recognition-schema.ts:1-6,13-75,84-94` stores hypotheses, alternatives, review state and source revision binding. `:192-209` validates those references. The module explicitly says it does not create solver-ready data.
4. **Engineering domain**: `src/domain/model.ts:8-42` has Truss types; `:54-116` has CST continuum, loads, supports and plane stress/strain; `:119-156` Q4; `:159-213` Q8, including Q8 pressure and integration-related distinctions in its solver contract. Models are family-specific and SI-oriented.
5. **Project persistence**: `src/project.ts:5-32` has CESPROJ versions 1–4 for Truss, CST stress, CST strain and Q4. `:266-312` creates those forms; `:314-348` parses/validates them. Q8 is absent. `src/project-storage.ts:38-80` validates on IndexedDB save/load.
6. **Solver boundary**: `src/fem/solver-contract.ts:11-36` carries a discriminated family/model union; `:54-73` request controls; `:88-109` capability declarations; `:132-205` results. `:511-563` scope assessment and `:565-598` family-specific payload validation are hard-coded. Registry selection is capability-based (`src/fem/solver-registry.ts:129-208`), while the orchestrator still includes Q4-only policy (`src/fem/solver-orchestrator.ts:97-160`).
7. **Forms and execution**: dedicated React workspaces own editable family-specific state and call solver APIs/adapters. For example Q4 material, traction, body force and supports are presented in `src/PlaneStressQ4Workspace.tsx` (the UI uses SI internally and converts display values); Q8 has its own focused input form in `src/PlaneStressQ8Workspace.tsx`. No generic engineering-model editor or conversion from `InputWorkspace` is present in inspected paths.

## 4. Capability compatibility matrix

Status is for the *proposed common architecture as implemented today*; “Partially compatible” means existing separate implementation covers the concern but the proposed common-model bridge is missing or incomplete.

| Capability | Common data model compatibility | Input form compatibility | Units | Validation | Solver contract | Storage | Results | Extension readiness |
|---|---|---|---|---|---|---|---|---|
| Truss | Incompatible (F1) | Partially compatible (F2) | Partially compatible (F1) | Partially compatible (F1) | Partially compatible (F3) | Partially compatible (F4) | Partially compatible (F8) | Incompatible (F3,F5) |
| CST | Incompatible (F1) | Partially compatible (F2) | Partially compatible (F1) | Partially compatible (F1) | Partially compatible (F3) | Partially compatible (F4) | Partially compatible (F8) | Incompatible (F3,F5) |
| Q4 | Incompatible (F1) | Partially compatible (F2) | Partially compatible (F1) | Partially compatible (F1) | Partially compatible (F3,F5) | Partially compatible (F4) | Partially compatible (F8) | Incompatible (F3,F5) |
| Q8 | Incompatible (F1) | Partially compatible (F2) | Partially compatible (F1) | Partially compatible (F1) | Partially compatible (F3) | Incompatible (F4) | Partially compatible (F8) | Incompatible (F3,F5) |

All four are supported by current solver-specific UI/model/contract paths to varying scope, so “Partially compatible” above does not claim they cannot run. It says the proposed common architecture has not been integrated into those paths. No broad end-to-end verification was run (prohibited by task); see limitations.

## 5. Detailed findings and exact corrections

### F1 — Generic EngineeringModel proposal cannot preserve solver semantics as specified

- **Severity:** High
- **Capability affected:** All
- **Exact file:** `docs/INPUT_EVIDENCE_AND_ENGINEERING_GRAPH_SCHEMA_PROPOSAL_2026-12-18.md`
- **Exact line range:** 170-239 (EngineeringEntity, EngineeringProperty, EngineeringGeometry); 241-262 (relations); 281-300 (engineering coordinate frame)
- **Function / component / type:** Proposed `EngineeringEntity`, `EngineeringProperty`, `EngineeringGeometry`, `EngineeringRelation`
- **Current implementation:** Proposal uses `kind` plus arbitrary `properties`, generic geometry and general relations. Current execution models in `src/domain/model.ts:14-39,54-104,119-156,159-207` express distinct member, element, material, load, and support types.
- **Exact problem:** Proposal does not define typed element-family connectivity and ordering, formulation/material association, distinct load domains (nodal force, edge traction/pressure, volume force), constraint prescribed values, or analysis/solver parameters in a contract that converters can validate. A generic relation/property bag can store such values informally, but cannot guarantee they survive parsing, validation, conversion and round trip. Conflating evidence geometry with solver geometry also risks treating logical-canvas coordinates as physical coordinates.
- **Technical consequence:** Data may be silently dropped or ambiguously mapped at graph→solver conversion; conversely, a supposedly “canonical” graph may duplicate solver-model values with no authority rule.
- **Recommended correction:** Retain the proposal’s provenance/review state, but add a discriminated typed `EngineeringModel` payload for solver-relevant concepts, explicit coordinate-frame/unit declarations, typed element connectivity, typed material law, typed load/constraint domains, and analysis settings. Make conversion return `{model, diagnostics, sourceRevision, mappingVersion}` and reject unsupported/unresolved properties. Keep arbitrary extension data namespaced and non-authoritative unless a capability adapter declares its semantics.
- **Suggested code-level design:** `type EngineeringPayload = { family:"truss-2d"; nodes:...; members:...; loads:...; supports:... } | { family:"cst-2d"; ... } | ...; type EngineeringAnalysis = ...; type EngineeringModelDocument = { schemaVersion:1; coordinates:EngineeringFrame; payload:EngineeringPayload; provenance:... }`. Prefer reusing/deriving current domain family shapes rather than copying them into untyped bags.
- **Affected dependent files:** Future `src/engineering-model/schema.ts`, validation/conversion modules, `src/domain/model.ts`, solver request construction, and form binding.
- **Backward compatibility risk:** Medium if current domain and project types are modified; low if introduced as an additive document and adapters leave existing types intact.
- **Required tests:** Round-trip each family including all optional loads/settings; unknown extension retention; unit/frame conversion; unresolved-field rejection; no loss in graph→solver→graph mappings.

### F2 — InputWorkspace is not connected to engineering forms or solver-ready model conversion

- **Severity:** High
- **Capability affected:** All
- **Exact file:** `src/input/schema.ts`; `src/input/recognition-schema.ts`; `src/input/InputWorkspace.tsx`
- **Exact line range:** `schema.ts:1-7,48-95,121-133`; `recognition-schema.ts:1-6,28-39,62-94`; `InputWorkspace.tsx:523-569,573-613`
- **Function / component / type:** `InputWorkspaceDocument`, `InputSymbolItem`, `RecognitionResultSet`, `runFirstV2Action`, `runV2EditorAction`, workspace load flow
- **Current implementation:** Workspace stores drawings and annotations in logical canvas; symbol choices include support/load visual symbols. Recognition outputs typed hypotheses tied to a source revision, but documentation and implementation separate them from solver data. Workspace component persists/loads workspace documents; no inspected mapping to Truss/CST/Q4/Q8 model or dedicated engineering input form is wired there.
- **Exact problem:** There is no confirmed engineering entity state, model approval gate, topology confirmation, geometry calibration, or conversion path. A support/load symbol is annotation only (`schema.ts:81-89`) and recognition “confirmed” is a hypothesis state, not a solver boundary condition.
- **Technical consequence:** Drawing proximity or symbol selection cannot safely define connectivity, load direction/magnitude, units, supports, or element topology. Solver submission from freeform content is absent.
- **Recommended correction:** Build an explicit reviewed-model editor that creates a separate engineering revision from an exact workspace revision. Store visual annotations, raw evidence, recognition hypotheses, user-confirmed engineering entities, and solver-ready model as separate states. Require explicit calibration and topology/BC/load confirmation, then show mapping diagnostics before solver call. Do not infer boundary conditions from symbols without an explicit user action and typed mapping.
- **Suggested code-level design:** `createEngineeringDraft({workspaceRevision, recognitionSetIds})`; `confirmEngineeringProperty(...)`; `toSolverModel(approvedRevision, capabilityAdapter)` returns a discriminated validated model plus diagnostics.
- **Affected dependent files:** `src/input/*`, future engineering-model modules, workspace navigation/UI, solver request creation, persistence.
- **Backward compatibility risk:** Low for additive separate storage; medium for workspace/project navigation and revision lifecycle.
- **Required tests:** Evidence-to-entity provenance; confirmed vs unverified hypotheses; stale-revision rejection; annotation never auto-becomes BC/load; explicit mapping round trips.

### F3 — Solver contract and scope are closed unions with family-specific validation

- **Severity:** High
- **Capability affected:** All; future LCT directly
- **Exact file:** `src/fem/solver-contract.ts`
- **Exact line range:** 13-36; 88-109; 511-563; 565-598
- **Function / component / type:** `SolverAnalysis`, `SolverModelData`, `SolverElementFamily`, `SolverCapabilities`, `assessSolverModelScope`, `validateSolverModelEnvelope`
- **Current implementation:** `SolverAnalysis` and `SolverModelData` enumerate four families; capabilities restrict family and analysis types to literal unions. Scope checks allow only `linear-static` and a hard-coded family set. Payload validation branches by family and delegates to family-specific validators.
- **Exact problem:** Adding LCT requires editing public unions, scope classifier, payload validator, and capability field types; a string value alone cannot pass the request model type/validator. This is intentional static exhaustiveness for current capabilities, not an existing runtime failure, but it is not an open plugin contract.
- **Technical consequence:** A new family or analysis requires coordinated source/API changes and a contract versioning decision; external adapters cannot add a family solely by registering capabilities.
- **Recommended correction:** Define a versioned registry of analysis/family codecs with runtime schema validators and opaque/typed payload association, or use generic `SolverModelEnvelope<AnalysisId, Payload>` plus registered validators. Preserve compile-time discriminated built-in types via generated/declared built-in registry if needed. Do not make the contract unvalidated `unknown`.
- **Suggested code-level design:** `interface SolverModelCodec<A extends string, P> { analysisId:A; familyId:string; validate(value:unknown): asserts value is P; toEngine(request: SolverRequestBase<P>): ... }`; registry validates codec ID, version and payload before selection.
- **Affected dependent files:** `solver-contract.ts`, registry, orchestrator, adapters, client/worker message contract, UI capability gate, contract tests, project/import adapters.
- **Backward compatibility risk:** High if public v1 shapes change; additive registry and contract v2 with v1 adapter is safer.
- **Required tests:** Built-in v1 compatibility; registration of a test-only new analysis/family; invalid payload rejection; unknown version handling; deterministic selection.

### F4 — Project format omits Q8 and has no common engineering-model document

- **Severity:** High
- **Capability affected:** Q8; architecture-wide
- **Exact file:** `src/project.ts`; `src/project-storage.ts`
- **Exact line range:** `project.ts:1-32,266-312,314-348`; `project-storage.ts:38-80`
- **Function / component / type:** `ProjectDocument`, project creators/parser, `saveProjectLocally`, `loadProjectLocally`
- **Current implementation:** CESPROJ schema versions 1–4 cover Truss, CST plane stress, CST plane strain and Q4; storage revalidates that union on save/load. Q8 exists in domain/solver types but has no project document variant or creator/parser branch.
- **Exact problem:** Q8 UI model cannot be persisted/restored through the project API. No graph proposal serialization/migration is implemented. This is a confirmed format coverage gap, not merely a preference.
- **Technical consequence:** Q8 project round-trip through existing persistence is unavailable; adding common model without a new schema would make the gap worse.
- **Recommended correction:** Add a new CESPROJ version or, preferably for the new graph, a separate versioned format with explicit import/export adapters. Add a Q8 project version branch and maintain parsing for versions 1–4. Preserve optional Q8 loads (traction, pressure, body force) and analysis controls.
- **Suggested code-level design:** `Q8ProjectDocument` with new schema version, `createQ8Project`, parser/validator branch, and explicit `migrateProjectToEngineeringModel` result carrying diagnostics.
- **Affected dependent files:** `src/project.ts`, project UI, `src/project-storage.ts`, project tests, Q8 workspace.
- **Backward compatibility risk:** Medium; additive versions should preserve old reads, while changing version meaning is unsafe.
- **Required tests:** Version 1–4 fixtures remain parseable; Q8 round-trip preserves every field; malformed Q8 data rejected; local IndexedDB save/load returns Q8 document.

### F5 — Registry capability declarations are partly hard-coded and not sufficient as a new-formulation codec

- **Severity:** Medium
- **Capability affected:** All; future LCT
- **Exact file:** `src/fem/solver-contract.ts`; `src/fem/solver-registry.ts`; `src/fem/solver-orchestrator.ts`
- **Exact line range:** `solver-contract.ts:91-109`; `solver-registry.ts:75-127`; `solver-orchestrator.ts:97-160`
- **Function / component / type:** `SolverCapabilities`, `validateCapabilities`, `preflightOversizedQ4Request`
- **Current implementation:** Registry is genuinely reusable for registering/choosing engines and matching their declared capabilities (`solver-registry.ts:129-208`). However, capability arrays are closed literals; `validateCapabilities` hard-codes formulation and family/algorithm vocabularies. Orchestrator has a Q4-only resource-preflight path and direct Q4 resource types.
- **Exact problem:** Registration and selection are extensible across engines that implement current contract families, but cannot declare unknown families, formulation IDs, analyses, quantities or algorithms without changing source. Q4 preflight is specialized policy; a new family would need its own branch or a generalized resource assessor.
- **Technical consequence:** New engine registration alone does not enable LCT; family-specific validation and policy still need core releases.
- **Recommended correction:** Keep priority/enabled/selection registry. Move family/formulation-specific payload validation and resource admission behind registered family codecs/policies; use namespaced stable identifiers and versioned capability metadata. Keep shared generic limits in core.
- **Suggested code-level design:** capability descriptors `{id, version, formulations:[{id, version}], quantities:[string], resourcePolicyId}` validated through codec/policy registration, rather than a finite hard-coded `Set` in registry.
- **Affected dependent files:** `solver-contract.ts`, `solver-registry.ts`, `solver-orchestrator.ts`, family adapters and policy tests.
- **Backward compatibility risk:** Medium to high due public capability typing; preserve v1 capability snapshots through adapter.
- **Required tests:** Existing engine ordering/selection unchanged; unknown plugin capability rejected unless codec registered; family resource policy invoked only for matching request.

### F6 — Units are implicit SI numbers in engineering/solver models, while workspace geometry is logical and uncalibrated

- **Severity:** Medium
- **Capability affected:** All
- **Exact file:** `src/domain/model.ts`; `src/fem/solver-contract.ts`; `src/input/schema.ts`; proposal coordinate frame section
- **Exact line range:** `model.ts:1-5,8-12,44-60`; `solver-contract.ts:32-36`; `schema.ts:1-7,28-32`; proposal lines 146-168 and 281-300
- **Function / component / type:** domain model types, `SIUnitSystem`, `SolverModelEnvelope`, `InputCanvasCoordinateSpace`, proposed `EngineeringCoordinateFrame`
- **Current implementation:** Solver model envelope has only `units:"SI"`; property-level engineering units are implicit by field conventions. Canvas has logical units and top-left origin. Proposal recognizes the distinction but leaves transform matrix dimensions/order/convention unresolved and defines property dimensions as an incomplete string union.
- **Exact problem:** A general engineering graph cannot safely map pixel/logical points to metres or convert mixed input units using a global SI tag alone. Proposal’s transform representation is underspecified; units do not cover force density, pressure/traction, moment, mass/density, or broader future quantities.
- **Technical consequence:** Ambiguous conversion can change geometry/load magnitude; silent SI assumptions would be dangerous.
- **Recommended correction:** Define quantity dimensions/units per typed field, frame handedness/origin/axis directions, matrix convention and calibration evidence. Make conversion explicit and reject missing/ambiguous dimensions. Continue converting into current SI solver types at the solver boundary.
- **Suggested code-level design:** Branded `Quantity<Dimension>` and `CoordinateFrame2D` with explicit affine transform tuple convention and source/target units; serialize normalized SI and preserve entered value/unit.
- **Affected dependent files:** engineering schema/converter, UI unit controls, validation, project adapters.
- **Backward compatibility risk:** Low if conversion is at new boundary; high if current numeric model fields are changed.
- **Required tests:** Unit conversion cases and dimensional rejection; frame transform orientation/scale; round-trip raw and normalized values.

### F7 — Validation exists at multiple boundaries but is not an architecture-level engineering validation envelope

- **Severity:** Medium
- **Capability affected:** All
- **Exact file:** `src/project.ts`; `src/fem/solver-contract.ts`; proposal
- **Exact line range:** `project.ts:51-93,95-186,189-264`; `solver-contract.ts:223-272,274-397,398-495` and `:565-598`; proposal lines 322-350
- **Function / component / type:** project model validators, `validateSolverModelEnvelope`, proposed Evidence/Model validator descriptions
- **Current implementation:** Current code checks IDs/references, finite values, material bounds and geometric validity by family; solver validators add contract payload checks. Proposal describes validators as bullets, not implemented code. Project and solver validators are partly duplicated per model family.
- **Exact problem:** No shared validator returns a typed set of blocking issues for confirmed engineering model revision and no check binds its validation result to an approved content hash/revision. Current existence of request validation does not establish an input review/approval gate.
- **Technical consequence:** If a future converter is added without the proposed gate, unresolved evidence or stale validation could reach a valid solver envelope.
- **Recommended correction:** Add a pure versioned engineering-model validator returning structured issues with entity/property paths and capability-specific rules; bind report to canonical model revision/hash. Then retain solver-boundary validation as defense in depth.
- **Suggested code-level design:** `validateEngineeringModel(doc, capability): ValidationReport` with `{documentRevision, contentHash, rulesetVersion, issues:[{path,code,severity,blocksSolve}]}`; conversion requires zero blockers and matching revision.
- **Affected dependent files:** future validation/conversion modules, solver request builder, project migration.
- **Backward compatibility risk:** Low additive; medium if current validators are consolidated or semantics changed.
- **Required tests:** Invalid topology, missing material, unknown IDs, unresolved BC/load, stale report/hash, per-family element ordering and Q8 Jacobian constraints.

### F8 — Results contract is common only for current standard quantities and carries family/algorithm-specific optional detail

- **Severity:** Low (architectural risk)
- **Capability affected:** All; future LCT
- **Exact file:** `src/fem/solver-contract.ts`
- **Exact line range:** 38-39; 111-195; 197-205
- **Function / component / type:** `SolverQuantityOfInterest`, `SolverResultData`, `SolverResultEnvelope`
- **Current implementation:** Common displacement/reaction/stress/strain/energy/equilibrium fields exist, plus generic diagnostics and element results; solver diagnostics and selection detail also encode current algorithm vocabulary.
- **Exact problem:** A future analysis with new result quantities cannot request them via `SolverQuantityOfInterest` without a contract edit. Generic stress component records still center on 2D/3D continuum notation; family-specific result fields can be optional without an explicit result schema discriminator.
- **Technical consequence:** New quantities risk being dropped or overloaded into records with unclear units/location semantics.
- **Recommended correction:** Version result schemas and add namespaced quantity descriptors with units, location/entity domain and typed payload schema; preserve standard built-in convenience properties. Visualization should consume declared quantity descriptors rather than assume stress/displacement only.
- **Suggested code-level design:** `{quantityId, schemaVersion, unit, locationKind, values:[{entityId, coordinates?, value:unknown}]}` validated by registered result codecs.
- **Affected dependent files:** solver contract, adapters, result panels/export, capability/result tests.
- **Backward compatibility risk:** Medium; additive optional fields or v2 envelope adapter preferred.
- **Required tests:** Existing result consumers unchanged; unknown declared quantity retention; unit/location validation and display fallback.

## 6. Four-capability technical coverage

| Category | Truss current implementation / fit | CST current implementation / fit | Q4 current implementation / fit | Q8 current implementation / fit |
|---|---|---|---|---|
| A Geometry/topology | Node coordinates + 2-node members (`model.ts:8-20`); graph proposal can encode points/lines but lacks typed member topology (F1). | 3-node connectivity; signed area validation (`model.ts:62-67`, `project.ts:123-141`); same mismatch (F1). | 4-node CCW connectivity with corner/Jacobian checks (`model.ts:119-124`, `project.ts:211-233`); generic geometry insufficient (F1). | 8-node ordered corner/midside connectivity (`model.ts:159-165`); generic polygon cannot encode midside order (F1). |
| B Nodes/DOF | 2 translational DOF/node; domain node has x/y only, implicit (`model.ts:8-12`). Graph proposal has no typed DOF map (F1). | 2 translations; same. | 2 translations with possible MPC behavior in solver internals; proposal lacks constraint equations (F1). | 2 translations and Q8-specific constraints/quality semantics; no typed DOF contract in proposal (F1). |
| C Elements/formulations | Axial member via E/A (`model.ts:14-20`). | CST formulation plane stress/strain (`model.ts:106-116`); no element formulation field. | Q4 plane stress/strain plus standard/Pian-Sumihara/EAS5/B-bar/auto in solver contract (`solver-contract.ts:16`, `:573-575`). F1 does not type formulation. | Serendipity Q8 ordered node tuple (`model.ts:159-165`); integration options and uncertain-Jacobian control (`solver-contract.ts:18-24`). F1 missing. |
| D Materials | E/A stored directly per member (no reusable material/section entity) (`model.ts:14-20`). Generic material/property bag ambiguous (F1). | Isotropic E, nu, thickness (`model.ts:54-60`). | Same material type, element material reference. | Same material type, element reference. Proposed generic properties need named law schema (F1). |
| E Loads | Nodal fx/fy (`model.ts:22-26`). | Nodal, edge traction and body force (`model.ts:69-85,94-104`). | Nodal, edge traction/body force (`model.ts:126-149`). | Nodal, traction, pressure and body force (`model.ts:167-207`). Each load domain must be distinct (F1). |
| F Constraints | Boolean ux/uy restraint (zero prescribed displacement semantics) (`model.ts:28-32`). | Numeric or null prescribed displacement (`model.ts:87-92`). | Same continuum semantics. | Numeric or null prescribed displacement (`model.ts:191-196`). Generic “support” loses values/semantics (F1). |
| G Units/coordinates | SI conventions in module header; x/y lack frame fields (`model.ts:1-5`). | SI internal conventions, display scaling in workspace; no frame identity. | Same. | Same. Canvas is explicitly logical units (`input/schema.ts:28-32`). Boundary conversion absent (F2,F6). |
| H Analysis parameters | Linear static only; tolerances/resources/preferences in request (`solver-contract.ts:54-73`). | Explicit plane stress/strain; request controls. | Formulation and element formulation; Q4 resource policy. | Formulation, integration orders, uncertain Jacobian option. Proposal graph has no explicit analysis section (F1). |
| I Validation | Project and solver checks exist; stability diagnosed at solve. | Geometry/material/load/reference checks. | CCW and quality/Jacobian checks. | Q8-specific geometry/quality checks. No proposed graph validator implementation (F7). |
| J Solver request conversion | Truss adapter handles contract model (`typescript-truss-solver-adapter.ts:34-...`); no graph converter (F2). | Continuum adapter handles CST; no graph converter. | TypeScript/Rust Q4 adapters and specialized UI; no graph converter. | TypeScript Q8 adapter path; no graph converter. Existing family union is explicit (F3). |
| K Results | Displacement/reaction/member result and equilibrium through adapter/UI. | continuum stress/strain, nodal result and equilibrium. | Gauss point stress/strain, solver details. | Q8 integration-point results and diagnostics. Result contract is current finite vocabulary (F8). |
| L Storage/restoration | Project v1 supported. | Project v2/v3 supported. | Project v4 supported. | No CESPROJ document type/parser/creator (F4). |

## 7. Input workspace distinctions and missing connections

- **Visual annotations:** `InputSymbolItem` is a canvas object with visual symbol type and position/size/rotation (`src/input/schema.ts:81-89`). It has no target node/edge, magnitude, engineering coordinate frame, or solver semantics.
- **Actual engineering entities:** Existing solver domain objects are in `src/domain/model.ts`; they are not created by workspace persistence or drawing tools in inspected code.
- **Confirmed engineering data:** The proposal defines `user-confirmed` property state and approval/hash lifecycle, but those are proposal text only (proposal lines 190-239, 322-350). Recognition `reviewState:"confirmed"` means the hypothesis was reviewed, not that its content became a validated engineering entity (`recognition-schema.ts:13,62-75`).
- **Unverified recognition hypotheses:** Recognition values can describe symbols, points, lines, graphs and relationships, and carry confidence/alternatives/evidence. They remain hypotheses (`recognition-schema.ts:28-75`) and are tied to workspace revision (`:84-94,192-209`).
- **Storage:** Input workspace JSON and asset bytes are separate. V1/V2 parse/migrate in `schema-v2.ts:391-446`; storage implementation uses IndexedDB and OPFS/IndexedDB fallback (`src/input/storage.ts`, inspected from its storage constants and asset records). This does not persist solver projects as workspace entities.
- **Unimplemented bridge:** No evidence-to-engineering graph adapter, no geometry calibration workflow, no topology relation confirmation, no mapping from annotation to support/load, no project importer/exporter across these domains, and no approved-model-to-solver conversion.

## 8. Capability registry and future LCT

### Current registry strengths

`SolverEngineRegistry` itself is useful and does deterministic capability matching and priority selection (`src/fem/solver-registry.ts:129-208`). Keep it. `SolverEngineAdapter` is a clear engine boundary (`solver-contract.ts:207-210`). Current request validation and envelope checks are meaningful defenses, not abstractions that should be discarded.

### Exact barriers for adding LCT

1. `solver-contract.ts:13-30` requires adding an analysis and matching model payload union member.
2. `solver-contract.ts:88-109` requires broadening `SolverElementFamily`, `SolverCapabilities.elementFamilies`, `analysisTypes`, solver algorithm maps and possibly formulation vocabulary.
3. `solver-contract.ts:511-563` hard-codes supported type/family scope and experimental policy.
4. `solver-contract.ts:565-598` hard-codes family dispatch and payload validators.
5. `solver-registry.ts:92-106` hard-codes Q4 formulations, four families and algorithm vocabulary; adding LCT requires code change.
6. `solver-orchestrator.ts:97-160` special-cases Q4 resource estimates/algorithms; LCT resource policy would need an explicit generalized policy or new branch.
7. Engine adapters/worker clients must implement LCT conversion and solver execution; this is a legitimate numerical implementation change.
8. `src/project.ts:10-32,314-348` needs storage support for an LCT project if projects are to persist it; this is not solved by solver registration.
9. Result request/result types `solver-contract.ts:38-39,132-205` need new quantities/schema if LCT produces novel output.
10. UI capability gate/workspace and result visualizers need an explicit LCT UI or a generic model/result editor; implementation locations need a separate end-to-end trace before changes.

### Should be unnecessary with a proper extension mechanism

Adding a new registered codec should not require edits to generic registry selection, envelope routing, workspace file parsing, or visualization dispatch for every new ID. Common revision, provenance, unit, validation report and request envelope mechanisms should be reusable. It will still require a new LCT codec/schema, validator, engine adapter/formulation implementation, declared capabilities, tests, and likely LCT-specific UI/results. No physical or mathematical LCT definition is assumed here.

### Public-contract impact

Opening the unions directly is a source/API change. Safest path is additive contract v2 with a v1 adapter preserving existing requests/results, or keep the current `SolverModelData` as built-in v1 and introduce a registered v2 codec envelope. Do not weaken validation to arbitrary JSON to obtain nominal extensibility.

## 9. Backward compatibility assessment

- Keep CESPROJ v1–v4 parsing unchanged; add new versioned formats/branches rather than reinterpret old documents.
- Keep InputWorkspace V1/V2 and Recognition Result v1 intact. The proposal correctly calls for separate versioned contracts; migration of V1→V2 is explicit and does not imply engineering conversion.
- Keep current SI solver payload shapes as adapter targets. New model documents should preserve original raw values/units and map explicitly to current SI types.
- Add Q8 project persistence in a new format version; this is an existing coverage omission, not a request to rewrite working project storage.
- If solver contract unions/capabilities evolve, preserve v1 validation and conversion behind versioned adapters; test old request/result fixtures.
- Existing local project and input stores are separate IndexedDB databases; a new model graph requires its own lifecycle/storage and revision strategy, not a silent merge.

## 10. Prioritized correction roadmap

| Priority | Type | Exact affected files | Required correction | Dependencies | Risk | Acceptance criteria | Tests needed |
|---|---|---|---|---|---|---|---|
| P0 | Architecture | New engineering schema/validation/conversion modules; `src/domain/model.ts`; `src/fem/solver-contract.ts` | Define typed lossless model and explicit capability adapters; retain provenance and evidence status. | None; agree field/unit semantics first. | High | Each family maps to existing model with zero dropped fields; unresolved/unknown required data blocks. | Four-family round-trip, unit/frame, malformed payload tests. |
| P0 | Storage | `src/project.ts`; `src/project-storage.ts`; Q8 workspace | Add Q8 project version and preserve all Q8 fields; preserve old parser branches. | P0 model schema choice. | Medium | Q8 save/load/import/export round trip; v1–v4 fixtures continue to parse. | Version compatibility and browser storage tests. |
| P1 | Architecture | New engineering persistence/revision module; `src/input/schema-v2.ts`; recognition storage interfaces | Persist separate engineering revisions linked to exact workspace/evidence revisions; approval invalidated on edits. | P0 schema, canonical hash policy. | High | Stale evidence/revision rejected; explicit approvals bind to exact content. | Revision lifecycle and hash stability tests. |
| P1 | Solver | `src/fem/solver-contract.ts`; `solver-registry.ts`; `solver-orchestrator.ts`; worker/adapters | Add extensible versioned codec/resource policy registry while preserving built-in v1 paths. | P0. | High | Existing four paths unchanged; test codec can register new family without core union edits in v2. | Existing contract regression and test-only codec tests. |
| P1 | UI | `src/input/InputWorkspace.tsx`; new engineering review workspace; current family workspaces | Add reviewed-model editing, frame calibration, explicit topology/load/support mapping and diagnostics. | P0, P1 persistence. | High | Every mapped engineering entity shows source/provenance and confirmation; no symbol auto-converts. | UI interaction and stale-state tests. |
| P2 | Results | `src/fem/solver-contract.ts`; result panels/export | Add typed extensible quantity metadata and rendering dispatch. | Solver v2 registry. | Medium | Current result views preserved; unknown values safely retained and clearly surfaced. | Result schema/consumer regression. |

Do not rewrite the existing input canvas or solver forms wholesale. Use them as source editing and family-specific editing surfaces, respectively, while adding a clear reviewed conversion boundary.

## 11. Unverified items and limitations

- No tests, builds, browser interaction, or numerical runs were executed, as explicitly prohibited. Findings reflect static inspection only.
- This audit did not verify all individual solver validation routines or every result panel/export path; line references describe principal contracts and representative UI paths.
- Q8 persistence omission is confirmed from the complete `ProjectDocument` union and parser branches inspected; alternate hidden storage path was not found in repository search.
- The proposed architecture remains a design document and does not specify an implemented converter, actual model storage, or acceptance tests. Compatibility judgments are against the proposal as written, not hypothetical future additions.
- Full renderer-to-solver call graph for every UI button was not exhaustively executed; solver family contracts/adapters and representative forms were inspected.
- Existing modified and untracked files could influence current code; they were not edited. Initial status is recorded below.

## 12. Final technical recommendation

Proceed with the proposed separation of raw workspace, recognition hypotheses, evidence and engineering model, but do not treat the current proposal’s generic graph as the canonical solver payload. First specify a typed, versioned, lossless engineering payload per analysis family and a strict conversion/validation report into the existing SI solver contracts. Add Q8 persistence as a separate concrete gap fix. Then add the reviewed bridge from workspace revisions to engineering revisions. Keep existing solver forms, family validators and capability selection where they work; make extensibility an explicit versioned codec/policy mechanism rather than loosening validation or assuming that registration alone adds a new formulation.

## Audit execution record

- Repository: `/workspaces/-Civil-Engineering-Solver`
- Branch at start: `main`
- HEAD at start: `b09be1a7e15f5788b3662d09e26a49478716fb50`
- Initial Git status: `## main...origin/main`; modified `javad/check.md`, `package-lock.json`, `scripts/e2e/input-workspace.mjs`, `src/input/InputWorkspace.tsx`; untracked `input-workspace-e2e-webkit.json`, `input-workspace-e2e-webkit.png`, `input-workspace-e2e.json`, `input-workspace-e2e.png`, `javad/input-e2e-repair-report.md`, `javad/input-system-audit.md`, `product-browser-e2e.json`, `product-browser-e2e.png`, `tsconfig.app.tsbuildinfo`.
- Final status: `## main...origin/main`; the same four pre-existing modified files and six pre-existing untracked artifact/report files remain, with this report as the sole additional untracked file. No other tracked file changed during this audit.
- New report path: `javad/input-architecture-compatibility-audit-2026-12-22.md` (or suffixed path if a collision was detected; no collision at creation).
- Existing file modification confirmation: this audit did not modify existing files; pre-existing changes above were preserved.
- Commit/push confirmation: no commit or push occurred.
