#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MANIFEST="$ROOT/rust/wasm-q4-prototype/Cargo.toml"
OUT_DIR="${CIVIL_RUST_Q4_WASM_OUT_DIR:-$ROOT/public/wasm/rust-q4}"
LOCKFILE="$ROOT/rust/wasm-q4-prototype/Cargo.lock"

if ! command -v cargo >/dev/null 2>&1; then
  echo "Rust cargo is required to build the experimental Q4 WebAssembly module." >&2
  exit 1
fi
if ! command -v wasm-bindgen >/dev/null 2>&1; then
  echo "wasm-bindgen-cli 0.2.130 is required; install the pinned CLI before building." >&2
  exit 1
fi
version="$(wasm-bindgen --version)"
if [[ "$version" != "wasm-bindgen 0.2.130" ]]; then
  echo "Expected wasm-bindgen 0.2.130, found: $version" >&2
  exit 1
fi

if [[ ! -s "$LOCKFILE" ]]; then
  echo "The committed Rust Q4 Cargo.lock is required; do not regenerate dependencies during a local build." >&2
  exit 1
fi
cd "$ROOT"
rustup target add wasm32-unknown-unknown
cargo build --locked --release --manifest-path "$MANIFEST" --target wasm32-unknown-unknown
node "$ROOT/rust/wasm-q4-prototype/verify-wasm-memory.mjs" "$ROOT/rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm"
mkdir -p "$OUT_DIR"
wasm-bindgen --target web --out-dir "$OUT_DIR" \
  "$ROOT/rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm"

test -s "$OUT_DIR/civil_rust_wasm_q4_prototype.js"
test -s "$OUT_DIR/civil_rust_wasm_q4_prototype_bg.wasm"
echo "Rust Q4 browser WebAssembly module written to $OUT_DIR"
