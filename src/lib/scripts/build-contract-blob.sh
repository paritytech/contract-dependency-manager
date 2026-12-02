#!/usr/bin/env bash
set -euo pipefail

# Builds one of CDM's Rust contracts into its PolkaVM blob, in two steps:
# cargo compiles the crate to a RISC-V ELF, and contract-link
# (src/contract/link) turns the ELF into the blob with the PolkaVM linker.
#
# The compiler version is pinned here, the linker version in
# src/contract/link/Cargo.toml, and the two crates compiled into a blob
# (pallet-revive-uapi, polkavm-derive) in the root Cargo.toml, so the same
# source gives the same bytes.
#
# Usage: build-contract-blob.sh <crate> <output.polkavm>

RUST_VERSION=1.95.0

if [ "$#" -ne 2 ]; then
    echo "usage: build-contract-blob.sh <crate> <output.polkavm>" >&2
    exit 1
fi
crate="$1"
output="$2"

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"
TARGET_DIR="$ROOT/target"
PVM_TARGET="$ROOT/.cargo/riscv64emac-unknown-none-polkavm.json"

# build-std compiles core and alloc from the toolchain's rust-src component.
if ! rustup component list --toolchain "$RUST_VERSION" --installed 2>/dev/null | grep -q '^rust-src'; then
    echo "Installing Rust $RUST_VERSION with rust-src for the contract build" >&2
    rustup toolchain install "$RUST_VERSION" --profile minimal --component rust-src --no-self-update
fi

# The ELF. RUSTC_BOOTSTRAP lets the pinned stable compiler take the -Z flags.
# cargo must not strip: the linker needs the relocations and strips the blob
# itself. A caller's own flags or compiler wrapper must not reach this build.
env -u CARGO_ENCODED_RUSTFLAGS -u RUSTC_WRAPPER -u RUSTC_WORKSPACE_WRAPPER \
    RUSTC_BOOTSTRAP=1 \
    RUSTFLAGS="-Zunstable-options -Cpanic=immediate-abort" \
    CARGO_PROFILE_RELEASE_STRIP=false \
    rustup run "$RUST_VERSION" cargo build \
    --manifest-path "$ROOT/Cargo.toml" \
    --target-dir "$TARGET_DIR" \
    --release \
    --target "$PVM_TARGET" \
    -Zbuild-std=core,alloc \
    -Zjson-target-spec \
    -p "$crate" \
    --bin "$crate"

# The blob. contract-link runs on this machine, and the root
# .cargo/config.toml makes PolkaVM the default target, so its build names the
# host.
host="$(rustup run "$RUST_VERSION" rustc -vV | sed -n 's/^host: //p')"
rustup run "$RUST_VERSION" cargo run \
    --quiet \
    --manifest-path "$ROOT/Cargo.toml" \
    --target-dir "$TARGET_DIR" \
    --target "$host" \
    -p contract-link \
    -- "$TARGET_DIR/riscv64emac-unknown-none-polkavm/release/$crate" "$output"
