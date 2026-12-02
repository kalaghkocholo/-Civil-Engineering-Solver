#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MANIFEST="$ROOT/rust/wasm-q4-prototype/Cargo.toml"
OUT_DIR="${CIVIL_RUST_Q4_WASM_OUT_DIR:-$ROOT/public/wasm/rust-q4}"
LOCKFILE="$ROOT/rust/wasm-q4-prototype/Cargo.lock"
RUST_TOOLCHAIN="1.100.1"
WASM_BINDGEN_VERSION="0.2.130"

export PATH="$HOME/.cargo/bin:$PATH"

if [[ "${VERCEL:-}" == "1" ]] && ! command -v rustup >/dev/null 2>&1; then
  if ! command -v curl >/dev/null 2>&1; then
    echo "curl is required to bootstrap the pinned Rust toolchain on Vercel." >&2
    exit 1
  fi
  echo "Bootstrapping the pinned Rust $RUST_TOOLCHAIN toolchain for the Vercel build."
  curl --proto '=https' --tlsv1.2 --retry 3 --fail --location --silent --show-error https://sh.rustup.rs \
    | sh -s -- -y --profile minimal --default-toolchain "$RUST_TOOLCHAIN"
  export PATH="$HOME/.cargo/bin:$PATH"
fi

if ! command -v rustup >/dev/null 2>&1 || ! command -v cargo >/dev/null 2>&1; then
  echo "Rustup and Cargo are required; Vercel builds bootstrap them automatically." >&2
  exit 1
fi

if [[ "${VERCEL:-}" == "1" ]]; then
  rustup toolchain install "$RUST_TOOLCHAIN" --profile minimal
fi

if [[ "${CIVIL_FORCE_WASM_BINDGEN_BOOTSTRAP:-0}" == "1" ]] \
  || ! command -v wasm-bindgen >/dev/null 2>&1 \
  || [[ "$(wasm-bindgen --version 2>/dev/null || true)" != "wasm-bindgen $WASM_BINDGEN_VERSION" ]]; then
  if [[ "${VERCEL:-}" != "1" ]]; then
    echo "wasm-bindgen-cli $WASM_BINDGEN_VERSION is required; install the pinned CLI before building." >&2
    exit 1
  fi
  if [[ "$(uname -s)" != "Linux" || "$(uname -m)" != "x86_64" ]]; then
    echo "Automatic wasm-bindgen bootstrap currently supports Linux x86_64 Vercel build machines only." >&2
    exit 1
  fi
  if ! command -v curl >/dev/null 2>&1 || ! command -v sha256sum >/dev/null 2>&1; then
    echo "curl and sha256sum are required to install the verified wasm-bindgen CLI." >&2
    exit 1
  fi
  temp_dir="$(mktemp -d)"
  trap 'rm -rf "$temp_dir"' EXIT
  asset="wasm-bindgen-$WASM_BINDGEN_VERSION-x86_64-unknown-linux-musl.tar.gz"
  release_base="https://github.com/wasm-bindgen/wasm-bindgen/releases/download/$WASM_BINDGEN_VERSION"
  mkdir -p "$temp_dir/gh-release"
  # The upstream checksum file names the archive as gh-release/<asset>.
  curl --retry 3 --fail --location "$release_base/$asset" --output "$temp_dir/gh-release/$asset"
  curl --retry 3 --fail --location "$release_base/$asset.sha256sum" --output "$temp_dir/$asset.sha256sum"
  (cd "$temp_dir" && sha256sum --check "$asset.sha256sum")
  tar -xzf "$temp_dir/gh-release/$asset" -C "$temp_dir"
  cli="$(find "$temp_dir" -type f -name wasm-bindgen -perm -u+x -print -quit)"
  if [[ -z "$cli" ]]; then
    rm -rf "$temp_dir"
    echo "The verified wasm-bindgen release archive did not contain its CLI binary." >&2
    exit 1
  fi
  mkdir -p "$HOME/.cargo/bin"
  export PATH="$HOME/.cargo/bin:$PATH"
  install -m 755 "$cli" "$HOME/.cargo/bin/wasm-bindgen"
  rm -rf "$temp_dir"
  trap - EXIT
fi

version="$(wasm-bindgen --version)"
if [[ "$version" != "wasm-bindgen $WASM_BINDGEN_VERSION" ]]; then
  echo "Expected wasm-bindgen $WASM_BINDGEN_VERSION, found: $version" >&2
  exit 1
fi

if [[ ! -s "$LOCKFILE" ]]; then
  echo "The committed Rust Q4 Cargo.lock is required; do not regenerate dependencies during a local or Vercel build." >&2
  exit 1
fi

cd "$ROOT"
rustup target add wasm32-unknown-unknown --toolchain "$RUST_TOOLCHAIN"
cargo +"$RUST_TOOLCHAIN" build --locked --release --manifest-path "$MANIFEST" --target wasm32-unknown-unknown
node "$ROOT/rust/wasm-q4-prototype/verify-wasm-memory.mjs" "$ROOT/rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm"
mkdir -p "$OUT_DIR"
wasm-bindgen --target web --out-dir "$OUT_DIR" \
  "$ROOT/rust/wasm-q4-prototype/target/wasm32-unknown-unknown/release/civil_rust_wasm_q4_prototype.wasm"

test -s "$OUT_DIR/civil_rust_wasm_q4_prototype.js"
test -s "$OUT_DIR/civil_rust_wasm_q4_prototype_bg.wasm"
node "$ROOT/rust/wasm-q4-prototype/verify-wasm-memory.mjs" "$OUT_DIR/civil_rust_wasm_q4_prototype_bg.wasm"
echo "Rust Q4 browser WebAssembly module written to $OUT_DIR"
