#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
crate="$root/packages/lesson-wasm"
core="${NOMI_CORE:?set NOMI_CORE to the core folder of a Nomi checkout, for example ~/Nomi/core}"
ln -sfn "$core" "$crate/nomi-core"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$crate/target}"
cargo build --manifest-path "$crate/Cargo.toml" --release --target wasm32-unknown-unknown
wasm_bindgen="${WASM_BINDGEN:-$root/.tools/bin/wasm-bindgen}"
"$wasm_bindgen" --target web --out-dir "$crate/pkg" "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nomi_lesson_wasm.wasm"
