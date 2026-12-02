# Q4 Research-to-Execution Verification Register

**Status:** Governing, evidence-controlled execution register  
**Adopted:** 2026-12-02  
**Scope:** 2D linear-elastic Q4 continuum; plane stress and plane strain only where explicitly tested  
**Development branch:** `main` only; no feature branch  
**Companions:** [Scientific & Engineering Requirements](civil-scientific-engineering-requirements.md), [Verification, Validation & Qualification Plan](civil-verification-validation-qualification-plan.md), [Numerical method and verification policy](numerical-method-and-verification.md)

## 1. Purpose and evidence rule

This register converts the Q4 numerical research review into executable verification work and traceable engineering decisions. It does not qualify capabilities merely because a test is present. A case is **PASS** only when it has executed successfully in the recorded environment; otherwise it is **NOT RUN**, **BLOCKED**, or **FAIL**. Passing code-verification tests do not establish experimental validation or safety-critical qualification.

The current repository already contains substantial Q4 evidence: shape-function identities, stiffness symmetry, rigid translations, affine patches on regular/skewed/distorted meshes, Gauss-point recovery, body/edge load resultants, Jacobian rejection, dense/sparse comparisons, plane-strain B-bar/EAS/Pian-Sumihara work, and solver-contract validation. This register maps and extends that work; it does not relabel existing tests as new evidence.

## 2. Research-derived adoption matrix

The following are selected practices to adopt, not claims that Civil implements the source software in full.

| Reference | Selected capability/practice | Civil adoption | Required evidence |
|---|---|---|---|
| MFEM | Explicit domain and boundary linear-form integration | Keep body-force and edge-traction assembly as distinct, testable integration paths | Exact resultant and nodal-load distribution tests |
| deal.II | Separate cell and face evaluation/integration abstractions | Preserve separate element-volume and boundary-edge integration contracts | Per-edge tests, distorted-cell tests, unit/thickness checks |
| Abaqus | Explicit distributed-load semantics and physical interpretation | Distinguish global-vector traction from pressure acting normal to a boundary | Sign, orientation and resultant tests; unsupported pressure semantics must be rejected |
| CalculiX | Explicit element-face numbering conventions | Maintain the internal Q4 edge map 0:1–2, 1:2–3, 2:3–4, 3:4–1; convert external one-based conventions only in import adapters | Four-edge adapter tests and orientation-invariance tests |
| NAFEMS | Verification benchmark discipline, patch tests and distortion sensitivity | Maintain named benchmark cases, reference quantities, fixed tolerances and anomaly records | Patch/MMS, distortion and benchmark reports |
| ASME V&V 10 | Solid-mechanics verification, validation and uncertainty separation | Separate code verification, solution verification and physical validation in reports | Qualification records with provenance and scope |
| MFEM / deal.II / DOLFINx | Mature FE architecture and solver/library separation | Evaluate as possible heavy-engine backends; do not select by reputation alone | Same-model prototype, numerical agreement, performance, memory, integration and license review |

## 3. Mathematical conventions to test

### 3.1 Q4 interpolation and mapping

For counter-clockwise nodes 1–4:

`N_1=(1-\xi)(1-\eta)/4`, `N_2=(1+\xi)(1-\eta)/4`,  
`N_3=(1+\xi)(1+\eta)/4`, `N_4=(1-\xi)(1+\eta)/4`.

`x=ΣN_i x_i`, `y=ΣN_i y_i`; `J=∂(x,y)/∂(ξ,η)`; physical gradients use `J^{-T}`. Require partition of unity, derivative completeness, valid positive mapping and rejection of inverted/folded/degenerate elements. Positive determinant at only the Gauss points is not, by itself, a proof that the mapping is valid everywhere; corner/edge checks and the implementation's mapping assumptions must be documented.

### 3.2 Consistent loads and SI units

Body-force density `b` in N/m³:

`f_e^(b)=t ∫[-1,1]^2 N^T b det(J) dξdη`.

For constant body-force density on Q4, the 2×2 rule exactly integrates the consistent load vector for the bilinear isoparametric mapping. Do not infer that the same rule exactly integrates the stiffness matrix on every distorted Q4: `B` contains `J^{-1}`.

Global-vector edge traction `t_g` in Pa:

`f_e^(t)=t ∫Γ N^T t_g dΓ`.

For a straight edge and constant traction, two-point edge Gauss integration is exact. A global-vector traction is not a pressure. Positive compressive pressure requires an explicitly defined normal/sign convention and separate verification before support.

SI contract: coordinates/displacements/thickness in m; E, stress and traction in Pa; body-force density in N/m³; nodal/resultant force in N; moment in N·m. Thickness must be applied consistently to stiffness and distributed loads.

### 3.3 Prescribed displacement and equilibrium

For free and constrained DOFs:

`K_ff u_f = f_f - K_fc u_c`.

Reactions are recovered from the complete system residual `r=Ku-f`. Check force balance and moment balance independently. For a reference origin `O`, the 2D moment contribution is `(x-x_O)F_y-(y-y_O)F_x`.

## 4. Executable verification register

Test identifiers are stable. Existing coverage is indicated separately from newly added coverage. The detailed implementation path may evolve, but the ID and physical meaning must not.

| ID | Verification case | Acceptance evidence | Current implementation mapping / status |
|---|---|---|---|
| V01 | Shape functions: partition of unity and derivative completeness | ΣN=1; ΣdN/dξ=ΣdN/dη=0 at interior and boundary sample points | `src/fem/q4-element.test.ts`; existing |
| V02 | Isoparametric coordinate reproduction | Nodal interpolation and affine coordinate reproduction | Extend element-level tests; NOT RUN as separate named case |
| V03 | Jacobian transformation and validity | Analytical affine Jacobian; reject inverted, degenerate and folded maps | `q4-element.test.ts`, `q4-mesh-quality.test.ts`; existing, extend affine-J test |
| V04 | Constant body-force integration on regular Q4 | Resultant equals `b × area × thickness`; nodal consistent vector sums to resultant | Q4 load tests; existing, add named independent test |
| V05 | Body-force integration on distorted Q4 | Resultant and first moment match independent geometric integral | NOT RUN; add independent distorted-cell reference |
| V06 | Constant traction on each of four edges | Edge map, total force and nodal distribution match line integral | Q4 load tests; partial; new edge-by-edge case added |
| V07 | Pressure normal direction and sign | Positive compression acts inward for every oriented exterior edge | NOT SUPPORTED by Q4 global traction contract; do not treat vector traction as pressure |
| V08 | Thickness/unit consistency | Stiffness and every distributed load scale linearly with thickness; dimensional checks | Partial existing coverage; add thickness-scaling cases |
| V09 | Nonzero prescribed displacement | Exact imposed values; free solution includes `-K_fc u_c` contribution | Existing solver elimination; new regression case added |
| V10 | Global force and moment equilibrium | Independent resultant and moment residuals below predeclared scaled tolerances | `plane-stress-q4.test.ts`; existing; new combined load case added |
| V11 | Q4 affine patch test | Exact constant strain/stress at all Gauss points and interior free nodes | `plane-stress-q4.test.ts`; existing |
| V12 | Manufactured solution (MMS) | Independently derived source terms and expected convergence order in defined norms | Existing Q4/CST MMS suite; retain separate code-verification classification |
| V13 | Distortion sensitivity | Regular, skewed, trapezoidal and severe valid meshes; record quality, QoI, residual and convergence | Existing distorted patches and mesh-quality tests; extend systematic sweep |
| V14 | Zero-energy and rigid-body modes | Three 2D rigid-body modes; no unintended zero-energy modes for supported formulation | Partial existing; add eigenvalue/rank evidence before qualification |
| V15 | TypeScript/Rust contract equivalence | Same model semantics, rejection rules, loads, supports, results and diagnostics | Contract tests exist; cross-engine executable differential suite NOT RUN |
| V16 | Browser/WASM execution | Browser integration, worker behavior, deterministic input/output and failure propagation | Rust build is not browser qualification; NOT RUN until browser test evidence |
| V17 | Performance and memory | Same model/hardware/runtime; warmups; median and P90/P95; memory and accuracy reported | NOT RUN as qualification benchmark |

