# CDM System

**Status**

- **Rust / PVM**: implemented end-to-end (build · deploy · publish metadata · register · install · consume).
- **Foundry / Hardhat**: build + deploy pipeline implemented against pallet-revive's EVM backend (plain solc output, no resolc). `/// @custom:cdm @org/name:X.Y.Z` supplies the registry package name and publish version.
- **TypeScript SDK**: migrating from `@parity/cdm-codegen` to `@parity/product-sdk-contracts` (targets `pallet-revive` directly, not Ink). Old SDK to be deprecated once parity is reached.

## System map

![CDM system map](./assets/cdm-system-map.svg)

A CDM package name is a globally unique identifier resolved by an on-chain registry. Rust contracts declare it in Cargo metadata (`[package.metadata.cdm] package = "@org/name"`); Solidity contracts declare it with `/// @custom:cdm @org/name`. Contracts publish `(name → address, name → metadataCid)` on Asset Hub; metadata blobs live on Bulletin (content-addressed, retrievable via IPFS gateway). Consumers install a frozen snapshot of `(ABI, address, version)` into `cdm.json` plus generated project `.cdm/` artifacts, after which Rust contracts use `cdm::import!()` and TypeScript apps use `@parity/product-sdk-contracts`.

## Toolchain matrix

![Toolchain matrix](./assets/cdm-toolchain-matrix.svg)

Rust produces PolkaVM bytecode (`cargo pvm-contract build`); Foundry and Hardhat produce EVM bytecode for pallet-revive's EVM backend. Each toolchain adapter is allowed to know its own build output shape. The adapter output is normalized into a CDM build record containing the package name, bytecode path, ABI/artifact path, source path, toolchain, and display metadata. Deploy consumes those records uniformly; it should not branch on Rust vs Foundry vs Hardhat once build output has been normalized.

Current Solidity conventions:

- **`cdmPackage` + version source** — NatSpec immediately before the concrete contract declaration: `/// @custom:cdm @org/name:X.Y.Z`.
- **Artifact lookup** — Foundry uses `forge config --json` for `out`; Hardhat uses configured `paths.artifacts` when statically readable, then validates artifacts by shape. Artifacts are matched to detected contracts by source file + Solidity contract name, not by contract name alone.
- **Metadata source** — first pass uses project-level `package.json`, root README, and git remote. More precise per-contract metadata conventions are still open.
- **Deploy + register** — all package-bearing contracts publish metadata to Bulletin and call `Registry.publish(...)` in the same deploy/register flow.

## Publish pipeline

![Publish pipeline](./assets/cdm-publish-pipeline.svg)

Three stages:

- **① BUILD** — detect toolchain from workspace markers; invoke its native build; normalize the output into a unified internal shape `{ bytecode, cdmPackage, version, abi, deps, metadataFields }`. Cargo metadata gives Rust package identity, the semver version (`[package] version`), and local dependency edges directly.
- **② PLAN** — `detect + toposort` produces deployment layers; contracts whose Cargo version is not greater than the registry's latest published key are skipped as up-to-date (publishing is idempotent); each remaining contract is dry-run for weight; contracts are greedy-packed into chunks fitting `System.BlockWeights.normal.max_extrinsic`; CREATE2 addresses are pre-computed.
- **③ SUBMIT** — per chunk: first upload metadata blobs to Bulletin (sequential per Bulletin's nonce ordering, returns CIDs), then a single `Utility.batch_all` atomically issues `Revive.instantiate_with_code` (the version's implementation contract) and `Registry.publish(name, versionKey, addr, cid)`. On a name's first publish the registry also CREATE2-instantiates the name's shim inside the same call, through the shim factory it delegate-calls; every publish is then written to the resolver, which hands the new version to the name's shim and routes the calls the shim still asks about. A version with a matching initialization (`initializations/<version>.rs`, or `initializations/<Contract>/<version>.sol`) additionally instantiates the initialization contract in the same batch and registers via `Registry.publishWithInit(..., initAddr)`; the registry drives the shim's registry-only `callCode` meta op, which delegate-calls the initialization against the shim's storage, so publish and initialization land or roll back together. Atomic within a chunk; chunks across are non-atomic by design.

