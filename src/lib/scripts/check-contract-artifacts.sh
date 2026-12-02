#!/usr/bin/env bash
set -euo pipefail

# Rebuilds every frozen contract blob from its source and compares the result
# with the committed bytes. A frozen blob is
# src/contract/**/artifacts/<crate>.polkavm, named after the crate it is
# built from.

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$SCRIPT_DIR/../../.." && pwd)"

rebuilt="$(mktemp -d)"
trap 'rm -rf "$rebuilt"' EXIT

status=0
while IFS= read -r frozen; do
    crate="$(basename "$frozen" .polkavm)"
    "$SCRIPT_DIR/build-contract-blob.sh" "$crate" "$rebuilt/$crate.polkavm"
    if cmp -s "$rebuilt/$crate.polkavm" "$frozen"; then
        echo "$crate: matches ${frozen#"$ROOT"/}"
    else
        echo "$crate: the source no longer builds to ${frozen#"$ROOT"/}" >&2
        status=1
    fi
done < <(find "$ROOT/src/contract" -path '*/artifacts/*.polkavm' | sort)

exit "$status"
