# Civil capability audit — 2026-12-02

**Purpose:** reconcile the current `main` implementation with the governing Civil roadmap and scientific requirements before adding another analysis family or numerical backend.

**Repository policy:** single `main` branch; no feature branches.

## 1. Audit basis and source state

This audit was prepared from the repository tree, the governing roadmap, scientific requirements, V&V plan, solver contract, solver-selection policy, known-limitations register, numerical-method notes, benchmark evidence review, and the current test inventory.

- Audited branch: `main`
- Audited documentation head: `1f02c0482e57a902f864e2a66085a3bec13b96fd`
- Latest code-bearing commit at audit time: `b956b34e99d438062f03e8f6b37bdf6a2e12e610`
- Latest code CI run: [46827565447](https://github.com/kalaghkocholo/-Civil-Engineering-Solver/actions/runs/46827565447) — completed successfully (TypeScript validation, unit/integration tests and production build).
- The documentation head is later than the code commit and does not change executable code. The CI workflow ignores Markdown/documentation-only changes.

A repository-tree inventory found 92 test files. This is a file count, not a claim that 92 independent benchmark configurations ran. The CI result above is the execution evidence; the test names listed in the traceability matrix identify the relevant automated coverage.

## 2. Current capability register (audit snapshot)

| Capability | Current implementation | Evidence status | Boundary / decision |
|---|---|---|---|
| 2D pin-jointed truss, linear static | TypeScript dense direct kernel, SI domain model, reactions and residual checks | Verified for stated analytical/unit cases in the current test suite | Small-model path; dense 300-DOF ceiling; not a continuum or nonlinear solver |
| CST plane stress | 3-node constant-strain triangle; dense direct and experimental sparse PCG | Verified for patch, element, load-integration and selected MMS cases; solution-verified only for named MMS sequence | 2D small-strain linear elasticity; no sparse-direct CST backend; no nodal stress recovery claim |
| CST plane strain | Separate constitutive path, out-of-plane stress recovery, dense and experimental sparse PCG | Verified for stated patch and plane-strain MMS cases | Evidence is case-bounded; no near-incompressible mixed-pressure CST formulation |
| Standard Q4 plane stress | 4-node bilinear isoparametric element, full 2×2 integration, dense and sparse paths | Verified for stated element/patch/distortion and benchmark cases; solution-verified for named MMS/benchmark sequences | Standard full-integration Q4 can shear-lock in bending-dominated cases |
| Standard Q4 plane strain | Plane-strain constitutive path with element-averaged volumetric B-bar operator | Verified for stated affine/MMS and Lamé-cylinder cases; solution-verified for those named cases | B-bar is a targeted volumetric treatment, not a universal locking cure |
| Q4 EAS5 and Pian–Sumihara Q1/PS | Separate selectable formulations in dense and sparse Q4 paths | Experimental; selected element, patch and benchmark evidence exists | Keep opt-in; no universal locking-immunity or nonlinear/severe-distortion claim |
| Q4 sparse PCG | PCG with IC(0)-first automatic preconditioning and documented Jacobi fallback | Experimental; dense/sparse comparisons and selected production studies exist | Requires an admissible SPD reduced system; finite 10,000-DOF guard; not a general solver |
| Q4 sparse-direct Cholesky | Explicit experimental route with Natural, RCM and simple minimum-degree ordering | Experimental; selected solver comparison and ordering evidence exists | Not a general indefinite/nonsymmetric solver; simple minimum-degree is not production AMD |
| Q4 adaptivity | Refinement topology, transfer and adaptive solve/verification utilities | Implemented and verified for stated tests/studies | SPR/equilibrium-jump indicator is heuristic, not a certified error bound; no general DWR/equilibrated estimator |
| Q8 continuum kernel | Higher-order kernel and contract-backed Worker route | Experimental; patch/MMS/distortion and comparison evidence is case-bounded | No dedicated Q8 workspace; not a general production capability |
| Q9 comparison kernel | Selected MMS and 3×3/5×5 stiffness-quadrature sensitivity studies | Experimental research/benchmark kernel | Not a general Q9 solver or UI capability |
| Versioned solver contract v1 | Engine-neutral request/result envelopes, registry, capability matching, TypeScript adapters, provenance and shared raw post-processing | Interface and adapter behavior verified by automated tests | Current TypeScript continuum/truss adapters remain experimental; no second conforming engine |
| Project persistence | Versioned CESPROJ schemas, validation, local IndexedDB storage and import/export | Implemented and unit-tested for supported schema cases | Browser/device lifecycle, migration, backup/restore and offline acceptance remain incomplete |
| Reports and post-processing | Printable engineering reports, raw integration-point inspector, common continuum result projection, paths/contours | Implemented; raw post-processing contract has focused tests | No complete reproducibility manifest/package; display reductions must not be interpreted as recovered physical fields |
| Independent physical validation | No controlled experimental validation dataset identified in the audited register | Unsupported / not established | Do not describe analytical or code-to-code comparisons as physical validation |
| Second production engine | No Rust/WASM, C++ or external FEM backend integrated | Not implemented | Defer until baseline contract tests and matched benchmark protocol are established |
| General 3D, nonlinear, contact, modal/dynamic, buckling, fracture | Not implemented as qualified analysis families | Unsupported | Remain outside current intended-use scope |

The labels above follow the exact evidence distinctions in the V&V plan. “Verified” and “solution-verified” apply only to the named cases and quantities; no current row is promoted to “Validated for stated use” or “Qualified for intended use” by this audit.

## 3. Reconciled findings

### What is materially stronger than the original baseline

- CST and Q4 have separate element, global-solver, patch and manufactured-solution coverage.
- Plane stress and plane strain are represented as separate physical formulations and tested separately.
- Q4 has selected distorted-mesh, Cook membrane, Kirsch, Inglis, Lamé-cylinder and cantilever evidence.
- Solver selection is separated into engine selection and numerical algorithm selection; the versioned contract preserves provenance and rejects unsupported capability combinations.
- Raw integration-point data are exposed through a common post-processing projection without silently turning them into nodal stress.
- Q4 refinement and hanging-node constraint infrastructure have dedicated topology, transfer and solve tests.

### Material gaps that remain open

1. **Solver mathematical classification:** the central manager does not yet classify arbitrary assembled matrices as SPD, symmetric-indefinite or nonsymmetric, estimate conditioning, or provide general LDLᵀ/LU/MINRES/GMRES routes. PCG suitability remains bounded by the stated SPD assumptions and current safeguards.
2. **Sparse robustness and scale:** current sparse paths have explicit capacity limits and benchmark-specific behavior. No broad peak-memory/performance qualification or universal sparse-direct path exists.
3. **Independent validation:** analytical/MMS and within-repository formulation comparisons are not experimental validation. No approved experimental dataset and uncertainty record was identified.
4. **Second-engine evidence:** contract v1 is a useful boundary, but only the TypeScript implementation conforms today. A second backend and cross-engine regression suite do not yet exist.
5. **Product reproducibility:** printable reports and raw data exist, but the complete reproducibility manifest, exact input/mesh/output hashes and one-click evidence package are not complete.
6. **Qualification governance:** requirements and V&V plans exist, but a full capability qualification register and complete requirement-to-test traceability have not previously been consolidated.
7. **Q8/Q9 boundaries:** Q8 remains an experimental kernel without a dedicated workspace; Q9 results remain limited to the documented comparison kernel and quadrature studies.

## 4. Execution decision

The audit confirms that the next work should remain within Stage 0 governance and Stage 1 2D qualification. Do not start a new 3D/nonlinear family or integrate a second engine yet.

Completed in this increment:
- repository status reconciliation;
- initial requirement-to-test traceability matrix in `docs/civil-requirements-test-traceability.md`.

Next ordered item:
- create a capability qualification register with exact intended-use boundaries, evidence IDs, acceptance criteria, unresolved anomalies and promotion status.

The current green CI is evidence of code/build health for its commit. It is not a blanket engineering qualification.
