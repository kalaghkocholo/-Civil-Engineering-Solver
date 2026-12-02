# Rust/WASM Q4 prototype — P1 element verification

This directory contains an isolated feasibility spike only. It is not registered in the Civil production solver registry.

## Implemented scope

- **P0 sparse-solver/WASM build probe:** faer 0.24.4 solves a 2×2 sparse SPD system using LLᵀ; the crate exposes a wasm-bindgen smoke endpoint. Default faer features are disabled and the Rayon feature is excluded.
- **P1 Q4 element kernel:** independent four-node bilinear shape functions, natural derivatives, physical gradients/Jacobian validation and 2×2 Gauss integration of the plane-stress 8×8 element stiffness matrix.
- Native tests check shape-function partition of unity, derivative sums, Jacobian mapping identities, stiffness symmetry, positive strain energy, an affine displacement patch with constant stress and closed-form nodal reactions, equilibrium, invalid/folded geometry and material-parameter rejection.

## Local reproduction

From the repository root:

    rustup target add wasm32-unknown-unknown
    cargo generate-lockfile --manifest-path rust/wasm-q4-prototype/Cargo.toml
    cargo test --locked --manifest-path rust/wasm-q4-prototype/Cargo.toml
    cargo build --locked --release --manifest-path rust/wasm-q4-prototype/Cargo.toml --target wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.130 --locked
    wasm-bindgen --target nodejs --out-dir rust/wasm-q4-prototype/pkg rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm
    printf '{\"type\":\"commonjs\"}\\n' > rust/wasm-q4-prototype/pkg/package.json
    node rust/wasm-q4-prototype/run-worker-smoke.cjs

The dedicated GitHub Actions workflow generates Cargo.lock from the pinned direct dependencies, runs the native tests and WASM build with that lock, and uploads the exact lockfile and WASM binary as a 30-day artifact. Commit an exact generated lockfile before any production-engine adoption.

## Strict limits

- No global Q4 mesh assembly, prescribed displacement elimination, load integration or solver/result recovery is implemented.
- The P2 one-element affine patch is bounded to a rectangular Q4 with all nodal displacements prescribed; it is not a multi-element assembly or a free-DOF solve.
- The prototype has not yet passed the manufactured-solution comparison (P3).
- The WASM artifact has not yet been loaded and called from a browser Worker.
- No production contract adapter or automatic fallback to TypeScript exists.
- The sparse LLT probe does not establish sparse solver performance or robustness on FEM systems.
- Keep this crate experimental and isolated until P0/P1–P8 gates in the technology screening record are completed.