CREATE2 salts:

```
implSalt   = blake2b-256(JSON.stringify([registry, cdmPackage, semver]))
implAddr   = create2_address(deployer, implSalt, keccak256(bytecode))
proxySalt  = keccak256(cdmPackage)                     # derived on-chain by the registry
proxyAddr  = create2_address(registry, proxySalt, keccak256(shimBlob ++ abi(resolver)))
```

Implementation addresses are per-version throwaways; the shim address is the name's permanent address, a pure function of `(registry, name, frozen shim blob, resolver address)`. The registry and the resolver are deployed via CREATE3 under the package-only salts `blake2b-256("@cdm/registry.2")` and `blake2b-256("@cdm/resolver.1")`.

The metadata blob composition is in the right panel of the publish-pipeline diagram. Two non-obvious fields: `publish_block` is set to Asset Hub's head at submit time; `published_at` is the deployer's wall clock at submit time.

## ContractRegistry

![ContractRegistry — state machine, storage, queries](./assets/cdm-registry.svg)

The registry is a `pallet-revive` contract on Asset Hub, CREATE3-deployed under `@cdm/registry.2`. It is split into an EIP-1967 proxy (the stable registry address, supporting admin `setCode` upgrades and `freeze`) and a delegate-called implementation contract that holds the logic; the resolver below is deployed the same way, with the registry as its admin. Both implementations are Solidity compiled to EVM bytecode (`src/contract/solidity`), and each keeps its state in one ERC-7201 struct (`cdm.registry.v1`, `cdm.resolver.v1`) beside the fixed EIP-1967-style slots for the admin and the implementation (and, in the registry, the frozen flag); the proxy in front of each is a PolkaVM contract. Registry addresses are environment-scoped and resolved through `@parity/cdm-env` (`getRegistryAddress(name)`, defaulting to Paseo); custom environments can still pass `--registry-address`. `cdm.json.registry` records the registry used for the installed snapshot.

Beyond its catalog role the registry is a **factory**: the first publish of a name CREATE2-instantiates that name's shim (`contract-proxy`, a frozen PolkaVM blob whose code hash is compiled into the registry), which permanently owns the name's address, storage, and balance. EVM bytecode cannot create a PolkaVM contract, so the registry delegate-calls a small PolkaVM contract, the shim factory (`contract-shim-factory`), to make the instantiation; pallet-revive attributes it to the registry, so the shim's address derives from the registry and not from the shim factory. Versions are implementation contracts the shim delegate-calls, so every version runs against the same state and the name's address never changes again. The shim keeps a copy of the latest version (key + implementation) in its own storage — the **fast path** — and delegate-calls it directly for plain calls and for calls pinned to that version. Every other call goes to the **resolver** (`Resolver.sol`, one upgradeable contract for all names, written only by the registry) as `resolve(caller, value, data)`, and the shim does what the answer says — return a payload, or delegate-call an implementation with a prefix stripped. No selectors are reserved in the name's ABI — plain calls reach the latest implementation untouched; a `[magic][versionKey]` calldata prefix routes to an exact version; and a `[magic][0][selector]` meta plane serves CDM queries plus `callCode`, honored only when the shim's caller is the registry. The shim answers two meta queries itself (`sealed()`, `resolver()`), plus `latest()` whenever it holds the latest version; the resolver serves the rest. The resolver keeps each shim's copy in step: it pushes the new version on publish and takes the copy away while the name is frozen or its owner has turned the fast path off (`setFastPath(name, false)`), so such a name asks the resolver about every call. One `upgradeResolver` changes how every call that reaches the resolver routes — other versions, meta queries, and every call to a name without a fast-path copy.

Key invariants:

- **First-write-wins ownership.** First publisher of a name becomes its owner. Subsequent calls revert unless `caller == info[name].owner`.
- **Monotonic semver.** Versions are semver triples packed as `major<<64 | minor<<32 | patch` (u128). No overwrite, no delete, no yank: every publish must be strictly greater than the last, so the registry's version list is append-only sorted. Old versions remain queryable — and, behind the proxy, callable — indefinitely.
- **Min-supported ratchet.** A name's owner can raise (never lower) a floor version; versioned calls below it revert `UnsupportedVersion` at the resolver. This is the explicit escape hatch for incompatible reshapes: stale pinned consumers get a precise error instead of silent corruption. Plain (latest) calls are unaffected.
- **Seal.** A name's owner can seal it (`sealContract(name)`, irreversible): the shim keeps serving the latest version — plain calls and calls pinned to it — and never asks the resolver again. Every other call reverts `Sealed()`, every later publish, floor change, freeze, or fast-path choice reverts `NameSealed()`, and resolver upgrades no longer reach the name.
- **Initializations.** `publishWithInit(name, key, target, cid, initTarget)` records the version, then the shim delegate-calls `initTarget` with `initialize(from, owner)` (`from` = the previously-latest key, 0 on a first publish) via the registry-only `callCode` meta op. A revert rolls back the entire publish. The initialization can read the registry, which already holds the new version; a state-changing registry call from it reverts `Reentrancy()`. An initialization that fails takes the publish with it: with its own revert data, or with `InitializationFailed()` when it gave none. `callCode` stays live while frozen. Initialization contracts are never registered versions; `callCode` is the only path in.
- **Org prefixes are not reserved.** Anyone can claim `@polkadot/foo` if no one else has. Org-level access control (e.g., OpenGov-owned `@polkadot/*`) is an open design question.

The storage struct and query surface (`getAddress`, `getMetadataUri`, `getOwner`, `getProxy`, `getLatestKey`, `getResolver`, `getVersionCount`, `getVersionAt`, `getContractCount`, enumeration via `getContractNameAt`) are in the right pane of the diagram; a name's routing state (latest, floor, frozen, fast-path opt-out, sealed) is read from the resolver's `routingOf(proxy)`.

## Install pipeline

![Install pipeline](./assets/cdm-install-pipeline.svg)

`cdm install` reads flat package dependencies from `cdm.json`, resolves the target environment from CLI input (`-n <preset>` or explicit URLs/address), then in parallel per library:

1. **Resolve version** — the requested spec (`latest`, exact `1.2.3`, or a range like `^1.2`) resolves against the registry's version list (`getVersionCount` + `getVersionAt`, npm-style `maxSatisfying` for ranges) to one exact published version.
2. **Fetch metadata** — `GET <ipfs-gateway>/<cid>` → parse JSON → validate ABI shape.
3. **Save artifacts** — write `{abi, metadata, info}.json` under project `.cdm/contracts/<pkg>/<semver>/` and update the `latest` symlink.
4. **Post-install hooks** — TypeScript: `generateContractTypes` writes `.cdm/contracts.d.ts`. Rust: `cdm::import!()` reads the ABI embedded in `cdm.json` and can materialize the project-local ABI artifact needed by `abi_import!`.

Finally `cdm.json.contracts[pkg]` is updated with `{ version: "1.2.3", address, abi, metadataCid }` — `address` is the name's stable address (`getAddress`) — and `cdm.json.registry` records the registry address used by install. `cdm::import!` calls the latest version at runtime; Rust consumers cannot pin a version yet. Account data remains under user-level CDM state; installed contract artifacts are project-local.

## Consumption

Address resolution happens **at runtime** for Rust contracts (registry call from inside the contract) and **at install time** for TypeScript (baked into `cdm.json.contracts`).

### Rust contract

```rust
cdm::import!("@org/foo");

#[pvm_contract_sdk::contract(allocator = "pico", allocator_size = 1024)]
mod forum {
    use super::*;

    pub struct Forum;

    impl Forum {
        #[pvm_contract_sdk::method]
        pub fn call_foo(&self) {
            // Resolves @org/foo's address via Registry.getAddress at runtime.
            let f = foo::Foo::cdm_lookup();
            f.do_something().call(self).expect("call failed");
        }
    }
}
```

