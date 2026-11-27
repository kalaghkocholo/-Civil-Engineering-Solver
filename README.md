# Civil Engineering Solver

A standalone, browser-first engineering analysis platform. This repository is independent of HAN; integration is deferred until the Civil core has a stable architecture and interface.

## Current foundation

- React + TypeScript + Vite application shell
- Editable 2D truss workspace with multiple nodes, members, nodal loads and translational supports
- Canonical engineering-domain types separated from numerical algorithms (`src/domain/model.ts`)
- Linear-elastic 2D truss stiffness solver with SI internal units
- Separate 2D plane-stress continuum workspace with editable nodes, CST triangular connectivity, isotropic materials, nodal forces, constant global edge tractions, element body-force densities and prescribed-displacement supports
- Experimental plane-stress CST kernel with three-node triangular elements and element stress/strain recovery
- Continuum result explorer with displacement/stress/strain contour fields, in-plane principal stresses and automatically scaled deformed mesh
- Piecewise-linear nodal displacement iso-bands and element-constant CST stress/strain contour rendering
- Reproducible finite plate-with-circular-hole mesh generator, Kirsch analytical reference/evaluation, three-resolution comparison, and sparse-PCG benchmark path
- Dense direct and sparse Jacobi-PCG solver selection in the continuum workspace\n- Consistent constant-traction loading on selected CST element edges\n- Constant element body-force density with thickness/area integration
- FEM analyses and Kirsch studies dispatched to a dedicated Web Worker
- CST mesh quality diagnostics: normalized quality, minimum angle, aspect ratio and poor-element count
- Versioned CESPROJ v2 continuum documents; existing truss schema v1 remains readable and writable
- CST constant-strain patch test, element stiffness symmetry and rigid-body-mode checks
- Displacement, axial force, member stress and support reactions for each modeled node/member
- Free-DOF residual and global force-balance residual checks
- Model input validation and singular/ill-conditioned system detection
- Versioned `.cesproj` project documents (truss v1 and continuum v2)
- Local project persistence through IndexedDB
- Project import/export
- Printable engineering reports for solved truss and plane-stress models; use the browser print dialog to save as PDF
- Automated analytical and schema validation tests
- PWA manifest and service-worker foundation

## Important scope limitation

The current numerical kernel and editor support small 2D pin-jointed truss models. The UI can define multiple nodes, members, nodal loads and translational supports; the dense direct solver is capped at 300 DOFs. This is not yet a general-purpose continuum FEM package and is not validated for safety-critical design.

The CST plane-stress kernel is now connected to a separate continuum editor and CESPROJ v2 import/export/local persistence. The editor supports manual triangular connectivity and nonzero prescribed UX/UY boundary values and constant global edge tractions; automatic general-purpose mesh generation and nodal stress recovery for discontinuous CST stress fields are not implemented. A sparse Jacobi-PCG backend can be selected in the continuum solver controls and is also used by the refined plate-hole benchmark. Dense and sparse FEM work runs in a dedicated Web Worker. The sparse backend is experimental and is not yet a general-purpose production solver. Displacement contours are interpolated from nodal displacement values; CST stress and strain remain element-constant and are not averaged across nodes. A finite square plate with a circular hole can now be generated and solved from the continuum workspace; the first-ring element hoop stress is compared with the Kirsch infinite-plate solution at the same element centroid. This benchmark harness is diagnostic only; it does not yet establish mesh convergence or independent commercial-solver agreement. The current continuum workspace remains experimental and is not validated for safety-critical design. Plane strain, higher-order elements, general-purpose automatic meshing, advanced sparse preconditioners/direct solvers, modal/dynamic analysis, nonlinear materials, contact and 3D solid mechanics remain future capabilities, gated by formulation-specific verification and benchmark testing.

## Development

```bash
npm install
npm run dev
npm run check
```

Node.js 20 or newer is required.

## Project data

- Browser-local persistence uses IndexedDB; it is not a cloud backup.
- Export a `.cesproj` file to keep an independent backup.
- The file format carries a schema version and SI unit declaration.
- Import rejects unsupported schema versions and analysis definitions.
- The truss workspace reads and writes schema v1. The continuum workspace reads and writes schema v2. Both formats declare SI units and are validated on import/export; use the matching workspace for each analysis family. Saved projects can be listed and reopened from IndexedDB in their matching workspace. Dense continuum solving is capped at 300 DOFs; the experimental sparse PCG path has a 10,000-DOF software guard.

## Engineering principles

1. Separate model, analysis definition, solver and post-processing.
2. Keep units explicit; solver quantities use SI.
3. Document assumptions and limitations next to numerical capabilities.
4. Add element formulations only with analytical benchmarks, regression tests and documented theory.
5. A small residual is a numerical check, not proof of physical model validity.
6. Keep one primary development branch: `main`.

See [Numerical method and verification policy](docs/numerical-method-and-verification.md).
