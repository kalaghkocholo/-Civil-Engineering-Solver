# Civil Engineering Solver

A standalone, browser-first engineering analysis platform. This repository is independent of HAN; integration is deferred until the Civil core has a stable architecture and interface.

## Current foundation

- React + TypeScript + Vite application shell
- Editable two-node axial-bar benchmark workspace
- Canonical engineering-domain types separated from numerical algorithms (`src/domain/model.ts`)
- Linear-elastic 2D truss stiffness solver with SI internal units
- Displacement, axial force, member stress and support reactions
- Free-DOF residual and global force-balance residual checks
- Model input validation and singular/ill-conditioned system detection
- Versioned `.cesproj` project document (schema v1)
- Local project persistence through IndexedDB
- Project import/export
- Automated analytical and schema validation tests
- PWA manifest and service-worker foundation

## Important scope limitation

The current numerical kernel solves small 2D pin-jointed truss models only. The UI currently exposes a single axial-bar benchmark, not a general-purpose model editor. It is not yet a general FEM package and is not validated for safety-critical design.

Plane stress/strain, continuum elements, meshing, sparse solvers, modal/dynamic analysis, nonlinear materials, contact and 3D solid mechanics are future capabilities. They will be enabled only after formulation-specific verification and benchmark testing.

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
- Current UI import is limited to the two-node horizontal axial-bar benchmark.

## Engineering principles

1. Separate model, analysis definition, solver and post-processing.
2. Keep units explicit; solver quantities use SI.
3. Document assumptions and limitations next to numerical capabilities.
4. Add element formulations only with analytical benchmarks, regression tests and documented theory.
5. A small residual is a numerical check, not proof of physical model validity.
6. Keep one primary development branch: `main`.

See [Numerical method and verification policy](docs/numerical-method-and-verification.md).
