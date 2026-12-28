# Threat model

What the Countersign vault defends against, what it does not, and where each rule lives in [`contracts/vault/src/lib.rs`](contracts/vault/src/lib.rs) and [`contracts/role/src/lib.rs`](contracts/role/src/lib.rs). Not audited.

## What is protected

The funds the vault holds as a Soroban custom account. Customers' balances are an omnibus position: the contract keeps one balance per asset, and each customer's deposits are rebuilt off chain from `to_muxed_id` on deposit events. Withdrawals carry no customer id.

## Roles

| Role | Can | Cannot |
|---|---|---|
| Ed25519 key + ML-DSA-65 key (both together) | withdraw by `transfer` of the vault's own funds, within the policy; change the policy; rotate keys and cancel a recovery while not frozen; ask to unfreeze, which applies after `delay` | anything with one key alone; rotate, cancel a recovery, add a destination, raise a limit or unfreeze at once while frozen |
| Guardian | freeze (which also cancels a waiting unfreeze); veto a pending destination, limit raise or recovery; replace the recovery address, only together with both vault keys | move funds, unfreeze, change keys |
| Recovery address | propose new keys, installed after `delay`; replace the guardian, only together with both vault keys | move funds; install keys before `delay`, or after the current keys or the guardian cancel |
| Fee payer | pay the transaction fee | move funds or change anything |

`delay` (more than 0, at most 30 days) is fixed at deploy; the guardian and the recovery address must differ. The vault accepts any Stellar address for these two roles. The demo and the CLI (given a `.json` of public keys) deploy each as a `countersign-role` account, which needs its own Ed25519 and ML-DSA-65 signatures. **A plain `G…` account in either role is quantum-vulnerable**: whoever forges the recovery address's signature can propose their own keys. The contract has no upgrade function, so no one can replace its code.

## Attacks and what stops them

