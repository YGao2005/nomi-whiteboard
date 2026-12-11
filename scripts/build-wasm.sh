#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
crate="$root/packages/lesson-wasm"
core="${NOMI_CORE:?set NOMI_CORE to the core folder of a Nomi checkout, for example ~/Nomi/core}"
[ -d "$core/crates/nomi-lesson" ] || { echo "NOMI_CORE=$core has no crates/nomi-lesson. Set it to the core folder of a Nomi checkout." >&2; exit 1; }
command -v cargo >/dev/null || { echo "Rust is missing. Install it from https://rustup.rs: rust-toolchain.toml then picks the version and the wasm32 target." >&2; exit 1; }
version=$(sed -n 's/^wasm-bindgen = "=\(.*\)"$/\1/p' "$crate/Cargo.toml")
wasm_bindgen="${WASM_BINDGEN:-$root/.tools/bin/wasm-bindgen}"
if ! "$wasm_bindgen" --version 2>/dev/null | grep -q " $version\$"; then
  echo "Installing wasm-bindgen $version into .tools/bin (one time, a few minutes)"
  cargo install wasm-bindgen-cli --version "$version" --locked --root "$root/.tools"
  wasm_bindgen="$root/.tools/bin/wasm-bindgen"
fi
ln -sfn "$core" "$crate/nomi-core"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$crate/target}"
export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$core=/nomi-core --remap-path-prefix=$root=/web"
cargo build --manifest-path "$crate/Cargo.toml" --release --target wasm32-unknown-unknown
"$wasm_bindgen" --target web --out-dir "$crate/pkg" "$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nomi_lesson_wasm.wasm"
