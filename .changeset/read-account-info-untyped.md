---
"@parity/cdm-builder": patch
"@parity/cdm-cli": patch
---

Read `Revive.AccountInfoOf` without the typed descriptors, so deploys work on a runtime whose account type has a variant the descriptors do not know (EIP-7702 delegated accounts). `contractCodeHash(client, address)` is exported.
