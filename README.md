# Civil Engineering Solver

A standalone, browser-first engineering analysis application. The Civil repository is independent of HAN; integration is deferred until the Civil core has a stable architecture and interface. Development is maintained on the single `main` branch.

## Implemented foundation

- React + TypeScript + Vite application shell, PWA manifest and versioned service-worker cache.
- Editable 2D pin-jointed truss workspace with multiple nodes, members, nodal loads and translational supports; solve requests use the versioned contract and the registered dense TypeScript truss adapter.
- Separate 2D continuum workspace with manual CST triangular connectivity and structured rectangular and simple concave-polygon mesh generators, isotropic material properties, prescribed displacements, nodal loads, constant edge tractions and constant element body-force densities.
- Linear isotropic CST formulations for plane stress and plane strain, with dense direct and experimental sparse Jacobi-PCG solver paths.
- Deterministic linear FEM solver manager for existing CST/Q4 kernels: dense direct up to a configurable threshold (300 DOFs by default), experimental sparse PCG above it, explicit backend override and visible selection diagnostics.
- Separate Q4 continuum workspace with global bilinear quadrilateral assembly, 2×2 Gauss integration, integration-point stress recovery, structured rectangular meshing and background-worker solution using dense direct or sparse PCG with shifted IC(0) preconditioning by default and optional experimental sparse-direct Cholesky (Natural, RCM or simple minimum-degree heuristic; 2,000 MPC-reduced free-DOF cap).
- Experimental Q8 2D continuum kernel and dedicated Q8 workspace, with a contract-backed Worker route for plane stress/plane strain, 3×3 or 5×5 integration and sparse Cholesky; the workspace is experimental and not a general arbitrary-geometry Q8 mesher.
- Q4 adaptive-refinement utilities with Dörfler marking, red refinement, 2:1 closure, data transfer and hanging-node MPC; its `q4-zz-spr-residual-v2` indicator combines SPR recovery with element-equilibrium, interior/material-interface traction-jump and Neumann-boundary residuals; it remains heuristic, not a certified error bound.
- Experimental Rust/WASM Q4 engine for plane-stress standard Q4 and plane-strain B-bar, with sparse LLT by default and explicit sparse LU; its adapter is registered in the common Solver Registry at lower priority and remains experimental/opt-in, not production-qualified.
- Truss, CST, Q4 and Q8 solve requests dispatched to a dedicated Web Worker through the versioned Solver Contract and common Solver Registry.
- A capability gate in each solver workspace shows model-scope maturity separately from engine maturity; experimental engines and experimental model formulations require explicit user opt-in. The Registry independently enforces this opt-in before dispatch.
- Continuum result contours for nodal displacement and element-constant strain/stress; in-plane principal stresses and von Mises stress.
- Plane-strain out-of-plane normal stress recovery and its contribution to 3D von Mises stress.
- Automatically scaled deformed mesh visualization, CST triangle and Q4 Jacobian/geometry quality diagnostics, and equilibrium/residual checks.
- Reproducible CST plate-with-circular-hole benchmark and a dedicated Q4 annular mesh benchmark against the independent Kirsch analytical stress field, including multi-resolution sampling diagnostics.
- Q4 cantilever bending diagnostic with a Timoshenko beam approximation, plus a separate Q4 circular-hole/Kirsch analytical comparison over multiple mesh resolutions.
- Versioned CESPROJ project files: truss schema v1, CST plane-stress schema v2, CST plane-strain schema v3 and Q4 schema v4 (plane stress or plane strain).
- Local IndexedDB persistence, saved-project reopening, validated import/export and explicit 20 MB import limit.
- Printable engineering reports for solved truss and continuum models; browser print dialog can produce a PDF.
- Analytical/unit tests for truss, CST patch behavior, plane strain, body-force/edge-traction integration, sparse/dense agreement, mesh quality, distorted multi-element Q4 analytical patch verification, CST and Q4 quadratic manufactured-solution L2 convergence, Cook membrane Q4 convergence, Q4 body/edge load integration, Q4 cantilever and Kirsch benchmarks, concave polygon triangulation/refinement and project validation.

## Current engineering scope and limitations

The current analysis contract is limited to linear-static 2D models: pin-jointed truss, CST, Q4 and an experimental Q8 continuum kernel. CST and Q4 have dedicated workspaces; Q8 also has a dedicated experimental workspace and contract-backed route. Each continuum node has two translational degrees of freedom. CST strain/stress are constant within each triangle; Q4 and Q8 retain integration-point states. Q4 EAS5 and Pian–Sumihara are experimental alternative formulations. Rust/WASM provides a registered but experimental Q4 path with standard plane stress and B-bar plane strain; Registry selection requires explicit opt-in.

