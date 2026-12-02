# Migrating a CDM consumer to CDM v2

Date: 2026-12-02

Audience: an engineer or implementation agent moving a project from the previous CDM (numeric versions, one address per deploy) to CDM v2 (semver versions, one stable address per name).

Until CDM v2 merges to `main` it lives on the `versioned-proxies` branch, and its CLI is installed from that branch's pull-request build. The sections "Any project" apply to every consumer; the sections after it are specific to `playground-app`, `seity` and `contract-developer-tools`.

## What changed

- **A new registry on Paseo.** The `paseo` preset points at `0x4561d89e1134f970e1a4ebaff437b80dde2a4522`. It started empty. The previous registry, `0xc1a73a4f93fde65b1cb1680baead248073566cb0`, is still on chain but unmaintained, and nothing was carried over.
- **Names are first come, first served.** The first account to publish a name owns it. Publish with the account that should own the name.
- **One stable address per name.** The first publish of a name creates a proxy for it. Every later version is served from that same address and the same storage. `cdm.json` and `getAddress(name)` give the proxy address.
- **Versions are semver.** A Rust contract's version is its crate's `package.version` (strict `X.Y.Z`); a Solidity contract's is the `:X.Y.Z` suffix of its `@custom:cdm` tag. `cdm deploy` publishes a contract only when its version is above the registry's latest, and skips it otherwise.
- **Constructors do not set up state.** An implementation's constructor writes to the implementation's own storage, which nobody reads. State set-up moves to an initialization file that runs once, in the proxy's storage, inside the publish of its version.
- **`cdm.json` versions are strings.** `contracts.<name>.version` is `"1.2.3"`, not `2`. A `cdm.json` with numeric versions is rejected by `cdm::import!`; reinstall to regenerate it.
- **Registry methods changed.** `getAddressAtVersion`, `getMetadataUriAtVersion`, `publishLatest` and `adminImportContracts` are gone. `getAddress(string)` and `getMetadataUri(string)` are unchanged.

## Any project

### 1. Install the CDM v2 CLI

```bash
curl -fsSL https://raw.githubusercontent.com/paritytech/contract-dependency-manager/versioned-proxies/install.sh | CDM_TAG=cdm-cli-dev-pr-76 bash
```

- The `cdm-cli-dev-pr-76` build is replaced on every push to the pull request. Reinstall to pick up changes.
- A plain `cdm update` installs the latest release from `main`, which is the previous CDM. Use `cdm update --tag cdm-cli-dev-pr-76`.
- CI that installs the CLI from `main/install.sh` with no tag gets the previous CDM. Pin `CDM_TAG` there too.

### 2. Point the Rust CDM crates at the CDM v2 branch

Projects that use `cdm::import!` depend on the `cdm` and `pvm-cdm` crates by git. Until the merge, they need the branch:

```toml
cdm = { git = "https://github.com/paritytech/contract-dependency-manager", branch = "versioned-proxies" }
pvm-cdm = { git = "https://github.com/paritytech/contract-dependency-manager", branch = "versioned-proxies" }
```

The macro on `main` reads numeric versions from `cdm.json` and fails on the semver strings the CDM v2 CLI writes. Projects scaffolded with `cdm template` have `branch = "main"` in these two lines and need the same edit. Change both back to `main` after the merge.

### 3. Give every contract a version

- Rust: set `version` in the crate's `Cargo.toml` (or the workspace version it inherits) to the version to publish, for example `0.1.0`.
- Solidity: `/// @custom:cdm @yourorg/name:0.1.0`.

To ship a change later, raise the version and run `cdm deploy` again.

### 4. Move constructor state into an initialization

For each contract whose constructor writes state the contract later relies on, add `<crate>/initializations/<version>.rs`, where `<version>` is the version being published. No `Cargo.toml` entry is needed.

```rust
// contracts/mycontract/initializations/0.1.0.rs
#![cfg_attr(not(feature = "abi-gen"), no_main, no_std)]

#[pvm_contract_sdk::contract(allocator = "pico", allocator_size = 1024)]
mod mycontract_init_0_1_0 {
    use pvm_contract_sdk::{Address, Lazy};

    // The contract's storage fields, same names, types and order.
    pub struct MyContractInit {
        admin: Lazy<Address>,
    }

    impl MyContractInit {
        /// `from` is the previously-latest version key (0 on a first publish);
        /// `owner` is the name's registry owner.
        #[pvm_contract_sdk::method]
        pub fn initialize(&mut self, _from: u128, owner: Address) {
            self.admin.set(&owner);
        }
    }
}
```

- The struct is the file's own copy of the contract's storage layout. `cdm deploy` compares it with the implementation's layout and refuses to deploy on a mismatch.
- `owner` is the account that owns the name in the registry, which on a first publish is the publisher. A constructor that stored its caller as an admin becomes `initialize` storing `owner`.
- The file runs only when exactly its version is published. A constructor may stay in the contract, but nothing it writes is visible through the proxy.
- Solidity: `initializations/<Contract>/<version>.sol`, a contract that inherits the implementation and exposes `initialize(uint128, address)`.

### 5. Publish

The publishing account needs funds on Asset Hub, a mapped contract account (`cdm account map -n paseo`), and a current storage authorization on the Bulletin chain. An expired authorization fails the metadata upload with `Invalid.Payment`; renew it at <https://paritytech.github.io/polkadot-bulletin-chain/authorizations?tab=faucet>.

```bash
cdm deploy -n paseo
```

The first publish of each name creates its proxy and makes the publisher its owner.