| Attacker has | Wants to | Result | Where |
|---|---|---|---|
| The Ed25519 key, or a quantum computer that derives it from the public key | withdraw | refused: the ML-DSA-65 signature is checked on every authorization | `__check_auth`, test `stolen_ed25519_key_alone_is_rejected` |
| A quantum computer that derives the Ed25519 keys of the guardian and the recovery address | propose their own keys, or freeze and veto | refused when the roles are `countersign-role` accounts: ML-DSA-65 is checked there too | `contracts/role`, `npm run demo` ("recovery's Ed25519 key alone") |
| The ML-DSA-65 key | withdraw | refused: the Ed25519 signature is checked too | test `ml_dsa_key_alone_is_rejected` |
| Both keys | send funds to their own address | refused, `DestinationNotAllowed`. Adding a destination waits `delay` (24 h on the deployed vaults); the guardian can veto it in that time | `check_destination`, `allow`, `veto` |
| Both keys | send to an approved exchange account under their own muxed id | refused, `DestinationNotAllowed`: a muxed address needs its own approval | test `muxed_destination_needs_its_own_approval` |
| Both keys | drain the allowed destinations quickly | at most the daily limit per asset per UTC day; raising the limit waits `delay` and can be vetoed | `spend`, `set_limit` |
| Both keys | sign an `approve`, `burn` or any call other than `transfer` | refused, `NotPermitted` | `__check_auth` |
| A contract that asks for the vault's authorization | move someone else's funds in the vault's name | refused, `NotPermitted`: `from` must be the vault | test `transfer_of_someone_elses_funds_is_refused` |
| Both keys | split a withdrawal into several transfers in one authorization | they add up against the same daily limit | test `transfers_in_one_authorization_share_the_daily_limit` |
| Both keys, after the guardian freezes | unfreeze, rotate the keys, or cancel the recovery that would replace them | rotate and cancel are refused, `Frozen`; unfreezing is refused while a recovery waits, `RecoveryPending`, and otherwise applies after `delay`, which a new freeze cancels. The recovery address installs new keys after `delay` | test `stolen_keys_cannot_outrun_a_freeze_and_a_recovery` |
| Both keys, with an unfreeze already waiting when the recovery starts | let it open the vault before the new keys install | the recovery cancels the waiting unfreeze | test `a_recovery_cancels_an_unfreeze_requested_before_it` |
| Both keys, after the guardian freezes | queue a new destination or a higher limit, to have it ready when the vault opens | refused, `Frozen` | `allow`, `set_limit`, test `a_frozen_vault_accepts_no_policy_change` |
| Both keys, after the guardian freezes | remove every destination and zero the limits, so the owners stay shut out after the recovery | refused, `Frozen`: a frozen vault accepts no policy change | `disallow`, `set_limit`, same test |
| Both keys | move an asset with no limit set | refused, `OverDailyLimit` (an asset's limit starts at 0) | test `asset_without_a_limit_cannot_leave` |
| A signed withdrawal, intercepted | change the destination, amount or expiry | the signatures no longer verify; the SDK also refuses before sending | Soroban auth payload, `sdk/test/tamper.test.ts` |
| A signed withdrawal, intercepted | replay it | refused by the Soroban auth nonce and the signature's expiration ledger | protocol |
| The guardian's key | steal funds | cannot; can freeze, which both keys undo after `delay`, and veto changes and recoveries. The vault's keys and the recovery address together replace a hostile guardian at once | `replace_guardian`, test `keys_and_recovery_together_replace_a_hostile_guardian` |
| The recovery address's key | take over the vault | proposes new keys; they install after `delay` unless the current keys (when not frozen) or the guardian cancel. Someone must watch for the `recovery` event. An address that keeps proposing is replaced at once by the vault's keys and the guardian together | `start_recovery`, `cancel_recovery`, `replace_recovery`, tests `guardian_vetoes_a_recovery`, `keys_and_guardian_together_replace_a_hostile_recovery_address` |
| The fee payer's key | anything | nothing; it only pays the fee | protocol |

## Not covered

- **Both keys stolen, before anyone notices.** Until the guardian freezes, the thief can withdraw up to the daily limit to destinations already on the list, and can rotate the keys. The list is meant to hold only the custodian's own accounts (treasury, cold storage, exchange accounts), so this moves funds between them rather than to the thief. That lasts for one `delay`: the thief can also ask for a destination of their own, or a higher limit, and if nobody vetoes it in that time (24 h on the deployed vaults) it applies, and they can withdraw to themselves unless the vault is frozen. Someone has to watch the vault's `allowed`, `limit` and `rotated` events; this project has no alerting. After a freeze the recovery address takes the vault back. Keep the keys on separate machines and people; the CLI's split signing is built for that.
- **Guardian and recovery address both compromised.** Together they can install new keys without the current ones. Keep them with different parties.
- **Both vault keys and the recovery address compromised.** Together they can replace the guardian, and then nothing vetoes them. A recovery address kept offline makes this the hardest combination to collect.
- **Both vault keys and the guardian compromised.** Together they can replace the recovery address, and then nobody can take the vault back. Withdrawals still go only to approved destinations within the limit, but new ones apply after `delay` with no veto. Do not keep the guardian's keys with the vault's.
- **Changes queued before a freeze.** A destination or limit raise asked for before the guardian froze still matures after its `delay`, frozen or not. It is usable only once the vault opens; the guardian should veto it as well as freeze.
- **Time closed.** With a 24 h `delay`, any freeze, even a false alarm, stops withdrawals for at least 24 hours. After a theft it is at least 48: 24 for the recovery, then 24 for the unfreeze, which cannot be asked for while a recovery waits. A destination the thief removed before the freeze takes 24 more. Keep enough in the hot wallet to last through a freeze, and set the daily limit for a bad day, because a higher one also waits 24 hours.
- **A veto that comes too late.** A veto stops a change that is still waiting. Once the change has applied, the call still succeeds and emits `vetoed`, but the destination or limit stays. A guardian who is unsure should freeze first, then check `allowed_from` or `policy`; both vault keys can then remove it once the vault opens.
- **Losing keys twice.** One lost vault key is what the recovery address is for. If the recovery address's keys are lost too, or a hostile guardian vetoes every recovery, nothing can move the funds again: replacing either role needs both vault keys. Any way around this would also serve a thief.
- **A wrong address in a role.** The contract only checks that the guardian and the recovery address differ, not that anyone controls them. Check them before deploying or replacing.
- **A new signature scheme.** The vault is fixed at Ed25519 and ML-DSA-65. If either has to be replaced, funds move to a new vault under this one's policy.
- **The rest of the network.** Validators sign consensus with Ed25519, and an asset issued by an ordinary account depends on that account's keys. Neither is in this vault's hands.
- **The mainnet vaults** are evidence, not a custody set-up: one person made and holds every key, guardian and recovery included. The first one, `CCB4KVYO…TKTN`, also runs an earlier version, before the freeze locks: there, both keys can still unfreeze, rotate and cancel a recovery at once, its guardian and recovery are plain Ed25519 accounts, and an approved account there covers all its muxed ids.
- **The allowed destinations themselves.** If an allowed account is compromised, funds sent there within the limit are lost. The policy limits where and how fast funds go; it does not secure what is on the other side.
- **Midnight boundary.** The limit is per UTC day, so up to twice the limit can leave across midnight.
- **Key storage.** The SDK and CLI write keys as JSON files. A production custodian would keep them in HSMs or separate signing services; neither is part of this project.
- **Client libraries.** Signing uses `@noble/post-quantum` and `@stellar/stellar-sdk`. A compromised machine can show one withdrawal and sign another. The CLI's `sign` recomputes the payload and shows the amount, destination and expiry it authorizes, so a request file altered on the way is caught; a compromised signing machine is not, and there is no hardware display.
- **Per-customer balances.** The contract does not track them. The SDK adds up deposits per customer; what each customer has been paid is the custodian's own books. A wrong indexer shows wrong balances; it cannot move funds.
- **State expiry.** When the vault keys sign or new keys are installed, the entries that call uses are extended to about 30 days if they have less than about 7 left, and otherwise stay as they are. So an entry can lapse a little over 7 days after its last use. A freeze or a proposed recovery does not extend the vault's entries. A transaction can restore lapsed entries as it runs (CAP-66), at a higher fee. The guardian and the recovery address are idle by design: extend all three on a schedule, so an emergency call does not depend on a restore. Anyone can extend or restore them; it needs none of the keys.
- **New keys nobody holds.** The vault does not ask for proof that someone holds the keys a rotation or a recovery installs. After a rotation to the wrong public keys, the recovery address can still propose the right ones.
- **Host implementation.** ML-DSA-65 verification runs in the Stellar host (CAP-87, Protocol 30). CAP-87 says the library behind it has not had an independent audit of a stable release. A bug there is outside this contract; if it let forged ML-DSA-65 signatures through, the Ed25519 signature would still be required.