The TypeScript dense CST/Q4 paths are capped at 300 global DOFs. Sparse CST uses Jacobi-PCG up to 10,000 DOFs; sparse Q4 uses PCG up to 10,000 DOFs and an optional sparse-direct Cholesky path capped at 2,000 MPC-reduced free DOFs. Q4 PCG uses IC(0) by default with controlled diagonal-shift retries and explicit diagnostics; Jacobi remains selectable. Q8 uses sparse Cholesky with a default 4,000-DOF guard. The isolated Rust Q4 bridge has a 384 MiB conservative preflight working-set ceiling and a 512 MiB WASM linear-memory maximum; explicit LU is opt-in. PCG and Cholesky require an admissible SPD reduced system; they are not general indefinite/nonsymmetric solvers. These are software guards, not guarantees of performance on every device. The current TypeScript truss/continuum and Rust Q4 adapters declare experimental status. Their workspace gates require explicit opt-in, and the Registry blocks experimental engines or experimental model capabilities unless that opt-in is supplied. Rust is registered as experimental, not production-qualified.

The plate-with-hole benchmark compares sampled finite-element hoop stress against the infinite-plate Kirsch analytical field at common physical sampling locations. The finite square domain, prescribed far-field displacement, polygonal hole boundary and CST discretization introduce differences from the ideal analytical problem. The study is a diagnostic verification aid, not a proof of general convergence or equivalence to ANSYS/Abaqus. No independent commercial-solver comparison is claimed.

The CST workspace supports simple convex/concave polygon boundaries with ear-clipping triangulation and conforming uniform midpoint refinement; holes, multiple regions, curved CAD boundaries and local mesh-size fields are not supported. General Q4 workspace meshing remains limited to structured axis-aligned rectangles; the annular circular-hole mesh is a dedicated benchmark, not an interactive arbitrary-geometry mesher. Q4 adaptive refinement exists as a bounded utility, but its estimator is heuristic and not a certified error bound. Q8 has a dedicated experimental workspace; broader distorted-mesh, geometry, solver and post-processing qualification remains open. No mixed CST/Q4 mesh, general CAD/BIM import, axisymmetric or 3D formulation, beam/frame/plate/shell family, modal/dynamic analysis, buckling, nonlinear material/geometric analysis, contact, fracture, thermal/coupled physics or certified design-code checks are implemented. Civil has no general physical/experimental validation campaign or qualified safety-critical intended use; it must not be used as the sole basis for engineering decisions.

## PWA, storage and device behavior

- The service worker precaches the production application shell and hashed build assets, then uses network-first navigation with cached offline fallback.
- IndexedDB stores structured project documents locally in the browser. It is not a cloud backup and browser storage can be evicted.
- Export each important project as a `.cesproj` backup. Import validates schema, units, references and file size.
- The service worker is registered only in production builds. Local development does not exercise the production offline cache.
- iOS may suspend background work and may reclaim browser-origin storage. The PWA does not promise unrestricted background computation or permanent storage.
- Print-to-PDF uses the browser/operating-system print workflow. Pagination and PDF availability vary by platform; inspect reports before distribution.

## CI observability integration

A secure, read-only CircleCI MCP bridge for ChatGPT is documented in [CircleCI MCP bridge setup](docs/circleci-chatgpt-mcp-bridge.md). CircleCI authorization uses OAuth 2.0 DCR with PKCE and an explicit Read scope; the bridge exposes pipeline, workflow, job and artifact inspection only. Credentials belong in Vercel encrypted environment variables, never in the repository.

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
- Plane-strain CST continuum: CESPROJ schema v3.
- Q4 continuum (plane stress or plane strain): CESPROJ schema v4.
- All project documents declare SI units.
- Earlier truss v1 and plane-stress v2 files remain supported.
- IndexedDB projects can be listed and reopened in the matching workspace.
- Export is recommended as an independent backup.

## Current project status

The single source of truth for the current implementation state, executed evidence, qualification boundaries and prioritized next work is the [Civil Master Status & Execution Register (FA)](docs/civil-master-status-and-execution-register-fa.md). It is maintained alongside the governing roadmap and V&V documents; it does not replace their technical detail.

## Governing scientific and development documents

The long-term product objective and execution policy are governed by these documents, adopted on 2026-11-30:

- [Scientific & Engineering Requirements](docs/civil-scientific-engineering-requirements.md)
- [Verification, Validation & Qualification Plan](docs/civil-verification-validation-qualification-plan.md)
- [Q4 Research-to-Execution Verification Register](docs/q4-research-to-execution-verification-register.md)
- [Q8 Distorted-Mesh Research & Verification Plan](docs/q8-distorted-mesh-research-and-verification-plan.md)
- [Master Development Roadmap](docs/civil-master-development-roadmap.md)
- [Current Solver Capability Matrix (2026-12-07)](docs/civil-capability-matrix-fa.md)
- [Solver Scope, Engine Selection & Adaptive Error Policy](docs/civil-solver-scope-and-adaptivity-policy-fa.md)

These documents define the target, evidence rules, capability status vocabulary, second-engine strategy, local-first architecture and staged acceptance gates. Future development must follow them; existing implementation status and limitations remain governed by the current evidence in the repository.

## Engineering principles

1. Separate model, analysis definition, numerical formulation, solver and post-processing.
2. Keep units explicit; solver quantities use SI internally.
3. Document assumptions and limitations next to each capability.
4. Add element formulations only with analytical tests, verification cases and documented theory.
5. A small residual is a numerical check, not proof of physical model validity.
6. Keep one primary development branch: `main`.

See [Numerical method and verification policy](docs/numerical-method-and-verification.md).
