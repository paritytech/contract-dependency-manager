# @dotdm/cdm

## 0.7.2

### Patch Changes

- Updated dependencies [c168de6]
  - @parity/cdm-builder@6.0.2

## 0.7.1

### Patch Changes

- Updated dependencies [40d4ac0]
  - @parity/cdm-builder@6.0.1

## 0.7.0

### Minor Changes

- 649d426: Upgrade to polkadot-api 3 and the latest product-sdk (contracts 0.11, tx 0.5, chain-client/cloud-storage 0.13, descriptors 0.14, host 0.29). Scaffolded templates now pin the same versions.

  Breaking: signers are papi-3 `TxCreator`s. `prepareSigner*` from `@parity/cdm-env` return the new exported `CdmSigner` type (papi's `CommonSignerTxCreator`). `@parity/cdm-builder`'s `deployContracts({ signer, metadataSigner })` and `MetadataPublisher` take `CdmSigner` instead of `PolkadotSigner`, which papi 3 removed. Any `CommonSignerTxCreator` works, for example one from `getTxCreator` in `polkadot-api/tx-creator` or from `@parity/product-sdk-signer`.

  Breaking for `@parity/cdm-codegen`: `Cdm` now runs on product-sdk's `ContractManager` instead of `@polkadot-api/sdk-ink`, which has no papi-3 release. Queries and successful transactions still resolve at finalized.

  - The `inkSdk` getter is removed. A new optional `descriptor` option defaults to Paseo Asset Hub.
  - When no origin is set explicitly (per call, `defaultOrigin` or `setDefaults({ origin })`), queries and dry-runs use the address of the signer in effect. They used to always use Alice. A `Cdm` configured with only `defaultSigner` now queries as that signer.
  - `.tx()` throws instead of resolving with `ok: false`. Dispatch failures are detected at best-block inclusion.
    - Before submission, a failed or reverted dry-run throws `ContractDryRunFailedError` or `ContractRevertedError`.
    - After submission, failures throw product-sdk-tx's `TxDispatchError`, `TxValidityError` or `TxTimeoutError`. The timeout is 300 s.
    - The `ContractError` and `TxError` classes are re-exported from `@parity/cdm-codegen`, so `instanceof` checks use the same module instance.
  - Query results follow product-sdk's decoding, which matches the generated types.
    - A single named output is the bare value; it was `{ name: value }`.
    - Several unnamed outputs are `{ _0, _1, … }`; they were an array.
    - `bytes`/`bytesN` values are hex strings; they were papi `Binary`.
  - Generated types map Solidity `bytes` to `HexString`; it was `Uint8Array`, which the encoder never accepted. Re-run `cdm install` to regenerate `.cdm` types.
  - Calling a method with the wrong number of arguments now rejects. A trailing `undefined` options argument is still allowed.
  - `TxOpts.gasLimit` and `QueryResult.gasRequired` are typed as a papi `Weight` (`{ ref_time, proof_size }`). The previous `gasLimit` shape was never accepted by the SDK. `QueryResult` gains an `error` field.

  `cdm account map` and `cdm deploy` now map accounts through product-sdk's `ensureContractAccountMapped`, which skips the extrinsic when the account is already mapped.

### Patch Changes

- Updated dependencies [649d426]
  - @parity/cdm-env@3.0.0
  - @parity/cdm-builder@6.0.0
  - @parity/cdm-utils@0.5.1

## 0.6.26

### Patch Changes

- Updated dependencies [3b23b96]
  - @parity/cdm-env@2.4.0
  - @parity/cdm-builder@5.0.1

## 0.6.25

### Patch Changes

- Updated dependencies [f373a8e]
- Updated dependencies [e67c5c7]
  - @parity/cdm-env@2.3.0
  - @parity/cdm-builder@5.0.0
  - @parity/cdm-utils@0.5.0

## 0.6.24

### Patch Changes

- Updated dependencies [8654118]
- Updated dependencies [8654118]
  - @parity/cdm-builder@4.0.0
  - @parity/cdm-env@2.2.0

## 0.6.23

### Patch Changes

- ad53253: Add a `devnet` chain preset for the Paseo testnet Asset Hub (EVM chain id 420420417) wired to the community-operated ContractRegistry at `0x59b0245778917af55224e5f8fb55f7f8d452619f`, using the dedicated devnet descriptors and Bulletin RPC introduced in product-sdk 0.18.0, and clarify that the `paseo` preset targets the paseo-next preview network. Upgrades all `@parity/product-sdk-*` dependencies to the 0.18.0 release set and migrates to its `Result`-based error API (`submitAndWatch`, `batchSubmitAndWatch`, contract `.tx`/`.prepare`, `ensureContractAccountMapped`, cloud-storage `queryJson`).
- Updated dependencies [ad53253]
  - @parity/cdm-env@2.1.0
  - @parity/cdm-builder@3.2.0

## 0.6.22

### Patch Changes

- 79fbc58: Refresh Product SDK packages to the 0.17 release line and align `polkadot-api` with the SDK's required version so contract runtime types resolve against a single PAPI instance.
- Updated dependencies [79fbc58]
  - @parity/cdm-env@2.0.8
  - @parity/cdm-builder@3.1.9

## 0.6.21

### Patch Changes

- Updated dependencies [40f6516]
  - @parity/cdm-env@2.0.7
  - @parity/cdm-builder@3.1.8

## 0.6.20

### Patch Changes

- Updated dependencies [02c7e06]
  - @parity/cdm-builder@3.1.7

## 0.6.19

### Patch Changes

- Updated dependencies [083bc41]
  - @parity/cdm-env@2.0.6
  - @parity/cdm-builder@3.1.6

## 0.6.18

### Patch Changes

- Updated dependencies [9f40bc9]
  - @parity/cdm-env@2.0.5
  - @parity/cdm-builder@3.1.5

## 0.6.17

### Patch Changes

- 1ec36d8: Rename CDM workspace packages from the `@dotdm/*` scope to `@parity/cdm-*`.
- Updated dependencies [1ec36d8]
  - @parity/cdm-builder@3.1.4
  - @parity/cdm-env@2.0.4
  - @parity/cdm-utils@0.4.1

## 0.6.16

### Patch Changes

- Updated dependencies [6eccbfa]
  - @dotdm/contracts@3.1.3
  - @dotdm/env@2.0.3

## 0.6.15

### Patch Changes

- Updated dependencies [01d23ce]
  - @dotdm/env@2.0.2
  - @dotdm/contracts@3.1.2

## 0.6.14

### Patch Changes

- Updated dependencies [002400b]
  - @dotdm/env@2.0.1
  - @dotdm/contracts@3.1.1

## 0.6.13

### Patch Changes

- Updated dependencies [6339b1a]
  - @dotdm/contracts@3.1.0

## 0.6.12

### Patch Changes

- Updated dependencies [b1a6671]
  - @dotdm/contracts@3.0.0
  - @dotdm/env@2.0.0
  - @dotdm/utils@0.4.0

## 0.6.11

### Patch Changes

- Updated dependencies [98f96e8]
  - @dotdm/contracts@2.2.1

## 0.6.10

### Patch Changes

- Updated dependencies [9635da9]
  - @dotdm/contracts@2.2.0

## 0.6.9

### Patch Changes

- Updated dependencies [83696a6]
  - @dotdm/contracts@2.1.3
  - @dotdm/env@1.0.6
  - @dotdm/utils@0.3.2

## 0.6.8

### Patch Changes

- Updated dependencies [c12538f]
  - @dotdm/env@1.0.5
  - @dotdm/contracts@2.1.2

## 0.6.7

### Patch Changes

- Updated dependencies [40949ac]
  - @dotdm/contracts@2.1.1

## 0.6.6

### Patch Changes

- Updated dependencies [ff4acdd]
  - @dotdm/contracts@2.1.0

## 0.6.5

### Patch Changes

- Updated dependencies [d2867e3]
  - @dotdm/contracts@2.0.4

## 0.6.4

### Patch Changes

- Updated dependencies [32ed48b]
  - @dotdm/env@1.0.4
  - @dotdm/contracts@2.0.3

## 0.6.3

### Patch Changes

- 0ef910a: Update CDM's Paseo preset to Paseo Next v2 and upgrade product-sdk packages to the 0.4 release line. Contract registry handles now pass product-sdk descriptors into the 0.4 contract runtime factories, and batched registry publishes await async `.prepare()` calls.

  The Paseo preset now points at the ContractRegistry deployed on Paseo Next v2, and `make deploy-registry` refreshes local package builds before running the deployment script. Re-running `deploy-registry` exits successfully when the selected registry is already deployed.

- Updated dependencies [0ef910a]
  - @dotdm/contracts@2.0.2
  - @dotdm/env@1.0.3

## 0.6.2

### Patch Changes

- 11c7611: Make the ContractRegistry address part of CDM network target selection again, including cdm.json target hashing, build-time registry embedding, deploy/install registry resolution, and preview-net presets.
- e159d8e: Update CDM packages and templates to the latest published product-sdk packages, including the new paseo/preview-net descriptor split for Asset Hub and Bulletin.
- Updated dependencies [11c7611]
- Updated dependencies [e159d8e]
  - @dotdm/contracts@2.0.1
  - @dotdm/env@1.0.2

## 0.6.1

### Patch Changes

- 9ca61eb: Re-release CDM after the previous npm publish left `@dotdm/contracts@2.0.0` unpublished.

## 0.6.0

### Minor Changes

- a26d3ca: Migrate CDM runtime and templates from `@polkadot-apps` packages to the published `@parity/product-sdk` packages.

  `@dotdm/contracts` now uses product-sdk contracts for registry contract handles and `.prepare()` calls, product-sdk bulletin for metadata publishing, and product-sdk-compatible CID precomputation.

  `@dotdm/cdm` now emits product-sdk contract module augmentations for `.cdm/contracts.d.ts`.

  `@dotdm/env` now uses product-sdk descriptors for CDM chain connections.

  `@dotdm/cli` now installs and deploys through the product-sdk-backed runtime path.

### Patch Changes

- Updated dependencies [a26d3ca]
  - @dotdm/contracts@2.0.0
  - @dotdm/env@1.0.1

## 0.5.8

### Patch Changes

- Updated dependencies [3294d7f]
  - @dotdm/contracts@1.1.1

## 0.5.7

### Patch Changes

- Updated dependencies [11c598b]
  - @dotdm/contracts@1.1.0

## 0.5.6

### Patch Changes

- Updated dependencies [8adb0a9]
  - @dotdm/contracts@1.0.1

## 0.5.5

### Patch Changes

- Updated dependencies [428a9a6]
- Updated dependencies [5c2884c]
  - @dotdm/contracts@1.0.0
  - @dotdm/env@1.0.0

## 0.5.4

### Patch Changes

- Updated dependencies [842d557]
  - @dotdm/contracts@0.4.0
  - @dotdm/env@0.3.2

## 0.5.3

### Patch Changes

- Updated dependencies [bf1003a]
  - @dotdm/contracts@0.3.2

## 0.5.2

### Patch Changes

- 6e9633a: Fix Node.js ESM compatibility by switching library builds from tsc to tsup. Compiled output now includes proper .js extensions on relative imports, making packages work in both bundler and Node.js ESM environments.
- Updated dependencies [6e9633a]
  - @dotdm/env@0.3.1
  - @dotdm/utils@0.3.1
  - @dotdm/contracts@0.3.1

## 0.5.1

### Patch Changes

- dc7f2f8: Add browser-specific entry point to avoid bundling Node.js-only dependencies (fs, path, child_process) in browser builds

## 0.5.0

### Minor Changes

- 8e1c421: Use CREATE2 for deterministic contract addresses and universal registry

  Deploy all CDM contracts with CREATE2 so every contract gets the same address on every chain. Salt is derived from the CDM package name via blake2b. Establish a universal REGISTRY_ADDRESS constant and remove all per-chain registry configuration.

  **Breaking changes:**

  - Removed `--registry-address` CLI flag from build, deploy, and install commands
  - Removed `registry` field from `CdmJsonTarget` and `cdm.json` schema
  - Removed `registryAddress` from `ChainPreset`
  - `computeTargetHash` no longer accepts a registry address parameter — target hashes will change, requiring `cdm install` to be re-run
  - Removed `CONTRACTS_REGISTRY_ADDR` env var requirement from build command

  **Other changes:**

  - Added `computeDeploySalt` to `@dotdm/contracts`
  - Added `REGISTRY_ADDRESS` constant to `@dotdm/utils` and re-exported from `@dotdm/env` and `@dotdm/contracts`
  - Removed HIDDEN_CONTRACTS patch from frontend (disputes and reputation now visible)
  - Updated template cdm.json files and documentation

### Patch Changes

- Updated dependencies [8e1c421]
  - @dotdm/utils@0.3.0
  - @dotdm/contracts@0.3.0
  - @dotdm/env@0.3.0

## 0.4.0

### Minor Changes

- 0220329: Add `cdm.setDefaults({ origin, signer })` to mutate defaults in-place. All existing contract handles automatically use the new defaults on subsequent calls — no need to recreate `cdm` or contract handles when switching accounts.

## 0.3.10

### Patch Changes

- fee0ba2: Patch bump to trigger CI release pipeline
- Updated dependencies [fee0ba2]
  - @dotdm/utils@0.2.7
  - @dotdm/env@0.2.8
  - @dotdm/contracts@0.2.10

## 0.3.9

### Patch Changes

- 8102a92: Patch bump to trigger CI release pipeline
- Updated dependencies [8102a92]
  - @dotdm/utils@0.2.6
  - @dotdm/env@0.2.7
  - @dotdm/contracts@0.2.9

## 0.3.8

### Patch Changes

- 7f93a67: Patch version bump for all packages.
- Updated dependencies [7f93a67]
  - @dotdm/utils@0.2.5
  - @dotdm/env@0.2.6
  - @dotdm/contracts@0.2.8

## 0.3.7

### Patch Changes

- b4a9361: Patch version bump for all packages.
- Updated dependencies [b4a9361]
  - @dotdm/utils@0.2.4
  - @dotdm/env@0.2.5
  - @dotdm/contracts@0.2.7

## 0.3.6

### Patch Changes

- Updated dependencies [64993ba]
  - @dotdm/contracts@0.2.6

## 0.3.5

### Patch Changes

- Updated dependencies [214fa72]
  - @dotdm/env@0.2.4
  - @dotdm/contracts@0.2.5

## 0.3.4

### Patch Changes

- 7507475: Add json-target-spec to .cargo/config.toml for newer nightly Rust compatibility
- Updated dependencies [7507475]
  - @dotdm/utils@0.2.3
  - @dotdm/contracts@0.2.4
  - @dotdm/env@0.2.3

## 0.3.3

### Patch Changes

- ef832d0: updated template
- Updated dependencies [ef832d0]
  - @dotdm/utils@0.2.2
  - @dotdm/contracts@0.2.3
  - @dotdm/env@0.2.2

## 0.3.2

### Patch Changes

- Updated dependencies [84038ac]
  - @dotdm/contracts@0.2.2
  - @dotdm/utils@0.2.1
  - @dotdm/env@0.2.1

## 0.3.1

### Patch Changes

- Updated dependencies [ad38eee]
  - @dotdm/utils@0.2.0
  - @dotdm/env@0.2.0
  - @dotdm/contracts@0.2.1

## 0.3.0

### Minor Changes

- 8173c6e: Make @dotdm/cdm browser-compatible with self-contained cdm.json

  - cdm.json now embeds resolved contract data (ABI, address, version, metadataCid) in a `contracts` field, populated by `cdm install`
  - New browser-safe Cdm class reads from in-memory cdm.json instead of ~/.cdm/ filesystem
  - Added `browser` conditional export so bundlers (Vite/webpack/esbuild) pick the right entry
  - CdmJson `dependencies` type widened to `number | string` for JSON import compatibility
  - Reverted @dotdm/contracts to single `.` export (subpath exports no longer needed)
  - TypeScript codegen now reads ABIs from cdm.json instead of resolving from disk

### Patch Changes

- Updated dependencies [8173c6e]
  - @dotdm/contracts@0.2.0

## 0.2.3

### Patch Changes

- c534754: Fix ws-provider import path from `polkadot-api/ws-provider/node` to `polkadot-api/ws-provider`

## 0.2.2

### Patch Changes

- Updated dependencies [00add1d]
  - @dotdm/env@0.1.3
  - @dotdm/contracts@0.1.4

## 0.2.1

### Patch Changes

- 31a8e60: Allow `TxOpts.origin` to override the dry-run caller address, fixing gas estimation failures when a non-Alice wallet signs transactions with caller-dependent assertions.

## 0.2.0

### Minor Changes

- af2bb25: Add `value`, `gasLimit`, and `storageDepositLimit` to `TxOpts`, enabling payable contract method calls and custom gas/storage configuration through CDM's `.tx()` and `.query()` wrappers.

## 0.1.3

### Patch Changes

- c81cf62: Fix readCdmJson to accept both file paths and directory paths. Default signer and origin to Alice in createCdm().
- Updated dependencies [c81cf62]
  - @dotdm/contracts@0.1.3

## 0.1.2

### Patch Changes

- 996baee: Move papi descriptors into publishable @dotdm/descriptors package so external npm consumers can resolve chain descriptor imports
- Updated dependencies [996baee]
  - @dotdm/env@0.1.2
  - @dotdm/contracts@0.1.2

## 0.1.1

### Patch Changes

- d0f0c48: fix: release pipeline configuration
- Updated dependencies [d0f0c48]
  - @dotdm/env@0.1.1
  - @dotdm/contracts@0.1.1

## 0.1.0

### Minor Changes

- eee9eb3: Initial public release of @dotdm packages.

### Patch Changes

- Updated dependencies [eee9eb3]
  - @dotdm/env@0.1.0
  - @dotdm/contracts@0.1.0
