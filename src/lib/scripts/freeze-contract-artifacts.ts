#!/usr/bin/env bun
/**
 * Rebuild and re-freeze the committed blobs of CDM's Rust contracts. For each
 * crate named, this builds the blob from source into the crate's artifacts
 * directory and rewrites its entry in the manifest.json beside it.
 *
 * A new blob has a new code hash, and every address derived from it moves, so
 * this is a deliberate act. The constants that mirror a hash are updated by
 * hand afterwards; the script prints which.
 *
 * Run: bun run src/lib/scripts/freeze-contract-artifacts.ts <crate>...
 */
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { keccakCodeHash } from "@parity/cdm-builder";

const ROOT = resolve(import.meta.dir, "../../..");
const BUILD_BLOB = join(import.meta.dir, "build-contract-blob.sh");

/** Each frozen crate: its artifacts directory and the constants that mirror its hash. */
const FROZEN: Record<string, { dir: string; constants: string[] }> = {
    "contract-proxy": {
        dir: "src/contract/proxy/artifacts",
        constants: [
            "CONTRACT_PROXY_CODE_HASH in src/lib/contracts/src/proxy-artifacts.ts",
            "SHIM_CODE_HASH in src/contract/solidity/src/Registry.sol, then upgrade live registries (deploy-registry.ts --upgrade)",
        ],
    },
    "create3-factory": {
        dir: "src/contract/create3/artifacts",
        constants: ["CREATE3_FACTORY_CODE_HASH in src/lib/contracts/src/create3.ts"],
    },
    "create3-child": {
        dir: "src/contract/create3/artifacts",
        constants: ["CREATE3_CHILD_CODE_HASH in src/lib/contracts/src/create3.ts"],
    },
    "contract-eip1967-proxy": { dir: "src/contract/eip1967-proxy/artifacts", constants: [] },
    "contract-shim-factory": { dir: "src/contract/shim-factory/artifacts", constants: [] },
};

const crates = process.argv.slice(2);
const unknown = crates.filter((crate) => !(crate in FROZEN));
if (crates.length === 0 || unknown.length > 0) {
    for (const crate of unknown) console.error(`Not a frozen crate: ${crate}`);
    console.error("usage: freeze-contract-artifacts.ts <crate>...");
    console.error(`crates: ${Object.keys(FROZEN).join(", ")}`);
    process.exit(1);
}

for (const crate of crates) {
    const { dir, constants } = FROZEN[crate];
    const artifactsDir = join(ROOT, dir);
    const blobPath = join(artifactsDir, `${crate}.polkavm`);
    const manifestPath = join(artifactsDir, "manifest.json");

    mkdirSync(artifactsDir, { recursive: true });
    const build = spawnSync(BUILD_BLOB, [crate, blobPath], { stdio: "inherit" });
    if (build.status !== 0) {
        console.error(`Building ${crate} failed`);
        process.exit(build.status ?? 1);
    }

    const bytes = new Uint8Array(readFileSync(blobPath));
    const codeHash = keccakCodeHash(bytes);
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : {};
    manifest[`${crate}.polkavm`] = { codeHash, bytes: bytes.length };
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 4)}\n`);

    console.log(`Froze ${crate}: ${bytes.length} bytes, code hash ${codeHash}`);
    for (const constant of constants) {
        console.log(`  If the hash changed, update ${constant}`);
    }
}
