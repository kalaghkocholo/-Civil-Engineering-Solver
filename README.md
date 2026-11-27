# Civil Engineering Solver

A standalone, browser-first engineering analysis application. The Civil repository is independent of HAN; integration is deferred until the Civil core has a stable architecture and interface. Development is maintained on the single `main` branch.

## Implemented foundation

- React + TypeScript + Vite application shell, PWA manifest and versioned service-worker cache.
- Editable 2D pin-jointed truss workspace with multiple nodes, members, nodal loads, translational supports and a dense direct solver.
- Separate 2D continuum workspace with manual CST triangular connectivity and a structured rectangular mesh generator, isotropic material properties, prescribed displacements, nodal loads, constant edge tractions and constant element body-force densities.
- Linear isotropic CST formulations for plane stress and plane strain, with dense direct and experimental sparse Jacobi-PCG solver paths.
- Experimental local Q4 bilinear quadrilateral element kernel with 2×2 Gauss integration and integration-point stress recovery; not yet connected to global analysis.
- FEM calculations and the plate-hole benchmark dispatched to a dedicated Web Worker.
- Continuum result contours for nodal displacement and element-constant strain/stress; in-plane principal stresses and von Mises stress.
- Plane-strain out-of-plane normal stress recovery and its contribution to 3D von Mises stress.
- Automatically scaled deformed mesh visualization, mesh-quality diagnostics and equilibrium/residual checks.
- Reproducible finite plate-with-circular-hole benchmark, Kirsch analytical reference and multi-resolution sampled-ring error study.
- Versioned CESPROJ project files: truss schema v1, plane-stress schema v2 and plane-strain schema v3.
- Local IndexedDB persistence, saved-project reopening, validated import/export and explicit 20 MB import limit.
- Printable engineering reports for solved truss and continuum models; browser print dialog can produce a PDF.
- Analytical/unit tests for truss, CST patch behavior, plane strain, body-force/edge-traction integration, sparse/dense agreement, mesh quality and project validation.

## Current engineering scope and limitations

The continuum editor currently supports first-order three-node constant-strain triangles (CST) in 2D plane stress and plane strain. Each node has two translational degrees of freedom. CST strain and stress are constant within each element; no nodal stress extrapolation or averaging is performed. Displacement contours are linearly interpolated from nodal solver values.

The dense continuum solver is capped at 300 global DOFs. The sparse Jacobi-preconditioned conjugate-gradient path has a 10,000-DOF software guard. PCG is an experimental SPD iterative solver, not a general-purpose production sparse solver; its convergence and suitability depend on conditioning and mesh quality. These limits are protective software bounds, not performance guarantees.

The plate-with-hole benchmark compares sampled finite-element hoop stress against the infinite-plate Kirsch analytical field at common physical sampling locations. The finite square domain, prescribed far-field displacement, polygonal hole boundary and CST discretization introduce differences from the ideal analytical problem. The study is a diagnostic verification aid, not a proof of general convergence or equivalence to ANSYS/Abaqus. No independent commercial-solver comparison is claimed.

The current application provides a structured axis-aligned rectangular CST mesh generator, but not general-purpose automatic meshing for arbitrary geometry or holes. Q4 or higher-order elements, axisymmetric or 3D formulations, modal/dynamic analysis, buckling, nonlinear material/geometric analysis, contact, fracture, adaptive refinement or certified design-code checks. It is not validated for safety-critical design and must not be used as the sole basis for engineering decisions.

## PWA, storage and device behavior

- The service worker precaches the production application shell and hashed build assets, then uses network-first navigation with cached offline fallback.
- IndexedDB stores structured project documents locally in the browser. It is not a cloud backup and browser storage can be evicted.
- Export each important project as a `.cesproj` backup. Import validates schema, units, references and file size.
- The service worker is registered only in production builds. Local development does not exercise the production offline cache.
- iOS may suspend background work and may reclaim browser-origin storage. The PWA does not promise unrestricted background computation or permanent storage.
- Print-to-PDF uses the browser/operating-system print workflow. Pagination and PDF availability vary by platform; inspect reports before distribution.

## Development

```bash
npm install
npm run dev
npm run check
```

Node.js 20 or newer is required.

## Project data

- Truss workspace: CESPROJ schema v1.
- Plane-stress continuum: CESPROJ schema v2.
- Plane-strain continuum: CESPROJ schema v3.
- All project documents declare SI units.
- Earlier truss v1 and plane-stress v2 files remain supported.
- IndexedDB projects can be listed and reopened in the matching workspace.
- Export is recommended as an independent backup.

## Engineering principles

1. Separate model, analysis definition, numerical formulation, solver and post-processing.
2. Keep units explicit; solver quantities use SI internally.
3. Document assumptions and limitations next to each capability.
4. Add element formulations only with analytical tests, verification cases and documented theory.
5. A small residual is a numerical check, not proof of physical model validity.
6. Keep one primary development branch: `main`.

See [Numerical method and verification policy](docs/numerical-method-and-verification.md).
