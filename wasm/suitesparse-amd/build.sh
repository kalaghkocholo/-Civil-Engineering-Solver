#!/usr/bin/env bash
set -euo pipefail

readonly SUITESPARSE_COMMIT="e202a5bcef55f5a780c26830ebd6ff13af193baf"
readonly EMSDK_COMMIT="a7c808831a666cc903fedb906c171a718cd97341"
readonly EMSCRIPTEN_RELEASES_COMMIT="9146b21a8350e85c9934cf570f7a6ceb7470623b"
readonly EMSDK_VERSION="7.0.1"
readonly CMAKE_VERSION="3.31.6"
readonly NINJA_VERSION="1.13.2"
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
WORK_DIR="${CIVIL_AMD_WORK_DIR:-${TMPDIR:-/tmp}/civil-amd-build}"
OUT_DIR="${CIVIL_AMD_WASM_OUT_DIR:-$ROOT_DIR/artifacts/amd-wasm}"
SUITESPARSE_DIR="$WORK_DIR/SuiteSparse"
NATIVE_BUILD_DIR="$WORK_DIR/build-native"
WASM_BUILD_DIR="$WORK_DIR/build-wasm"
mkdir -p "$WORK_DIR" "$OUT_DIR"

if ! command -v emcc >/dev/null 2>&1 && [[ -n "${EMSDK:-}" && -f "$EMSDK/emsdk_env.sh" ]]; then
  source "$EMSDK/emsdk_env.sh"
fi

if [[ -z "${EMSDK:-}" || ! -d "$EMSDK/upstream/emscripten" ]]; then
  echo "EMSDK must point to the activated pinned Emscripten SDK installation." >&2
  exit 20
fi
test "$(git -C "$EMSDK" rev-parse HEAD)" = "$EMSDK_COMMIT"
grep -Fq "\"$EMSDK_VERSION\": \"$EMSCRIPTEN_RELEASES_COMMIT\"" "$EMSDK/emscripten-releases-tags.json"

if [[ ! -d "$SUITESPARSE_DIR/.git" ]]; then
  git clone --filter=blob:none --no-checkout --depth=1 https://github.com/DrTimothyAldenDavis/SuiteSparse.git "$SUITESPARSE_DIR"
fi
git -C "$SUITESPARSE_DIR" fetch --depth=1 origin "$SUITESPARSE_COMMIT"
git -C "$SUITESPARSE_DIR" fetch --depth=1 origin "refs/tags/v7.14.1:refs/tags/v7.14.1"
test "$(git -C "$SUITESPARSE_DIR" rev-parse 'refs/tags/v7.14.1^{commit}')" = "$SUITESPARSE_COMMIT"
git -C "$SUITESPARSE_DIR" checkout --detach "$SUITESPARSE_COMMIT"
test "$(git -C "$SUITESPARSE_DIR" rev-parse HEAD)" = "$SUITESPARSE_COMMIT"
git -C "$SUITESPARSE_DIR" reset --hard "$SUITESPARSE_COMMIT"
git -C "$SUITESPARSE_DIR" clean -fdx
rm -rf "$NATIVE_BUILD_DIR" "$WASM_BUILD_DIR"
rm -f "$OUT_DIR/suitesparse-amd.mjs" "$OUT_DIR/suitesparse-amd.wasm" \
  "$OUT_DIR/AMD-LICENSE.txt" "$OUT_DIR/SUITESPARSE_CONFIG-LICENSE.txt" \
  "$OUT_DIR/THIRD_PARTY_NOTICES.txt" "$OUT_DIR/BUILD-METADATA.txt"
# Compare normalized version numbers, not complete tool banners. CMake prints a
# descriptive first line, while Ninja may append a build identifier after its
# numeric version (for example: "1.13.2 git...").
CMAKE_ACTUAL="$(cmake --version | awk 'NR == 1 { if ($1 == "cmake" && $2 == "version") print $3; exit }')"
echo "Checking CMake: expected '$CMAKE_VERSION'; found '${CMAKE_ACTUAL:-unrecognized}'"
if [[ "$CMAKE_ACTUAL" != "$CMAKE_VERSION" ]]; then
  echo "CMake version mismatch; ensure the pinned Python-installed CMake is first on PATH." >&2
  exit 22
fi
NINJA_ACTUAL="$(ninja --version | sed -E 's/^([0-9]+\.[0-9]+\.[0-9]+).*/\1/; q')"
echo "Checking Ninja: expected '$NINJA_VERSION'; found '${NINJA_ACTUAL:-unrecognized}'"
if [[ "$NINJA_ACTUAL" != "$NINJA_VERSION" ]]; then
  echo "Ninja version mismatch; ensure the pinned Python-installed Ninja is first on PATH." >&2
  exit 23
fi
EMCC_VERSION_LINE="$(emcc --version | head -n 1)"
EMCC_ACTUAL="$(printf '%s\n' "$EMCC_VERSION_LINE" | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true)"
echo "Checking Emscripten: expected '$EMSDK_VERSION'; found '${EMCC_ACTUAL:-unrecognized}' ($EMCC_VERSION_LINE)"
if [[ "$EMCC_ACTUAL" != "$EMSDK_VERSION" ]]; then
  echo "Unexpected Emscripten version: $EMCC_VERSION_LINE" >&2
  exit 21
fi

