# Rust/WASM Q4 prototype — P0 sparse solver smoke

This directory contains an isolated feasibility spike only. It is not registered in the Civil production solver registry and does not implement a finite-element model.

The crate currently verifies one narrow property: faer 0.24.4 can assemble a 2×2 sparse symmetric matrix, perform sparse LLT, solve a known right-hand side, and expose a wasm-bindgen function. The default faer features are disabled; only std and sparse-linalg are enabled, so Rayon is not pulled in for the browser target.

## Local reproduction

From the repository root:

    rustup target add wasm32-unknown-unknown
    cargo generate-lockfile --manifest-path rust/wasm-q4-prototype/Cargo.toml
    cargo test --locked --manifest-path rust/wasm-q4-prototype/Cargo.toml
    cargo build --locked --release --manifest-path rust/wasm-q4-prototype/Cargo.toml --target wasm32-unknown-unknown

The dedicated GitHub Actions workflow generates Cargo.lock from the pinned direct dependencies, runs the native test and WASM build with that lock, and uploads the exact lockfile and WASM binary as a 30-day artifact. The P0 lockfile is intentionally retained as workflow evidence rather than manually transcribed into the repository; commit an exact generated lockfile before any production-engine adoption.

## Strict limits

- No Q4 element formulation, mesh, assembly, constraints or engineering result recovery is implemented.
- The small matrix probe does not establish sparse solver performance or robustness on FEM systems.
- No browser Worker call has been qualified yet.
- No automatic fallback to TypeScript exists.
- Keep this crate experimental and isolated until the P0/P1–P8 gates in the technology screening record are completed.
