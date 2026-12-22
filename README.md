# Countersign

**Steal both keys. You still can't rob it.** Quantum-safe custody for exchanges and custodians on Stellar.

Try it: [make a vault on testnet and rob it from your browser](https://countersign-vault.vercel.app/#sandbox), about a minute, no wallet needed. Or run the whole walkthrough: `cd sdk && npm install && npm run demo`.

One Soroban vault holds every customer's funds:

- **Deposits (CAP-84).** Each customer gets a muxed deposit address: the vault's contract id plus a 64-bit customer id (`W…`). The transfer event names the customer (`to_muxed_id`), so balances per customer come straight from chain events. No account per customer, no reserves.
- **Withdrawals (CAP-87).** The vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same payload, both verified on chain (`ed25519_verify`, `ml_dsa_65_verify`, Protocol 30).
- **Policy, on chain.** Both signatures are not enough on their own. A withdrawal must also go to an approved destination, fit a daily limit and find the vault open. Loosening the policy waits 24 hours; a guardian can freeze the vault and veto changes but never move funds; a recovery address can install new keys after the delay. If both keys are stolen, the guardian's freeze holds: while frozen the keys cannot rotate, cancel a recovery or unfreeze at once.

Built for Stellar Hacks: Full Orbit (2026). **Testnet and a small mainnet deployment; not audited.** Live site: https://countersign-vault.vercel.app

## Why

**The problem.** Exchanges keep customer funds in omnibus wallets guarded by Ed25519 keys: one key, or a threshold of several. A quantum computer that breaks Ed25519 can forge every one of those signatures and empty the wallet, and today's funds are already exposed: addresses and public keys are on the ledger for anyone to record now and attack later. Key theft is the same failure without the quantum computer.

**Who it is for.** Custodians, exchanges, wallets and treasuries on Stellar that hold funds for many customers and have to answer "what happens if the key leaks?" to auditors and regulators.

**How a custodian adopts it.** A pilot runs next to the existing hot wallet: one vault, the custodian's own treasury as the only destination, a small daily limit. The Ed25519 key stays wherever the custodian keeps keys today; the ML-DSA-65 key lives in a second signing service run by other people, and the CLI's `prepare` / `sign` / `submit` is that handoff. Any Stellar asset works through its asset contract, USDC included, with its own daily limit. Customers get a `W…` deposit address instead of an address and a memo, and the indexer credits them from `to_muxed_id`; the sending wallet has to support `W…` addresses, which are as new as Protocol 30. The custodian pays the fees: about 18 XLM once to upload and deploy, then about 0.035 XLM a withdrawal.

**Why now.** Protocol 30 added on-chain ML-DSA-65 verification (CAP-87) and muxed contract addresses (CAP-84). Before it, a post-quantum vault with per-customer deposit addresses could not be built on Stellar. NIST standardised ML-DSA in 2024, and [NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) marks quantum-vulnerable signatures such as EdDSA deprecated after 2030 and disallowed after 2035, so custodians are planning the move now. Stellar's own [quantum-readiness plan](https://stellar.org/quantum-readiness) adds post-quantum signers to classic accounts, planned for Q1 2027; and it lists Crossmint, Utila and Volta Circuit as already supporting post-quantum signatures. Stronger keys do not help once the keys are stolen. Countersign works today, and its allowlist, daily limit and delays still hold when both keys are in the wrong hands.

## Run the demo (one command)

Requirements: Node 22.18+. No Stellar account, CLI identity or environment variables.

```bash
cd sdk && npm install && npm run demo
```

It creates throwaway testnet accounts (funded by friendbot), deploys a fresh vault with a 5 XLM daily limit, and walks through the whole product on testnet:

1. Three customers deposit to their own `W…` addresses.
2. A withdrawal signed with Ed25519 alone is refused; with both keys it is released.
3. With both keys: an unapproved destination, an amount over the daily limit, and a destination still in its 24 h wait are each refused, by name.
4. The guardian vetoes the pending destination and freezes the vault (withdrawals refused).
5. The recovery address proposes new keys. Installing them early is refused, and while the vault is frozen both keys together can neither cancel the recovery nor unfreeze.
6. The guardian vetoes the recovery and both keys ask to unfreeze, which applies 24 h later.

It overwrites [`evidence/testnet.json`](evidence/testnet.json) with your run, so `npm run verify` then checks your vault; `git restore evidence/testnet.json` brings back the recorded one the site shows. Keys go to `.keys/` (git-ignored, testnet only). If you have built the contract (`stellar contract build`), the demo uploads your WASM; otherwise it reuses the WASM already on testnet.

## Check it yourself

No keys needed. This re-reads the vault, its policy and every recorded transaction from testnet, and asks the live vault to release funds without the ML-DSA-65 signature (simulation only, nothing is sent):

```bash
cd sdk && npm install && npm run verify
```

```
ok    vault stores the published Ed25519 and ML-DSA-65 keys
ok    vault enforces the published policy (daily limit, treasury, guardian, recovery, delay)  (5 XLM a day, 24 h delay)
ok    deposit 1001: address belongs to the vault
ok    deposit 1001: tx 3e0c105b succeeded
...
ok    guardian vetoes the recovery: tx 4207c99a succeeded
ok    unfreeze (pending 24 h): tx cdca7c9a succeeded
ok    withdrawal without the ML-DSA-65 signature is refused now  (HostError: Error(Auth, InvalidAction))
ok    withdrawal signed with the wrong pair of keys is refused now  (HostError: Error(Auth, InvalidAction))
ok    vault balance  (16 XLM)
ok    per-customer deposits rebuilt from chain events match the evidence  (1001: 5, 1002: 10, 1003: 3 XLM, withdrawn 2)
all checks passed
```

## Testnet evidence

Vault [`CB3JQGV7…2NJC`](https://stellar.expert/explorer/testnet/contract/CB3JQGV7RDUFAOHKK6KVIP5KIK7WRIEBOMU2V4NLH2LNRMOFAJBD2NJC) (WASM `1eaf66c0…`), from the run recorded in [`evidence/testnet.json`](evidence/testnet.json). The WASM is the one CI builds from this repository on Linux with Rust 1.98.1 and stellar-cli 30.0.1; the `wasm-matches-testnet` job rebuilds it on every push and checks the bytes. A Windows build compiles the same code but orders a few functions differently, so its hash differs.

| What | Result | Transaction |
|---|---|---|
| Deposit, customer 1001, 5 XLM | credited by `to_muxed_id` | [`3e0c105b…1b63`](https://stellar.expert/explorer/testnet/tx/3e0c105b82b7f9ce9aa3633f92ebdfd66ca3c2b7bf70cd4270dccf39d3721b63) |
| Deposit, customer 1002, 10 XLM | credited by `to_muxed_id` | [`484914a1…58a6`](https://stellar.expert/explorer/testnet/tx/484914a199a3814cf39885953d66962e742f6bf5491463146aad40ebfeee58a6) |
| Deposit, customer 1003, 3 XLM | credited by `to_muxed_id` | [`8c8c7052…8e68`](https://stellar.expert/explorer/testnet/tx/8c8c7052b9dc7dbe22c034b280fab746169761a4e60ac095f615d44d0ad38e68) |
| Withdrawal, Ed25519 only, 2 XLM | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 2 XLM to the treasury | released | [`9b1602ae…1373`](https://stellar.expert/explorer/testnet/tx/9b1602ae393562e614b284f170a5b67ca7a2a3362c4b2aa3c9fc597715271373) |
| Both keys, unapproved destination | refused, `DestinationNotAllowed` | simulation |
| Both keys, 4 XLM (over the 5 XLM daily limit) | refused, `OverDailyLimit` | simulation |
| Allow a new destination | pending 24 h | [`7b8fa127…7ab2`](https://stellar.expert/explorer/testnet/tx/7b8fa1271cab0494af4405e6ba1fbc066497ba06db57d53d2e9aebddff7f7ab2) |
| Both keys, to that pending destination | refused, `DestinationNotAllowed` | simulation |
| Guardian vetoes it | removed | [`6e0d3c89…da9f`](https://stellar.expert/explorer/testnet/tx/6e0d3c89dedd4ec206cbcb12d4c802dfb10bc32091519c9bdebfd15b5c06da9f) |
| Guardian freezes the vault | frozen | [`5c98a9c6…e6d9`](https://stellar.expert/explorer/testnet/tx/5c98a9c67c5fb138bf0ca20a7911d7e76a0c93c9c7509bb5dce10805efb5e6d9) |
| Both keys, vault frozen | refused, `Frozen` | simulation |
| Recovery address proposes new keys | pending 24 h | [`444af327…9787`](https://stellar.expert/explorer/testnet/tx/444af32775e846ec160f88e65c478d99900676bde968045b6e2c64acddc79787) |
| Install them before the delay | refused, `RecoveryNotReady` | simulation |
| Both keys cancel the recovery while frozen | refused, `Frozen` | simulation |
| Both keys unfreeze while the recovery waits | refused, `RecoveryPending` | simulation |
| Guardian vetoes the recovery | cancelled | [`4207c99a…9dac`](https://stellar.expert/explorer/testnet/tx/4207c99a9fbe579ea0aa4c2ffb0cf24c0b31a6688b907ef240373f394e659dac) |
| Both keys ask to unfreeze | open 24 h later | [`cdca7c9a…f727`](https://stellar.expert/explorer/testnet/tx/cdca7c9af57ce778849710361d52231ebe11ff1d0aae1c7c555e1b114e2af727) |

On the previous testnet vault ([`CAINXI2O…2QQ7`](https://stellar.expert/explorer/testnet/contract/CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7)), 1 XLM went to the treasury with the split-signing CLI below ([`8df9ac79…dced5`](https://stellar.expert/explorer/testnet/tx/8df9ac79e20d91edca75a710c6146bb1c8f207891896f62fa9f62f3b6dddced5)); a 3 XLM request the same day was refused with `OverDailyLimit`.

Cost of the second key: the signed withdrawal is 4,688 bytes (the ML-DSA-65 signature alone is 3,309) and uses about 4.8M CPU instructions, well inside one Soroban transaction.

## Mainnet

The first version of the contract runs on Stellar mainnet with real XLM. It predates the delayed unfreeze and the freeze locks above (there, both keys can still unfreeze, rotate and cancel a recovery at once); redeploying costs another WASM upload. Vault [`CCB4KVYO…TKTN`](https://stellar.expert/explorer/public/contract/CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN), recorded in [`evidence/mainnet.json`](evidence/mainnet.json) by `npm run mainnet` (`sdk/scripts/mainnet.ts`). Amounts are small and the treasury is the fee payer's own account. Each refusal is set up so the token transfer itself would succeed, so only the policy says no.

| What | Result | Transaction |
|---|---|---|
| Deploy (WASM `d9064629…`, 2 XLM a day, treasury only) | live | [`b86223c4…c530`](https://stellar.expert/explorer/public/tx/b86223c43e26d516e9abf82651b31476d917aaa2545d0f781f2709c42557c530) |
| Deposit, customer 1001, 1 XLM | credited by `to_muxed_id` | [`5c5e69b1…2156`](https://stellar.expert/explorer/public/tx/5c5e69b1048c9be802e73da726577eaa78f1b6df16e929b9cf6d60848a512156) |
| Deposit, customer 1002, 0.5 XLM | credited by `to_muxed_id` | [`4ae455dd…00b0`](https://stellar.expert/explorer/public/tx/4ae455dd13f2b604a30baa42e4e2c7ca9666f25a8adf3a0fde81fc37d27f00b0) |
| Deposit, customer 1003, 1 XLM | credited by `to_muxed_id` | [`44e80e81…5794`](https://stellar.expert/explorer/public/tx/44e80e813f07c221fab6eb009dd90e9f72a80dc2afeced7f27090cdcb7cd5794) |
| Withdrawal, Ed25519 only | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 0.5 XLM to the treasury | released | [`34e022e0…7990`](https://stellar.expert/explorer/public/tx/34e022e05fef2ff2fbd940b805b1eb6384b3630b77d79d5b067855cb23527990) |
| Withdrawal, both keys, 0.9 XLM to the treasury | released (1.4 of 2 XLM used) | [`59f2ede9…0ce3`](https://stellar.expert/explorer/public/tx/59f2ede926e3550a8f81ab3c27d21720d15810eda334d320d59cb27a11690ce3) |
| Both keys, to an existing account not on the list | refused, `DestinationNotAllowed` | simulation |
| Both keys, 1 XLM more the same day | refused, `OverDailyLimit` | simulation |

What it cost, in fees actually charged on mainnet:

| Step | XLM | How often |
|---|---|---|
| Upload the WASM (16 KB) | 17.79 | once per network; every later vault reuses it |
| Deploy a vault | 0.46 | once per custodian |
| Deposit | under 0.04 | per deposit, paid by the sender |
| Hybrid withdrawal (4,688 bytes, 4.8M CPU instructions) | about 0.035 | per withdrawal |
| Refused withdrawal | 0 | refused in simulation, never submitted |

The whole run cost the treasury 20.42 XLM: those fees plus 1.1 XLM still in the vault and 1 XLM in the guardian's account. A deposit address costs nothing: it is computed, not created.

## Two keys, two machines: the CLI

Requiring two keys only helps if they are not on the same machine. The CLI splits a withdrawal into a request file that holds only public data, signed by each custodian with one key:

```bash
npm run cli -- keys --ed-out ed.key.json --pq-out pq.key.json           # one file per custodian

npm run cli -- prepare <vault> --to G… --amount 2 --payer G… --out req.json
npm run cli -- sign req.json --ed ed.key.json    # custodian A, Ed25519 only
npm run cli -- sign req.json --pq pq.key.json    # custodian B, ML-DSA-65 only
COUNTERSIGN_PAYER_SECRET=S… npm run cli -- submit req.json

npm run cli -- policy <vault>      # limit, today's spending, frozen, guardian, recovery
npm run cli -- balances <vault>    # per-customer balances from chain events
npm run cli -- address <vault> 1003
```

`sign` checks the key against the one the vault stores before signing; `submit` refuses a request whose payload changed since `prepare`. The fee payer is any funded account: it pays the fee and cannot move vault funds.

## The policy

| Rule | Who changes it | When the change applies |
|---|---|---|
| Destinations allowlist | both keys | adding waits 24 h; removing is immediate |
| Daily limit per asset (UTC day) | both keys | raising waits 24 h; lowering is immediate |
| Freeze | guardian | immediate; a new freeze also cancels a waiting unfreeze |
| Unfreeze | both keys; refused while a recovery waits | 24 h |
| Veto a pending destination, raise or recovery | guardian | immediate |
| New keys by rotation | both keys; refused while frozen | immediate |
| New keys by recovery | recovery address proposes, anyone installs after the delay; both keys cancel unless frozen | 24 h |

The delay, guardian and recovery address are set at deploy. Everything a withdrawal is checked against lives in contract storage, so the site's policy panel reads it with one `getLedgerEntries` call.

## Use the SDK

```ts
import { Vault, hybridSigner, tally } from "countersign-vault-sdk";

const vault = Vault.connect({ contractId: "CB3JQGV7…2NJC" }); // testnet by default
vault.depositAddress(1003n);                                  // "WB3JQGV7…MMQG"

const result = await vault.withdraw({
  to: "G…",
  amount: 20_000_000n,        // stroops
  signer: hybridSigner(keys), // Ed25519 + ML-DSA-65
  feePayer,                   // any funded account; it cannot move vault funds
});
// { ok: false, error: "OverDailyLimit", reason } when the policy refuses

const balances = tally(await vault.movements());
```

Also: `Vault.deploy`, `prepare` / `submitPrepared` (split signing), `setLimit`, `allow`, `disallow`, `freeze`, `veto`, `unfreeze`, `unfreezeAt`, `startRecovery`, `finishRecovery`, `cancelRecovery`, `rotate`, and reads for each part of the policy. Refusals carry the vault's error name, decoded from the simulation's diagnostic events.

## Repository

| Path | What |
|---|---|
| [`contracts/vault`](contracts/vault/src/lib.rs) | The Soroban vault: hybrid `__check_auth` with the policy, guardian, timelocked recovery. 17 KB of WASM. |
| [`contracts/vault/src/test.rs`](contracts/vault/src/test.rs) | 30 tests: signatures (either key alone, foreign keys, wrong payload), destinations, someone else's funds, daily limit per asset, across transfers and its reset, delays, freeze and the delayed unfreeze, veto, recovery and its cancellation, stolen keys against a freeze, rotation, muxed deposits. |
| [`sdk/`](sdk/src) | `countersign-vault-sdk`: deploy, deposit addresses, withdrawals, policy calls, split signing, balances per customer. |
| [`sdk/test`](sdk/test) | SDK tests, including a prepared withdrawal changed in transit (destination, amount, expiry, fee payer). |
| [`sdk/scripts`](sdk/scripts) | `demo.ts` (the one-command testnet run), `verify.ts` (checks the evidence), `cli.ts` (the CLI), `fixtures.ts` (contract test vectors). |
| [`web/`](web) | Landing page with a live policy panel and a live per-customer ledger, both read from testnet in the browser. Next.js 16, React 19, Tailwind 4, Motion; every illustration is SVG drawn in code. |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | What each key and role can do, the attacks the vault stops, and what it does not cover. |
| [`AGENTS.md`](AGENTS.md) | How to build, test and run everything, for people and coding agents. |

## Build and test

Requirements: Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+, Node 22.18+.

```bash
cargo test                        # 30 contract tests
stellar contract build            # target/wasm32v1-none/release/countersign_vault.wasm

cd sdk && npm install
npm test                          # SDK tests, including a cross-check against the contract's fixtures
npm run typecheck
npm run demo                      # fresh vault and full walkthrough on testnet

cd ../web && npm install && npm run dev   # http://localhost:3000
```

CI runs on every push: `cargo fmt --check`, `clippy -D warnings`, contract tests on Linux and Windows and WASM build; SDK typecheck, tests and `verify` against testnet; web lint, build and typecheck.

## What is real and what is not

**Real, on testnet:** the contract and every check it makes, both signature verifications, the policy, guardian and recovery, deposits to muxed addresses, every transaction in the table above, the balances and policy the website reads live.

**Simplified for the demo:**

- Both keys are generated by the demo on one machine and stored in `.keys/`. The CLI shows how they split across two machines; in production the Ed25519 key would sit in an HSM and the ML-DSA-65 key in a separate signer.
- The demo's fee payer is also the treasury, and the guardian and recovery are plain testnet accounts. In production they would be separate parties (for example a security team and a cold-storage multisig).
- The npm package is not published; the SDK ships in the repo.

## Limits

- Not audited. The mainnet vault holds a few XLM for evidence only; do not send funds to it. See [THREAT_MODEL.md](THREAT_MODEL.md) for what the design does not cover.
- Withdrawals are not tagged with a customer, so they count against the vault as a whole. Assigning them to a customer is the custodian's own bookkeeping.
- Balances are rebuilt from public RPC events, which expire after about 7 days. After that the site shows the recorded run and `verify` skips that check; a production custodian would run its own indexer or archive RPC.
- Contract errors from `__check_auth` reach clients as `Error(Auth, InvalidAction)`; the SDK names the cause from the simulation's diagnostic events, which public RPC returns.
- The daily limit uses UTC days (ledger time / 86,400), not a rolling 24-hour window.

## Credits

See [CREDITS.md](CREDITS.md).

## License

MIT
