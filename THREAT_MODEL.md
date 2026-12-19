# Threat model

What the Countersign vault defends against, what it does not, and where each rule lives in [`contracts/vault/src/lib.rs`](contracts/vault/src/lib.rs). Not audited.

## What is protected

The funds the vault holds as a Soroban custom account. Customers' balances are an omnibus position: the contract keeps one balance per asset, and per-customer balances are rebuilt off chain from `to_muxed_id` on deposit events.

## Roles

| Role | Can | Cannot |
|---|---|---|
| Ed25519 key + ML-DSA-65 key (both together) | withdraw by `transfer`, within the policy; change the policy; rotate keys; unfreeze; cancel a recovery | anything with one key alone |
| Guardian | freeze; veto a pending destination or limit raise | move funds, unfreeze, change keys |
| Recovery address | propose new keys, installed after `delay` | move funds; install keys before `delay` or after the current keys cancel |
| Fee payer | pay the transaction fee | move funds or change anything |

`delay`, the guardian and the recovery address are fixed at deploy. The contract has no upgrade function, so no one can replace its code.

## Attacks and what stops them

| Attacker has | Wants to | Result | Where |
|---|---|---|---|
| The Ed25519 key, or a quantum computer that derives it from the public key | withdraw | refused: the ML-DSA-65 signature is checked on every authorization | `__check_auth`, test `stolen_ed25519_key_alone_is_rejected` |
| The ML-DSA-65 key | withdraw | refused: the Ed25519 signature is checked too | test `ml_dsa_key_alone_is_rejected` |
| Both keys | send funds to their own address | refused, `DestinationNotAllowed`. Adding a destination waits `delay` (24 h on the deployed vaults); the guardian can veto it in that time | `check_destination`, `allow`, `veto` |
| Both keys | drain the allowed destinations quickly | at most the daily limit per asset per UTC day; raising the limit waits `delay` and can be vetoed | `spend`, `set_limit` |
| Both keys | sign an `approve`, `burn` or any call other than `transfer` | refused, `NotPermitted` | `__check_auth` |
| Both keys | move an asset with no limit set | refused, `OverDailyLimit` (an asset's limit starts at 0) | test `asset_without_a_limit_cannot_leave` |
| A signed withdrawal, intercepted | change the destination, amount or expiry | the signatures no longer verify; the SDK also refuses before sending | Soroban auth payload, `sdk/test/tamper.test.ts` |
| A signed withdrawal, intercepted | replay it | refused by the Soroban auth nonce and the signature's expiration ledger | protocol |
| The guardian's key | steal funds | cannot; can only freeze, which both keys undo | `freeze`, `unfreeze` |
| The recovery address's key | take over the vault | proposes new keys; they install after `delay` unless the current keys cancel. Someone must watch for the `recovery` event | `start_recovery`, `cancel_recovery` |
| The fee payer's key | anything | nothing; it only pays the fee | protocol |

## Not covered

- **Both keys stolen by someone watching the vault.** They can withdraw up to the daily limit to destinations already on the list, unfreeze after the guardian freezes, rotate the keys and cancel a recovery. The list is meant to hold only the custodian's own accounts (treasury, cold storage, exchange accounts), so this moves funds between them rather than to the thief, but the custodian loses control of the vault. Keep the keys on separate machines and people; the CLI's split signing is built for that.
- **The allowed destinations themselves.** If an allowed account is compromised, funds sent there within the limit are lost. The policy limits where and how fast funds go; it does not secure what is on the other side.
- **Midnight boundary.** The limit is per UTC day, so up to twice the limit can leave across midnight.
- **Key storage.** The SDK and CLI write keys as JSON files. A production custodian would keep them in HSMs or separate signing services; neither is part of this project.
- **Client libraries.** Signing uses `@noble/post-quantum` and `@stellar/stellar-sdk`. A compromised machine can show one withdrawal and sign another. The request file holds the call in plain XDR, so each custodian can decode what they sign, but there is no hardware display.
- **Per-customer balances.** The contract does not track them. A wrong indexer shows wrong balances; it cannot move funds.
- **State expiry.** Storage entries are extended on every use for about 30 days. A vault left unused longer may need its entries restored before the next withdrawal.
- **Host implementation.** ML-DSA-65 verification runs in the Stellar host (CAP-87, Protocol 30). A bug there is outside this contract.