Check the result of each contract's row. A contract is registered on Asset Hub while its metadata is still uploading to Bulletin. If that upload fails or times out, the version stays registered with metadata nobody can fetch, and a second `cdm deploy` skips it as already published. `cdm i` of that package then fails. The way out is to raise the patch version and deploy again.

### 6. Regenerate `cdm.json`

```bash
cdm i -n paseo
```

Commit the result. `registry` is the new registry address, every `version` is a semver string, and every `address` is a proxy address that will not change again.

- Keep `dependencies` values as `"latest"` when the app resolves contracts with `@parity/product-sdk-contracts`: for any other value that library calls `getAddressAtVersion`, which the new registry does not have. Check this against the version of the library in use.
- Code that typed a CDM version as a number needs `string`.

### 7. Move state once

A proxy starts with empty storage. State held by the old deployments (anything the app wrote into them) does not follow. Export it from the old addresses and import it into the new ones, once. After that, a new version keeps the address and the storage, so per-deploy state migration is no longer needed.

### 8. Update whatever pinned the old addresses

Search for the old contract addresses and the old registry address in source, scripts, CI, docs and in other repositories that allow-list or mirror them.

## playground-app

State of `main` at `9d97d33` (2026-11-06).

- **Depends on** only its own packages: `@w3s/playground-registry`, `@w3s/playground-identity`, `@w3s/playground-open-verifier`. It needs no shared system contract and has no `cdm::import!`, so step 2 does not apply.
- **Publishes** those three from `contracts/registry`, `contracts/identity`, `contracts/open-verifier`, all on the workspace version `0.1.0`.
- **In the old registry** the three names are owned by `0x534507665bce7715a2894dec797e17e337a3d2e6`. Publish to the new registry with the same key before anyone else takes the names.

Steps:

1. Pin the CLI in `.github/workflows/deploy-contracts.yml` (both install steps) and `DEPLOY.MD` to `CDM_TAG=cdm-cli-dev-pr-76`.
2. Add `initializations/0.1.0.rs` to each of the three crates. Each constructor is `let c = self.caller_addr(); self.sudo.set(&c);` and `sudo` gates every admin call, so each `initialize` sets `sudo` to `owner`. Copy each contract's full storage struct into its file.
3. Export state from the current deployments with the repo's export script, before publishing.
4. Run the first `cdm deploy -n paseo` with the owning key. Skip the workflow's `cdm i` before it: the names do not exist in the new registry yet, so an install has nothing to resolve.
5. Run `cdm i -n paseo` and commit `cdm.json`.
6. Run `scripts/post-deploy.ts`, then import the exported state.
7. Rework the workflow: run `cdm i` after `cdm deploy` (deploy no longer rewrites `cdm.json`), and remove the export/import that runs on every deploy. The header comment "cdm deploy creates a NEW contract instance each time" stops being true: a version bump keeps the address.
8. Update the addresses pinned outside the repo: the individuality runtime's `PLAYGROUND_REGISTRY_ADDRESSES` allow-list and the `paritytech/playground-cli` manifest, plus `STAGING_ADDR` in `scripts/check-migration.ts` and the smoke-test scripts.

Open points:

- The pinned `pvm-contract-sdk` revision (`076374c`) may predate storage-layout output for auto-numbered fields. Without layouts the deploy-time layout check is skipped with a warning. Moving to a current SDK revision restores it.
- The `w3s` and `summit` presets named in the docs do not exist in this CLI (`polkadot`, `paseo`, `devnet`, `local` do). Use explicit `--assethub-url`, `--bulletin-url` and `--registry-address` for other networks.

## seity

State of `dev` at `6d01d05` (2026-11-06).

- **Depends on** nothing in a CDM registry. `app/cdm.json` is written by hand, with `@seity/registry` at a hardcoded address, and the app never asks a registry for it.
- **Publishes** nothing through CDM. `seity-registry` (`@seity/registry`, `0.1.0`) is deployed by `registry/scripts/deploy.ts`. Its constructor is empty, so it needs no initialization.
- **No CDM CLI** runs in CI.

Nothing breaks. Two optional changes:

1. In `app/cdm.json`, write the version as `"0.1.0"` so the file matches the new shape.
2. To publish `@seity/registry` through CDM: install the CDM v2 CLI, run `cdm deploy -n paseo`, then update the address in `app/src/chain/network.ts`, `profile-core/src/constants.ts`, `app/cdm.json` and `registry/deployments/`. The proxy is a new address with empty storage, and the repo has no export/import tooling.

The `packages/kvrecord` submodule calls `cdm build` only; it needs the CDM v2 CLI and nothing else unless it starts publishing `@kvrecord/registry`.

## contract-developer-tools

State of `main` at `de32394` (2026-06-08). These are the shared contracts: `@polkadot/contexts`, and `@polkadot/profiles`, `@polkadot/threads`, `@mock/reputation`, `@mock/disputes`, which all depend on it.

- **Neither consumer above needs them today**, and they were not in the previous Paseo registry.
- **They cannot be published as they are.** The repo still builds against the legacy contract SDK (`pvm_contract`, branch `charles/cdm-integration`); `specs/migrations-guides/2026-05-27.md` covers that port, and it comes first.
- **Four of them need an initialization.** Each of profiles, threads, reputation and disputes stores the contexts address in its constructor, and every gated write requires it. After the SDK port, each needs `initializations/0.1.0.rs` that stores the address of `@polkadot/contexts`, or must look it up on each call.
- **Publish order:** `@polkadot/contexts` first.
- **Stale in the repo:** `cdm.json` names an older registry and numeric versions, `scripts/register-dotns.ts` calls `publishLatest`, and the disputes frontend hardcodes registry addresses.
- **Data:** contexts are registered first come, first served, so applications register their context ids again.
