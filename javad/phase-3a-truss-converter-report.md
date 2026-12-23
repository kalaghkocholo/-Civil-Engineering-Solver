# Phase 3A — Truss Converter Readiness Report

## Repository state

- Branch: `main`
- HEAD: `b09be1a7e15f5788b3662d09e26a49478716fb50`
- Initial worktree already contained changes and untracked files from prior work, including Phase 2B/2C engineering sources and reports. They were preserved.
- No source file was modified for Phase 3A. No converter or tests were added because the required readiness gate did not pass.

## Readiness decision: blocked

The following required facts are not all represented and enforced losslessly in the current canonical model. Therefore no partial or best-effort converter is safe.

| Requirement | Finding |
| --- | --- |
| Ordered two-endpoint connectivity | Represented by ordered `pointIds` and the registered `truss-member-2d` two-node geometry semantic. |
| Stable node and member IDs | Represented by point and geometry IDs and checked for duplicates by canonical validation. |
| Young's modulus with pressure dimension | The isotropic linear elastic validator requires positive pressure-valued `E`. It does not bind a particular canonical material to a Truss member beyond the optional material reference, so converter mapping also needs an unambiguous per-member material relationship. |
| Cross-sectional area per member in m² | Not guaranteed. Geometry has optional quantity `attributes`, but the semantic validator does not require an `area` attribute or require its dimension to be `area`. Missing or differently named area could currently validate. |
| Exact nodal forces in N and resolved global directions | A point-targeted force quantity and explicit direction can represent a force, and a frame chain can resolve positions. However the shared model has no vector-to-global resolver; only point coordinate resolution exists. Unit conversion and rotation can be computed, but a validated canonical load schema does not require a single scalar magnitude or guarantee the force record carries no other unrepresentable fields. |
| Exact zero/free translational restraints | `constraints` can describe point-targeted DOFs and prescribed values, but validation does not enforce that `dofs` agree with keys in `values`, and `fixed` does not enforce zero values. The canonical contract therefore does not establish the exact zero/free semantics needed by `NodalSupport2D` booleans. |
| Resolved global 2D coordinates in metres | Point coordinates and frame origins are bare numbers. Coordinate frames have no length-unit field, so validation cannot prove that a resolved coordinate is in metres. The solver envelope declares SI units, but that does not supply or validate the source unit. |
| Explicit linear-static identity | Truss capability/formulation can identify `truss-2d` and `linear-static`; this is representable. |
| Required numerical solver and request controls | Not represented in the engineering model. Capability declarations list possible numerical solvers, but analysis does not select one. Canonical analysis parameters are quantities, while `SolverRequest` requires non-empty quantities of interest, tolerances, and `resourceLimits.maxDof` (with optional runtime and memory limits). The model has no fields that losslessly provide those controls. Defaults would be assumptions and are disallowed by the gate. |

Relevant existing contract facts: `Truss2DModel` uses node coordinates in metres, member `E` in Pa and `A` in m², loads as `fx`/`fy` in N, and support flags `ux`/`uy`. The solver request requires tolerances, quantities, and a DOF limit. The TypeScript Truss adapter is explicitly experimental and uses the existing `dense-direct` kernel; this report does not alter its status or behavior.

## Required canonical model changes before retry

1. Add a typed Truss-member semantic contract that requires exactly one positive area quantity with area dimension and a deterministic material reference whose registered constitutive model supplies positive pressure-valued Young's modulus.
2. Add explicit coordinate length units (or make coordinates dimensioned quantities) and validate frame origins/transform units so conversion to metres is proven.
3. Add validated global vector resolution for action directions, with load schemas that specify exact scalar/vector quantities and reject unrepresentable extras.
4. Define a lossless support semantic contract: only zero prescribed translation constraints map to restrained DOFs; omitted translation DOFs mean free; reject mismatched DOF/value keys and all unsupported constraint forms.
5. Add explicit typed analysis/request controls for numerical solver selection, quantities of interest, tolerances, and required resource limits, or revise the readiness requirement to authorize those inputs at conversion time. Do not supply defaults implicitly.

After those changes, rerun the gate against the actual `validateSolverRequest` implementation and require adversarial tests before adding a converter.

## Verification and files

- No tests were run because implementation stopped at the required readiness gate.
- No source files were changed.
- Created `javad/phase-3a-truss-converter-report.md` only.
- No commit, push, merge, deployment, branch switch, reset, clean, stash, deletion, solver-contract change, or project-format change occurred.

## Final Git status

Branch and HEAD remain `main` / `b09be1a7e15f5788b3662d09e26a49478716fb50`. All pre-existing modifications and untracked files remain. The only new Phase 3A path is this report.
