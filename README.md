# Countersign

**Steal both keys. You still can't rob it.** Quantum-safe custody for exchanges and custodians on Stellar.

Try it: [make a vault on testnet and rob it from your browser](https://countersign-vault.vercel.app/#sandbox), about a minute, no wallet needed. Or run the whole walkthrough: `cd sdk && npm install && npm run demo`.

One Soroban vault holds every customer's funds:

- **Deposits (CAP-84).** Each customer gets a muxed deposit address: the vault's contract id plus a 64-bit customer id (`W…`). The transfer event names the customer (`to_muxed_id`), so balances per customer come straight from chain events. No account per customer, no reserves.
- **Withdrawals (CAP-87).** The vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same payload, both verified on chain (`ed25519_verify`, `ml_dsa_65_verify`, Protocol 30).
- **Policy, on chain.** Both signatures are not enough on their own. A withdrawal must also go to an approved destination, fit a daily limit and find the vault open. Loosening the policy waits 24 hours; a guardian can freeze the vault and veto changes but never move funds; a recovery address can install new keys after the delay. Guardian and recovery are accounts that need both signatures too, so breaking Ed25519 opens no side door. If both keys are stolen, the guardian's freeze holds: while frozen the keys cannot rotate, cancel a recovery or unfreeze at once.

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
3. With both keys: an unapproved destination, another customer's id at an approved one, an amount over the daily limit, and a destination still in its 24 h wait are each refused, by name.
4. The guardian vetoes the pending destination and freezes the vault (withdrawals refused).
5. The recovery address proposes new keys; its Ed25519 key alone cannot. Installing them early is refused, and while the vault is frozen both keys together can neither cancel the recovery nor unfreeze.
6. The guardian vetoes the recovery and both keys ask to unfreeze, which applies 24 h later.
7. The vault's keys and the recovery address together replace the guardian.

It overwrites [`evidence/testnet.json`](evidence/testnet.json) with your run, so `npm run verify` then checks your vault; `git restore evidence/testnet.json` brings back the recorded one the site shows. Keys go to `.keys/` (git-ignored, testnet only). If you have built the contract (`stellar contract build`), the demo uploads your WASM; otherwise it reuses the WASM already on testnet.

## Check it yourself

No keys needed. This re-reads the vault, its policy and every recorded transaction from testnet, and asks the live vault to release funds with a genuine Ed25519 signature from its own key and no valid ML-DSA-65 one (simulation only, nothing is sent):

```bash
cd sdk && npm install && npm run verify
```

```
ok    vault stores the published Ed25519 and ML-DSA-65 keys
ok    vault enforces the published policy (daily limit, treasury, guardian, recovery, delay)  (5 XLM a day, 24 h delay)
ok    guardian and recovery address each need Ed25519 and ML-DSA-65  (both run countersign-role 8b3c8357)
ok    deposit 1001: address belongs to the vault
ok    deposit 1001: tx e5c93dea succeeded
...
ok    guardian vetoes the recovery: tx 482be09e succeeded
ok    unfreeze (pending 24 h): tx 7f53cfaa succeeded
ok    withdrawal signed by the vault's real Ed25519 key alone is refused now  (its signature is valid; HostError: Error(Auth, InvalidAction))
ok    withdrawal signed with the wrong pair of keys is refused now  (HostError: Error(Auth, InvalidAction))
ok    vault balance  (16 XLM)
ok    per-customer deposits rebuilt from chain events match the evidence  (1001: 5, 1002: 10, 1003: 3 XLM, withdrawn 2)
all checks passed
```

## Testnet evidence

Vault [`CC6FCAIG…FYMR`](https://stellar.expert/explorer/testnet/contract/CC6FCAIG5K4YOC7T4IDLS3BWG5ME5OHUAK24PJEQCFWXHZAVHD6CFYMR) (WASM `be9bfd33…`), from the run recorded in [`evidence/testnet.json`](evidence/testnet.json). Its guardian [`CBVXYCO4…O72D`](https://stellar.expert/explorer/testnet/contract/CBVXYCO4V7XP5P433ES5W6DN2G6YZH4O46HHZPMC25NBRYXAISNMO72D) and recovery address [`CBW46U74…Z3VQ`](https://stellar.expert/explorer/testnet/contract/CBW46U74GDF3CGGRACJL577KUCZZAJZLMZOWMNMNURIBQPPRDSKZZ3VQ) are [`contracts/role`](contracts/role/src/lib.rs) accounts (WASM `8b3c8357…`). Both WASMs are the ones CI builds from this repository on Linux with Rust 1.98.1 and stellar-cli 30.0.1; the `wasm-matches-testnet` job rebuilds them on every push and checks the bytes. A Windows build compiles the same code but orders a few functions differently, so its hash differs.

| What | Result | Transaction |
|---|---|---|
| Deposit, customer 1001, 5 XLM | credited by `to_muxed_id` | [`e5c93dea…90a1`](https://stellar.expert/explorer/testnet/tx/e5c93deaf71166eb301c1af9f5afe8c955d2c91328bed52049f77cfae02b90a1) |
| Deposit, customer 1002, 10 XLM | credited by `to_muxed_id` | [`f0275ca7…a8e0`](https://stellar.expert/explorer/testnet/tx/f0275ca735332aa713d50db0cf466fdf5acde3f844b7e84fc9803a9061f2a8e0) |
| Deposit, customer 1003, 3 XLM | credited by `to_muxed_id` | [`d4f0f72f…1698`](https://stellar.expert/explorer/testnet/tx/d4f0f72f34bd6c451a5002ee590086e3d16c106593ce4bb72793d8fec55c1698) |
| Withdrawal, Ed25519 only, 2 XLM | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 2 XLM to the treasury | released | [`5121fa29…9fe3`](https://stellar.expert/explorer/testnet/tx/5121fa291e20c5910dbed52532305e987106ac30364c65258bd6f0b3cab29fe3) |
| Both keys, unapproved destination | refused, `DestinationNotAllowed` | simulation |
| Both keys, another customer's id at the treasury | refused, `DestinationNotAllowed` | simulation |
| Both keys, 4 XLM (over the 5 XLM daily limit) | refused, `OverDailyLimit` | simulation |
| Allow a new destination | pending 24 h | [`a38687ce…c824`](https://stellar.expert/explorer/testnet/tx/a38687ce451ea302b9a0e4d385fbf870b0305e92ef86dbe3212304506d10c824) |
| Both keys, to that pending destination | refused, `DestinationNotAllowed` | simulation |
| Guardian vetoes it | removed | [`8885ae9c…abe3`](https://stellar.expert/explorer/testnet/tx/8885ae9c1cba9b769e9134cb82906a816f2bccea7f37f8dd223cbcde233cabe3) |
| Guardian freezes the vault | frozen | [`c7f13769…18de`](https://stellar.expert/explorer/testnet/tx/c7f13769f4a6ef07c2ef8122fc75a0bd69c2f382376d4206959c89b79c2318de) |
| Both keys, vault frozen | refused, `Frozen` | simulation |
| Recovery address, Ed25519 only, proposes new keys | refused, `Error(Auth, InvalidAction)` | simulation |
| Recovery address proposes new keys | pending 24 h | [`ba0bc1ab…dfad`](https://stellar.expert/explorer/testnet/tx/ba0bc1abfafd7a084432f1c2831696fed542527e5bdf4c7b90976ad0c122dfad) |
| Install them before the delay | refused, `RecoveryNotReady` | simulation |
| Both keys cancel the recovery while frozen | refused, `Frozen` | simulation |
| Both keys unfreeze while the recovery waits | refused, `RecoveryPending` | simulation |
| Guardian vetoes the recovery | cancelled | [`482be09e…eccb`](https://stellar.expert/explorer/testnet/tx/482be09e47bc918663ff848745eb6f7123238b628f34ca814e769729ad2feccb) |
| Both keys ask to unfreeze | open 24 h later | [`7f53cfaa…569d`](https://stellar.expert/explorer/testnet/tx/7f53cfaa9f2eca665cb536f230867a45484c265ae2249c11c138f766fe75569d) |
| Vault keys and recovery address replace the guardian | replaced | [`3f5708bf…d8c9`](https://stellar.expert/explorer/testnet/tx/3f5708bf6960c7a383b2aad9ddd8babeaf5822650e86537d7764d9f07254d8c9) |

On an earlier testnet vault ([`CAINXI2O…2QQ7`](https://stellar.expert/explorer/testnet/contract/CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7)), 1 XLM went to the treasury with the split-signing CLI below ([`8df9ac79…dced5`](https://stellar.expert/explorer/testnet/tx/8df9ac79e20d91edca75a710c6146bb1c8f207891896f62fa9f62f3b6dddced5)); a 3 XLM request the same day was refused with `OverDailyLimit`.

Cost of the second key: the signed withdrawal is 4,692 bytes (the ML-DSA-65 signature alone is 3,309) and uses about 4.8M CPU instructions, well inside one Soroban transaction.

## Mainnet

The first version of the contract runs on Stellar mainnet with real XLM. It predates the delayed unfreeze and the freeze locks above (there, both keys can still unfreeze, rotate and cancel a recovery at once), and its guardian and recovery are plain Ed25519 accounts; redeploying costs another WASM upload. Vault [`CCB4KVYO…TKTN`](https://stellar.expert/explorer/public/contract/CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN), whose XLM run is recorded in [`evidence/mainnet.json`](evidence/mainnet.json) by `npm run mainnet` (`sdk/scripts/mainnet.ts`). Amounts are small and the treasury is the fee payer's own account. Each refusal is set up so the token transfer itself would succeed, so only the policy says no.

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
| Both keys set a USDC limit of 1 a day | pending 24 h, until 2026-12-23 22:34 UTC | [`989f6431…da45`](https://stellar.expert/explorer/public/tx/989f6431918448bf6cd83b5db6f717d2c9c525520276d4c1640dddc4e651da45) |
| Deposit, customer 1001, 1 USDC (Circle's) | credited by `to_muxed_id` | [`af7c0eb3…3016`](https://stellar.expert/explorer/public/tx/af7c0eb36dc9f921bcb3513dfe5e0914ed957b493b76447f3352970f9e333016) |
| Both keys, 0.5 USDC while that limit was pending | refused, `OverDailyLimit` | simulation |
| Withdrawal, both keys, 0.5 USDC to the treasury | signed on 22 December, not valid before 2026-12-23 22:35 UTC | [`22ce58f9…3347`](https://stellar.expert/explorer/public/tx/22ce58f92445aea844d403af186ccd7b2b4fe23d711c6bf843357ff8980c3347) |

That last withdrawal was signed a day before the vault's own policy allowed it. The [signed transaction](evidence/mainnet-usdc-withdrawal.xdr) is public and can only do that one transfer, and a [scheduled workflow](.github/workflows/mainnet-usdc-withdrawal.yml) with no keys submits it once the delay ends. Its link resolves once it is on the ledger.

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
# a vault of your own on testnet; sdk/.keys/ is git-ignored
mkdir -p .keys
npm run cli -- payer --out .keys/payer.json                                  # funded by friendbot, prints its G… address
npm run cli -- keys --ed-out .keys/ed.json --pq-out .keys/pq.json --pub-out .keys/pub.json        # one file per custodian
npm run cli -- keys --ed-out .keys/g-ed.json --pq-out .keys/g-pq.json --pub-out .keys/g-pub.json  # guardian
npm run cli -- keys --ed-out .keys/r-ed.json --pq-out .keys/r-pq.json --pub-out .keys/r-pub.json  # recovery
npm run cli -- deploy --keys .keys/pub.json --guardian .keys/g-pub.json --recovery .keys/r-pub.json \
  --allow G… --limit 5 --payer-key .keys/payer.json
npm run cli -- deposit <vault> 1003 --amount 10 --payer-key .keys/payer.json

# a withdrawal, one key at a time
npm run cli -- prepare <vault> --to G… --amount 2 --payer G… --out .keys/req.json
npm run cli -- sign .keys/req.json --ed .keys/ed.json    # custodian A, Ed25519 only
npm run cli -- sign .keys/req.json --pq .keys/pq.json    # custodian B, ML-DSA-65 only
npm run cli -- submit .keys/req.json --payer-key .keys/payer.json

npm run cli -- policy <vault>      # limit, today's spending, frozen, guardian, recovery
npm run cli -- balances <vault>    # per-customer balances from chain events
npm run cli -- address <vault> 1003
```

`sign` does not trust the file: it recomputes the payload from the authorization entry, shows the amount, destination and expiry it authorizes, and asks before signing (`--yes` skips the question). It also checks the key against the one the vault stores; `submit` refuses a request whose payload changed since `prepare`. The fee payer is any funded account: it pays the fee and cannot move vault funds.

## The policy

| Rule | Who changes it | When the change applies |
|---|---|---|
| Destinations allowlist; a muxed `M…`/`W…` address is its own entry | both keys | adding waits 24 h; removing is immediate |
| Daily limit per asset (UTC day) | both keys | raising waits 24 h; lowering is immediate |
| Freeze | guardian | immediate; a new freeze also cancels a waiting unfreeze |
| Unfreeze | both keys; refused while a recovery waits | 24 h |
| Veto a pending destination, raise or recovery | guardian | immediate |
| Replace the guardian | both keys and the recovery address together | immediate |
| New keys by rotation | both keys; refused while frozen | immediate |
| New keys by recovery | recovery address proposes, anyone installs after the delay; both keys cancel unless frozen | 24 h |

The delay (at most 30 days) and the recovery address are set at deploy. Everything a withdrawal is checked against lives in contract storage, so the site's policy panel reads it with one `getLedgerEntries` call.

## Use the SDK

```ts
import { Vault, hybridSigner, tally } from "countersign-vault-sdk";

const vault = Vault.connect({ contractId: "CC6FCAIG…FYMR" }); // testnet by default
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

Also: `Vault.deploy`, `prepare` / `submitPrepared` (split signing), `setLimit`, `allow`, `disallow`, `freeze`, `veto`, `unfreeze`, `unfreezeAt`, `startRecovery`, `finishRecovery`, `cancelRecovery`, `rotate`, `deployRole`, `replaceGuardian`, `reviewPrepared` (what a request file really authorizes), and reads for each part of the policy. Refusals carry the vault's error name, decoded from the simulation's diagnostic events.

## Repository

| Path | What |
|---|---|
| [`contracts/vault`](contracts/vault/src/lib.rs) | The Soroban vault: hybrid `__check_auth` with the policy, guardian, timelocked recovery. 19 KB of WASM. |
| [`contracts/role`](contracts/role/src/lib.rs) | The guardian's and recovery address's account: every action needs its Ed25519 and ML-DSA-65 signatures. 4 KB of WASM, 3 tests. |
| [`contracts/vault/src/test.rs`](contracts/vault/src/test.rs) | 38 tests: signatures (either key alone, foreign keys, wrong payload), destinations, someone else's funds, daily limit per asset, across transfers and its reset, delays, freeze and the delayed unfreeze, veto, recovery and its cancellation, stolen keys against a freeze, rotation, replacing a hostile guardian, muxed deposits and destinations, constructor limits. |
| [`sdk/`](sdk/src) | `countersign-vault-sdk`: deploy, deposit addresses, withdrawals, policy calls, split signing, balances per customer. |
| [`sdk/test`](sdk/test) | SDK tests, including a prepared withdrawal changed in transit (destination, amount, expiry, fee payer) and the review shown before signing. |
| [`sdk/scripts`](sdk/scripts) | `demo.ts` (the one-command testnet run), `verify.ts` (checks the evidence), `cli.ts` (the CLI), `fixtures.ts` (contract test vectors). |
| [`web/`](web) | Landing page with a live policy panel and a live per-customer ledger, both read from testnet in the browser. Next.js 16, React 19, Tailwind 4, Motion; every illustration is SVG drawn in code. |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | What each key and role can do, the attacks the vault stops, and what it does not cover. |
| [`AGENTS.md`](AGENTS.md) | Where to check each claim, and how to build, test and change the code, for reviewers and coding agents. |

## Build and test

Requirements: Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+, Node 22.18+.

```bash
cargo test                        # 41 contract tests
stellar contract build            # target/wasm32v1-none/release/countersign_{vault,role}.wasm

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
- The demo's fee payer is also the treasury, and the demo holds the guardian's and recovery address's keys as well. In production they would be separate parties (for example a security team and a cold-storage multisig).
- The npm package is not published; the SDK ships in the repo.

## Limits

- Not audited. The mainnet vault holds about 1 XLM and up to 1 USDC for evidence only; do not send funds to it. See [THREAT_MODEL.md](THREAT_MODEL.md) for what the design does not cover.
- Withdrawals are not tagged with a customer, so they count against the vault as a whole. Assigning them to a customer is the custodian's own bookkeeping.
- Balances are rebuilt from public RPC events, which expire after about 7 days. After that the site shows the recorded run and `verify` skips that check; a production custodian would run its own indexer or archive RPC.
- Contract errors from `__check_auth` reach clients as `Error(Auth, InvalidAction)`; the SDK names the cause from the simulation's diagnostic events, which public RPC returns.
- The daily limit uses UTC days (ledger time / 86,400), not a rolling 24-hour window.

## Credits

See [CREDITS.md](CREDITS.md).

## License

MIT