The `cdm::import!()` proc-macro first checks Cargo metadata for a local workspace member with matching `[package.metadata.cdm] package`, and otherwise reads installed ABI data from the flat `cdm.json` at compile time. `cdm_lookup()` performs the registry read at runtime.

### TypeScript app

Use `@parity/product-sdk-contracts` (replaces `@parity/cdm-codegen`):

```ts
import { createChainClient } from "@parity/product-sdk-chain-client";
import { paseo_asset_hub } from "@parity/product-sdk-descriptors/paseo-asset-hub";
import { ContractManager } from "@parity/product-sdk-contracts";
import { SignerManager } from "@parity/product-sdk-signer";
import cdmJson from "./cdm.json";

// Connections route through the host provider (Polkadot Browser / Desktop);
// there is no direct-WebSocket fallback, so no RPC endpoints are configured.
const client = await createChainClient({
    chains: { assetHub: paseo_asset_hub },
});

const signerManager = new SignerManager();
await signerManager.connect();

const manager = ContractManager.fromClient(
    cdmJson, client.raw.assetHub, paseo_asset_hub, { signerManager },
);

const counter = manager.getContract("@org/counter");

// Read (dry-run, no tx)
const { value } = await counter.getCount.query();

// Write (signed tx; uses signerManager's current account, falls back to defaultSigner)
await counter.increment.tx();

// Batchable form (combine with non-contract Asset Hub calls via batchSubmitAndWatch)
const prepared = counter.increment.prepare();
```

Material differences from `@parity/cdm-codegen`:

- `@parity/cdm-codegen`'s `Cdm` is itself a thin wrapper over `ContractManager` (finalized reads and tx waits, throws instead of returning `Result`); using the SDK directly gets `Result` returns and best-block defaults.
- Consumer owns the chain client; the SDK wraps it (rather than constructing one internally).
- `SignerManager` enables dynamic account switching; static `defaultSigner` is a fallback for queries.
- `.prepare()` enables batching with other Asset Hub extrinsics.
- Named error classes: `ContractNotFoundError`, `ContractSignerMissingError`, `ContractDryRunFailedError`.

Build-time codegen (Node-only) — emits typed module augmentation for `manager.getContract(...)`:

```ts
import { generateContractTypes, resolveContractTypeInputs } from "@parity/product-sdk-contracts/codegen";
import { writeFileSync } from "node:fs";

const resolved = await resolveContractTypeInputs([
    { library: "@org/counter", abiPath: "./target/counter.release.abi.json" },
]);
writeFileSync(".cdm/contracts.d.ts", generateContractTypes(resolved));
```

## Implementation references

**Current CDM (this repo):**

- `src/apps/cli/src/commands/{build,deploy,install/index}.ts`
- `src/apps/cli/src/lib/{install-pipeline,deploy-pipeline}.ts`
- `src/lib/contracts/src/{detection,builder,pipeline,deployer,publisher,store,cdm-json,cdm-local-json}.ts`
- `src/lib/cdm/rust-macros/src/lib.rs` — `cdm::import!()` proc-macro
- `src/contract/solidity/src/Registry.sol` — ContractRegistry on-chain contract

**New TypeScript SDK (separate repo, replaces `@parity/cdm-codegen`):**

- `/Users/charleshetterich/code/product-sdk/product-sdk/packages/contracts/src/manager.ts` — `ContractManager`
- `/Users/charleshetterich/code/product-sdk/product-sdk/packages/contracts/src/codegen.ts` — `generateContractTypes`
- `/Users/charleshetterich/code/product-sdk/product-sdk/packages/contracts/README.md` — full API reference

**Solidity build adapters (to lift into `@parity/cdm-builder`):**

- `/Users/charleshetterich/code/playground-cli/src/utils/build/detect.ts` — file-based toolchain detection
- `/Users/charleshetterich/code/playground-cli/src/utils/deploy/contracts.ts` — `compileFoundry`, `compileHardhat`, `extractFoundryBytecode`, `extractHardhatBytecode`, `hexToBytes`, `writeTmpBytecode`
