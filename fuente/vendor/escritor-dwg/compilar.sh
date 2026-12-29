#!/bin/sh
# Compila escritor-dwg.wasm. Hace falta Rust con el destino wasm32-unknown-unknown (rustup target add wasm32-unknown-unknown).
set -e
cd "$(dirname "$0")"
DESTINO="${CARGO_TARGET_DIR:-${TMPDIR:-/tmp}/escritor-dwg}"
# sin rutas del equipo dentro del WASM
RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo --remap-path-prefix=$PWD=escritor-dwg --remap-path-prefix=$(rustc --print sysroot)=rust" \
  cargo build --release --locked --target wasm32-unknown-unknown --target-dir "$DESTINO"
cp "$DESTINO/wasm32-unknown-unknown/release/escritor_dwg.wasm" escritor-dwg.wasm
sha256sum escritor-dwg.wasm
