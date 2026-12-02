# Rust/WASM Q4 prototype — P3 global sparse solve

This crate is an isolated experimental numerical kernel. It is not registered as a production solver and does not replace the TypeScript engine.

The consolidated remediation and qualification status is tracked in [`docs/rust-wasm-remediation-and-qualification-register-fa.md`](../../docs/rust-wasm-remediation-and-qualification-register-fa.md), with the detailed engineering audit in [`docs/rust-q4-wasm-verification-audit-fa.md`](../../docs/rust-q4-wasm-verification-audit-fa.md).

## Implemented gates

- **P0:** native sparse LLT smoke, wasm32 release build and no-Rayon feature check.
- **P0b:** wasm-bindgen Node wrapper executed in a separate Node Worker. The smoke checks the sparse 2×2 LLT probe and calls the exported contract-v1 Q4 JSON adapter on a one-element affine tension case; it verifies nodal displacements, Gauss-point stresses and the result envelope.
- **P0c browser smoke passed:** `src/fem/rust-q4-wasm.ts` creates a dedicated module Worker, validates response envelopes, applies a timeout and exposes an explicit disposal hook. A real Chromium run loaded the browser-target module from `public/wasm/rust-q4/` and completed the affine Q4 contract solve; see workflow run 46843741371. The browser smoke was re-run with the body/edge load implementation in workflow run 46844715748. Production preview/deployed CSP and non-root base-path qualification remain open.
- **P1:** independent four-node bilinear Q4 plane-stress element stiffness kernel: shape functions, natural derivatives, physical gradients, full-domain positive-Jacobian validation (all four reference corners plus the four 2×2 Gauss points) and 2×2 Gauss integration. The same geometry gate is shared by plane-stress and plane-strain B-bar element/global paths. A regression explicitly uses a Q4 whose four Gauss-point determinants are positive while one corner determinant is negative; both global formulations reject it.
- **P2:** one-element affine displacement patch with constant Gauss-point strain/stress and consistent nodal internal forces.
- **P3:** `solve_q4_plane_stress_global` assembles multiple Q4 elements into a sparse global matrix, eliminates prescribed displacement DOFs, solves the reduced SPD system with faer LLT, and returns nodal displacements, support reactions, residual, strain energy, force/moment balance and per-element four-point Gauss stress/strain/energy records. A two-element/six-node affine patch with nonzero prescribed displacements passes. Constant body-force density is integrated with 2×2 Gauss quadrature; constant edge traction uses consistent two-node loads on all four Q4 edges. Resultant force and moment checks pass for both load families.
- **P5:** Rust quadratic plane-stress MMS passes on 2/4/8/16 divisions with L2 order 2.00000000000163. The plane-stress fixture is compared pointwise against the matching TypeScript standard-Q4 MMS. A separate native plane-strain B-bar MMS also reaches L2 order 2; its error magnitudes are not equated to TypeScript standard Q4 because the formulations differ. CI compares the convergence rates and monotone error reduction instead.
- **B-bar near-incompressibility study:** a divergence-free quadratic manufactured solution is exercised on smoothly distorted meshes at Poisson ratios 0.30, 0.45, 0.49 and 0.499, over 2/4/8/16 divisions. The study records displacement, Gauss-point strain/stress and strain-energy errors, observed L2 order, solver residual and force/moment imbalance. This is verification evidence for the stated mesh family, not a universal proof against volumetric locking.
- **P4 — contract-v1 adapter:** `solve_q4_contract` accepts a JSON `SolverRequest` envelope and returns a JSON `SolverResultEnvelope`. It supports standard plane-stress Q4 and plane-strain Q4 with B-bar (explicit `elementFormulation: "bbar"`); the response echoes the resolved formulation. It maps SI nodes/materials/elements, nodal loads, constant edge tractions, constant body forces and prescribed nodal displacements, filters requested quantities and reports sparse-LLT diagnostics. Native tests cover nonzero body/edge loads, duplicate quantity rejection and TypeScript-aligned tolerance bounds; Node/Chromium Worker smokes exercise both formulations.

## Current limitations