### Required metric policy

- Fix tolerances before running a benchmark; store them with the case.
- Use absolute or normalized error when the reference is near zero; do not divide by a near-zero reference.
- Compare stress at the same physical nonsingular locations and the same result location (Gauss point vs extrapolated/averaged).
- For singular fields (e.g. re-entrant corners or point loads), do not claim pointwise stress convergence; define a finite QoI such as a regional average or a value at a specified physical offset.
- Record mesh, formulation, quadrature, thickness, material, constraints, loads, solver/preconditioner, code version and reference provenance.
- A code-to-code match is comparative verification evidence, not experimental validation.

## 5. Q4 distortion and formulation controls

The standard Q4 with full 2×2 integration, B-bar, EAS and Pian–Sumihara are distinct formulations. They must not be presented as interchangeable or as universal locking cures. For each formulation, record:
- exact strain/stress assumptions and integration;
- patch-test result;
- bending and near-incompressibility behavior;
- distorted-mesh sensitivity;
- rigid-body and nonphysical zero-energy mode evidence;
- convergence and QoI error against an analytical/published reference.

Mesh quality indicators (minimum scaled Jacobian, Jacobian condition measure, aspect ratio and corner angles) are diagnostics. Existing heuristic thresholds are warnings, not universal acceptance limits. Positive Jacobian alone does not establish accuracy.

## 6. Cross-engine contract and Rust/WASM qualification gate

The canonical model/result contract must define units, stable IDs, node/edge numbering, global/local DOF order, sign conventions, support nullability, load meaning, formulation, stress/strain tensor ordering, Gauss-point locations, solver status, diagnostics, engine version and provenance.

The Rust Q4 prototype remains experimental until:
1. TypeScript and Rust accept/reject the same valid/invalid contract cases;
2. assembled body/edge/nodal load resultants and prescribed-displacement semantics agree;
3. displacements, reactions, Gauss-point strains/stresses and equilibrium agree within predeclared tolerances;
4. independent analytical/MMS/patch references pass;
5. browser/WASM execution and resource behavior are measured;
6. the benchmark report shows time and memory without sacrificing accuracy.

A synchronous WASM function that cannot pre-empt execution must reject a caller-supplied runtime deadline before starting; it must not claim to enforce a timeout after the solve.

## 7. Execution sequence and release gates

1. **Q4 load and boundary audit:** V04–V10; resolve any discrepancies before new formulations.
2. **Element and distortion audit:** V01–V03 and V11–V14; keep formulation-specific evidence.
3. **Contract differential:** V15 across TypeScript and Rust, including invalid cases and diagnostic codes.
4. **Browser and resource qualification:** V16–V17.
5. **Capability qualification:** issue a scoped record only after all required cases for that declared scope pass.

Rust/WASM remains experimental and must not be selected by the production solver manager until the above gates are satisfied. No new heavy backend (MFEM, deal.II or DOLFINx) is selected by this document.

## 8. Evidence log

For every run, append: date/time (UTC), commit SHA, CI run URL, runtime/toolchain, test command, case IDs, pass/fail/skip counts, reference-data hash, tolerances, measured values and anomaly links. Do not overwrite failed runs; preserve them and record the corrective run separately.

**Initial evidence state:** this document is the traceability baseline. Existing tests are mapped as existing coverage, but no new execution result is claimed by this document. The newly added research regression test must be run in CI before its case IDs can be marked PASS.
