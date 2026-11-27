# Civil Engineering Solver

Standalone browser-first structural analysis platform. Independent from HAN; integration is deferred.

## Foundation v0.1
- React + TypeScript + Vite application
- Typed 2D structural model
- Deterministic linear-elastic 2D truss stiffness solver
- SI base units, support constraints, reactions and free-DOF residual
- Analytical axial-bar benchmark test

This initial kernel is deliberately limited to 2D truss elements. It is not yet a general-purpose FEM package. Continuum elements, meshing, plane stress/strain, modal and dynamic analysis will be added only with verification benchmarks and regression tests.

## Run
`npm install` · `npm run dev` · `npm run check`

Engineering principles: explicit assumptions and units; separation of model/solver/results; no unsupported claims of accuracy; one primary branch (`main`).