# SuiteSparse 7.14.1 includes SuiteSparse__blas_threading.cmake even when
# SUITESPARSE_REQUIRE_BLAS=OFF. Its regex expects BLA_VENDOR to be defined;
# Generic is a metadata-only selection here (BLAS remains disabled/unlinked).
configure_suite_sparse() {
  local build_dir="$1"
  local toolchain="$2"
  local args=()
  if [[ -n "$toolchain" ]]; then args+=("-DCMAKE_TOOLCHAIN_FILE=$toolchain"); fi
  cmake -S "$SUITESPARSE_DIR" -B "$build_dir" -G Ninja "${args[@]}" \
    -DCMAKE_BUILD_TYPE=Release \
    -DSUITESPARSE_ENABLE_PROJECTS=amd \
    -DBUILD_STATIC_LIBS=ON -DBUILD_SHARED_LIBS=OFF \
    -DSUITESPARSE_USE_OPENMP=OFF -DSUITESPARSE_CONFIG_USE_OPENMP=OFF \
    -DSUITESPARSE_REQUIRE_BLAS=OFF -DBLA_VENDOR=Generic \
    -DSUITESPARSE_DEMOS=OFF -DSUITESPARSE_HAS_FORTRAN=OFF
  cmake --build "$build_dir" --target AMD_static --parallel 2
}

configure_suite_sparse "$NATIVE_BUILD_DIR" ""
AMD_NATIVE_LIB="$(find "$NATIVE_BUILD_DIR" -type f -name libamd.a -print -quit)"
CONFIG_NATIVE_LIB="$(find "$NATIVE_BUILD_DIR" -type f -name libsuitesparseconfig.a -print -quit)"
test -n "$AMD_NATIVE_LIB" && test -n "$CONFIG_NATIVE_LIB"
cc -std=c11 -O2 -Wall -Wextra -Werror \
  -I"$SUITESPARSE_DIR/AMD/Include" -I"$SUITESPARSE_DIR/SuiteSparse_config" \
  "$ROOT_DIR/wasm/suitesparse-amd/civil_amd_shim.c" \
  "$ROOT_DIR/wasm/suitesparse-amd/native-smoke.c" \
  "$AMD_NATIVE_LIB" "$CONFIG_NATIVE_LIB" -lm -o "$WORK_DIR/native-smoke"
"$WORK_DIR/native-smoke"

configure_suite_sparse "$WASM_BUILD_DIR" "$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake"
AMD_WASM_LIB="$(find "$WASM_BUILD_DIR" -type f -name libamd.a -print -quit)"
CONFIG_WASM_LIB="$(find "$WASM_BUILD_DIR" -type f -name libsuitesparseconfig.a -print -quit)"
test -n "$AMD_WASM_LIB" && test -n "$CONFIG_WASM_LIB"

emcc -std=c11 -O3 -DNDEBUG --no-entry \
  -I"$SUITESPARSE_DIR/AMD/Include" -I"$SUITESPARSE_DIR/SuiteSparse_config" \
  "$ROOT_DIR/wasm/suitesparse-amd/civil_amd_shim.c" \
  "$AMD_WASM_LIB" "$CONFIG_WASM_LIB" -lm \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createSuiteSparseAmdModule \
  -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=0 \
  -sERROR_ON_UNDEFINED_SYMBOLS=1 \
  -sEXPORTED_FUNCTIONS='["_civil_amd_order","_civil_amd_version","_malloc","_free"]' \
  -sEXPORTED_RUNTIME_METHODS='["HEAP32","HEAPF64"]' \
  -o "$OUT_DIR/suitesparse-amd.mjs"

cmp "$SUITESPARSE_DIR/AMD/Doc/License.txt" "$ROOT_DIR/wasm/suitesparse-amd/AMD-LICENSE.txt"
grep -Fq "SuiteSparse_config, Copyright (c) 2012-2023, Timothy A. Davis." "$SUITESPARSE_DIR/SuiteSparse_config/SuiteSparse_config.h"
grep -Fq "SPDX-License-Identifier: BSD-3-clause" "$SUITESPARSE_DIR/SuiteSparse_config/SuiteSparse_config.h"
cp "$ROOT_DIR/wasm/suitesparse-amd/AMD-LICENSE.txt" "$OUT_DIR/AMD-LICENSE.txt"
cp "$ROOT_DIR/wasm/suitesparse-amd/SUITESPARSE_CONFIG-LICENSE.txt" "$OUT_DIR/SUITESPARSE_CONFIG-LICENSE.txt"
cp "$ROOT_DIR/wasm/suitesparse-amd/THIRD_PARTY_NOTICES.txt" "$OUT_DIR/THIRD_PARTY_NOTICES.txt"
cat > "$OUT_DIR/BUILD-METADATA.txt" <<EOF
SuiteSparse tag: v7.14.1
SuiteSparse commit: $SUITESPARSE_COMMIT
AMD version: 3.3.4
Emscripten SDK: $EMSDK_VERSION
Emsdk repository commit: $EMSDK_COMMIT
Emscripten releases toolchain commit: $EMSCRIPTEN_RELEASES_COMMIT
Build mode: wasm32, single-threaded, Release, static AMD + SuiteSparse_config
CMake: $CMAKE_VERSION
Ninja: $NINJA_VERSION
Native C compiler: $(cc --version | head -n 1)
Node: $(node --version)
npm: $(npm --version)
EOF
node "$ROOT_DIR/scripts/test-suitesparse-amd-wasm.mjs" "$OUT_DIR/suitesparse-amd.mjs"