- The contract-v1/browser engine exposes standard 2D plane stress and experimental plane-strain B-bar. Plane-strain requests must explicitly set `elementFormulation: "bbar"`; the result echoes `elementFormulation: "bbar"`. Standard displacement-based plane-strain Q4 is not implemented, and B-bar results are not numerically interchangeable with standard fully integrated Q4 plane strain. No EAS5, Pian–Sumihara, Q8/Q9 or other element families are exposed by this Rust contract.
- Supports nodal loads, constant global edge-traction vectors on exterior straight Q4 edges, and constant global body-force density integrated with 2×2 Gauss quadrature. Interior-edge traction is rejected because paired interface/contact mechanics are not implemented. Edge pressure (normal pressure with an explicit sign convention) and spatially varying loads are not implemented.
- Contract-v1 adapter is intentionally bounded: standard plane-stress Q4 or explicitly selected plane-strain B-bar only. Standard plane-strain Q4 and non-standard Q4 families/formulations are rejected. Constant body forces and edge tractions are supported; edge pressure and solver ordering overrides are not implemented. Only automatic/sparse-direct preferences are accepted.
- `maxMemoryBytes` is enforced as a conservative preflight estimate of the solver working set (dense upper-triangle allowance for sparse LLT fill, assembly buffers and result/work arrays). The estimate is reported as `estimatedMemoryBytes`; the TypeScript bridge independently recomputes the versioned estimate and rejects a completed response if the value differs or exceeds the request budget. The engine rejects estimated working sets above 384 MiB, leaving headroom under the compiled 512 MiB WebAssembly linear-memory maximum. The fixed WASM maximum is parsed and asserted in CI and by the local browser build script. These controls do not measure process RSS or impose an OS-level cap on the browser tab.
- `maxRuntimeMs` is enforced by the browser bridge as a wall-clock deadline: the active Worker is terminated when the budget expires. The bridge serializes solves, so a timeout cannot terminate another queued request. The queue is bounded to one active solve plus two waiting solves; additional submissions fail immediately with a backpressure error instead of retaining unbounded model snapshots. Queue wait time is not charged to `maxRuntimeMs`; the timer includes WASM initialization/dispatch overhead after a request reaches the head of the queue. Rust also rejects a result if its measured solve time exceeds the requested budget. There is no cooperative cancellation inside the faer factorization; the external Worker termination is the hard stop.
- Actual WASM linear-memory/JS-heap measurement, production-preview/deployed CSP and non-root base-path qualification remain open.
- No arbitrary MPC/hanging-node constraints, contact, nonlinear response, modal/dynamic analysis or 3D.
- The sparse LLT path requires an SPD reduced stiffness matrix. Underconstrained/non-SPD systems fail explicitly; there is no silent dense fallback or TypeScript retry.
- Keep this crate experimental until production-preview CSP/base-path checks, resource qualification, B-bar mode/rank verification and contract conformance pass. The plane-stress MMS is pointwise cross-engine checked; the B-bar plane-strain study is currently convergence-rate checked only.

## Local reproduction

From the repository root:

```sh
npm run build:rust-q4-wasm

# Or run the equivalent native/WASM tests and Node Worker smoke:
cargo test --locked --manifest-path rust/wasm-q4-prototype/Cargo.toml
rustup target add wasm32-unknown-unknown
cargo build --locked --release --manifest-path rust/wasm-q4-prototype/Cargo.toml --target wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
wasm-bindgen --target nodejs --out-dir rust/wasm-q4-prototype/pkg rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm
printf '{"type":"commonjs"}\n' > rust/wasm-q4-prototype/pkg/package.json
node rust/wasm-q4-prototype/run-worker-smoke.cjs
```

The repository pins Rust `1.100.1` and the `wasm32-unknown-unknown` target in the root `rust-toolchain.toml`. The crate's `Cargo.lock` is the authoritative transitive dependency snapshot; use `cargo test --locked` and `cargo build --locked` for reproduction. The local browser build script refuses to run without the committed lockfile and never regenerates it. The workflow requires the committed lockfile to be tracked and uses read-only repository permissions; all CI and local builds consume it with `--locked` and never regenerate it. The browser build script requires wasm-bindgen 0.2.130 and emits the web-target ES module plus adjacent WASM file into `public/wasm/rust-q4/`. The GitHub Actions workflow uses the official pinned wasm-bindgen release asset, verifies its SHA-256 checksum, generates both Node and browser bindings, and retains the lockfile, WASM binaries and binding glue as a 30-day artifact. A second job installs Playwright 1.65.1 and runs the contract adapter in a real Chromium module Worker.
