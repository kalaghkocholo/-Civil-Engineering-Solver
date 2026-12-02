# Rust/WASM Q4 prototype — P3 global sparse solve

This crate is an isolated experimental numerical kernel. It is not registered as a production solver and does not replace the TypeScript engine.

## Implemented gates

- **P0:** native sparse LLT smoke, wasm32 release build and no-Rayon feature check.
- **P0b:** wasm-bindgen Node wrapper executed in a separate Node Worker. This currently tests only the exported sparse 2×2 probe, not the global Q4 solve.
- **P1:** independent four-node bilinear Q4 plane-stress element stiffness kernel: shape functions, natural derivatives, physical gradients, positive-Jacobian validation and 2×2 Gauss integration. Tests cover nodal interpolation, partition/derivative identities, symmetry, positive energy, three rigid-body modes, analytic stiffness-row reference and invalid geometry/material rejection.
- **P2:** one-element affine displacement patch with constant Gauss-point strain/stress and consistent nodal internal forces.
- **P3:** `solve_q4_plane_stress_global` assembles multiple Q4 elements into a sparse global matrix, eliminates prescribed displacement DOFs, solves the reduced SPD system with faer LLT, and returns nodal displacements, support reactions, residual, strain energy and force/moment balance. A two-element/six-node affine patch with nonzero prescribed displacements passes.

## Current limitations

- Standard 2D plane stress only; no plane strain, EAS5, Pian–Sumihara, B-bar, Q8/Q9 or other element families.
- Nodal loads and prescribed nodal displacements only. Body-force and edge-traction integration are not implemented.
- No Gauss-point stress/strain recovery from the global solution yet.
- No contract-v1 JSON request/result adapter; the global solve is a pure Rust API and is not exported through wasm-bindgen.
- Node Worker smoke calls only the sparse LLT probe. Actual browser Worker integration, cancellation and app bundling are still open.
- No arbitrary MPC/hanging-node constraints, contact, nonlinear response, modal/dynamic analysis or 3D.
- The sparse LLT path requires an SPD reduced stiffness matrix. Underconstrained/non-SPD systems fail explicitly; there is no silent dense fallback or TypeScript retry.
- Keep this crate experimental until global MMS, TypeScript cross-engine comparison, resource qualification and contract conformance pass.

## Local reproduction

From the repository root:

```sh
cargo generate-lockfile --manifest-path rust/wasm-q4-prototype/Cargo.toml
cargo test --locked --manifest-path rust/wasm-q4-prototype/Cargo.toml
rustup target add wasm32-unknown-unknown
cargo build --locked --release --manifest-path rust/wasm-q4-prototype/Cargo.toml --target wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
wasm-bindgen --target nodejs --out-dir rust/wasm-q4-prototype/pkg rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm
printf '{"type":"commonjs"}\n' > rust/wasm-q4-prototype/pkg/package.json
node rust/wasm-q4-prototype/run-worker-smoke.cjs
```

The GitHub Actions workflow uses the official pinned wasm-bindgen release asset and verifies its SHA-256 checksum. It retains the generated Cargo.lock, WASM binary and Node binding glue as a 30-day artifact.
