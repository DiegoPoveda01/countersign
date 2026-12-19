# Countersign

Quantum-safe custody for exchanges and custodians on Stellar. One Soroban vault holds every customer's funds:

- **Deposits (CAP-84).** Each customer gets a muxed deposit address: the vault's contract id plus a 64-bit customer id (`W…`). The transfer event names the customer (`to_muxed_id`), so balances per customer come straight from chain events. No account per customer, no reserves.
- **Withdrawals (CAP-87).** The vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same payload, both verified on chain (`ed25519_verify`, `ml_dsa_65_verify`, Protocol 30).
- **Policy, on chain.** Both signatures are not enough on their own. A withdrawal must also go to an approved destination, fit a daily limit and find the vault open. Loosening the policy waits 24 hours; a guardian can freeze the vault and veto changes but never move funds; a recovery address can install new keys after the delay unless the current keys cancel.

Built for Stellar Hacks: Full Orbit (2026). **Testnet and a small mainnet deployment; not audited.** Live site: https://countersign-vault.vercel.app

## Why

**The problem.** Exchanges keep customer funds in omnibus wallets guarded by a single Ed25519 key. A quantum computer that breaks Ed25519 can forge that signature and empty the wallet, and today's funds are already exposed: addresses and public keys are on the ledger for anyone to record now and attack later. Key theft is the same failure without the quantum computer.

**Who it is for.** Custodians, exchanges, wallets and treasuries on Stellar that hold funds for many customers and have to answer "what happens if the key leaks?" to auditors and regulators.

**Why now.** Protocol 30 added on-chain ML-DSA-65 verification (CAP-87) and muxed contract addresses (CAP-84). Before it, a post-quantum vault with per-customer deposit addresses could not be built on Stellar. NIST standardised ML-DSA in 2024 and plans to deprecate quantum-vulnerable signatures from 2030, so custodians are planning the move now.

## Run the demo (one command)

Requirements: Node 22.18+. No Stellar account, CLI identity or environment variables.

```bash
cd sdk && npm install && npm run demo
```

It creates throwaway testnet accounts (funded by friendbot), deploys a fresh vault with a 5 XLM daily limit, and walks through the whole product on testnet:

1. Three customers deposit to their own `W…` addresses.
2. A withdrawal signed with Ed25519 alone is refused; with both keys it is released.
3. With both keys: an unapproved destination, an amount over the daily limit, and a destination still in its 24 h wait are each refused, by name.
4. The guardian vetoes the pending destination, freezes the vault (withdrawals refused) and both keys unfreeze it.
5. The recovery address proposes new keys; installing them early is refused, and the current keys cancel.

It writes [`evidence/testnet.json`](evidence/testnet.json). Keys go to `.keys/` (git-ignored, testnet only). If you have built the contract (`stellar contract build`), the demo uploads your WASM; otherwise it reuses the WASM already on testnet.

## Check it yourself

No keys needed. This re-reads the vault, its policy and every recorded transaction from testnet, and asks the live vault to release funds without the ML-DSA-65 signature (simulation only, nothing is sent):

```bash
cd sdk && npm install && npm run verify
```

```
ok    vault stores the published Ed25519 and ML-DSA-65 keys
ok    vault enforces the published policy (daily limit, treasury, guardian, recovery, delay)  (5 XLM a day, 24 h delay)
ok    deposit 1001: address belongs to the vault
ok    deposit 1001: tx 3f6b4667 succeeded
...
ok    guardian freeze: tx e1aff43a succeeded
ok    cancel recovery (both keys): tx 15220fa0 succeeded
ok    withdrawal without the ML-DSA-65 signature is refused now  (HostError: Error(Auth, InvalidAction))
ok    withdrawal signed with the wrong pair of keys is refused now  (HostError: Error(Auth, InvalidAction))
ok    vault balance  (15 XLM)
ok    per-customer deposits rebuilt from chain events match the evidence  (1001: 5, 1002: 10, 1003: 3 XLM, withdrawn 3)
all checks passed
```

## Testnet evidence

Vault [`CAINXI2O…2QQ7`](https://stellar.expert/explorer/testnet/contract/CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7), from the run recorded in [`evidence/testnet.json`](evidence/testnet.json).

| What | Result | Transaction |
|---|---|---|
| Deposit, customer 1001, 5 XLM | credited by `to_muxed_id` | [`3f6b4667…1c9a`](https://stellar.expert/explorer/testnet/tx/3f6b46674bab00b125f056197dd586cff6d91d2979b0f68c262ac426c10d1c9a) |
| Deposit, customer 1002, 10 XLM | credited by `to_muxed_id` | [`93968486…5e62`](https://stellar.expert/explorer/testnet/tx/93968486c01eb5fd0faf6ee14cdd8fa76a78dbf79c0bbfaf394c210fdb2c5e62) |
| Deposit, customer 1003, 3 XLM | credited by `to_muxed_id` | [`b5836121…0eb2`](https://stellar.expert/explorer/testnet/tx/b58361214c1e94e574f2e32daef0c99b1f43132b344610711768c627c70d0eb2) |
| Withdrawal, Ed25519 only, 2 XLM | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 2 XLM to the treasury | released | [`7feac8e7…2eea`](https://stellar.expert/explorer/testnet/tx/7feac8e7da69dea50313f23d7cfbb7f7a398273a2cdde0a7edaab1f8e7322eea) |
| Both keys, unapproved destination | refused, `DestinationNotAllowed` | simulation |
| Both keys, 4 XLM (over the 5 XLM daily limit) | refused, `OverDailyLimit` | simulation |
| Allow a new destination | pending 24 h | [`909ac718…64d6`](https://stellar.expert/explorer/testnet/tx/909ac7186e9fbaa2c1a6aff5556fb37b50f3814e2cda28572b7e7c922f5b64d6) |
| Both keys, to that pending destination | refused, `DestinationNotAllowed` | simulation |
| Guardian vetoes it | removed | [`a6665cc4…2ece`](https://stellar.expert/explorer/testnet/tx/a6665cc4330035bbad5b0da377206c14eb732dcc3bb6079a4b8b95abd6e22ece) |
| Guardian freezes the vault | frozen | [`e1aff43a…23fe`](https://stellar.expert/explorer/testnet/tx/e1aff43abe28e6c113d43cf4314c748e172463855136cf74619e6a049cf723fe) |
| Both keys, vault frozen | refused, `Frozen` | simulation |
| Both keys unfreeze it | open | [`e5eb8e27…c7b8`](https://stellar.expert/explorer/testnet/tx/e5eb8e27a7fa92d49f9bb6e13317482a410ff0fa2bac8414816e80a268e0c7b8) |
| Recovery address proposes new keys | pending 24 h | [`61b7704f…9d5d`](https://stellar.expert/explorer/testnet/tx/61b7704f0cdbe1e351480fa53d30fe6e7be1bf8716d8bae735a2897282779d5d) |
| Install them before the delay | refused, `RecoveryNotReady` | simulation |
| Both keys cancel the recovery | cancelled | [`15220fa0…c702`](https://stellar.expert/explorer/testnet/tx/15220fa030d8bcef9eae80cb45d14ab9306a2cb3fbc573281ffb80aefbfec702) |

After the run, 1 XLM more went to the treasury with the split-signing CLI below ([`8df9ac79…dced5`](https://stellar.expert/explorer/testnet/tx/8df9ac79e20d91edca75a710c6146bb1c8f207891896f62fa9f62f3b6dddced5)); a 3 XLM request the same day was refused with `OverDailyLimit`.

Cost of the second key: the signed withdrawal is 4,688 bytes (the ML-DSA-65 signature alone is 3,309) and uses about 4.8M CPU instructions, well inside one Soroban transaction.

## Mainnet

The same contract runs on Stellar mainnet with real XLM: vault [`CCB4KVYO…TKTN`](https://stellar.expert/explorer/public/contract/CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN), recorded in [`evidence/mainnet.json`](evidence/mainnet.json) by `npm run mainnet` (`sdk/scripts/mainnet.ts`). Amounts are small and the treasury is the fee payer's own account. Each refusal is set up so the token transfer itself would succeed, so only the policy says no.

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
| Freeze | guardian freezes, both keys unfreeze | immediate |
| Veto a pending destination or raise | guardian | immediate |
| New keys | recovery address proposes, anyone installs after the delay, both keys cancel | 24 h |

The delay, guardian and recovery address are set at deploy. Everything a withdrawal is checked against lives in contract storage, so the site's policy panel reads it with one `getLedgerEntries` call.

## Use the SDK

```ts
import { Vault, hybridSigner, tally } from "countersign-sdk";

const vault = Vault.connect({ contractId: "CAINXI2O…2QQ7" }); // testnet by default
vault.depositAddress(1003n);                                  // "WAINXI2O…PANK"

const result = await vault.withdraw({
  to: "G…",
  amount: 20_000_000n,        // stroops
  signer: hybridSigner(keys), // Ed25519 + ML-DSA-65
  feePayer,                   // any funded account; it cannot move vault funds
});
// { ok: false, error: "OverDailyLimit", reason } when the policy refuses

const balances = tally(await vault.movements());
```

Also: `Vault.deploy`, `prepare` / `submitPrepared` (split signing), `setLimit`, `allow`, `disallow`, `freeze`, `veto`, `unfreeze`, `startRecovery`, `finishRecovery`, `cancelRecovery`, `rotate`, and reads for each part of the policy. Refusals carry the vault's error name, decoded from the simulation's diagnostic events.

## Repository

| Path | What |
|---|---|
| [`contracts/vault`](contracts/vault/src/lib.rs) | The Soroban vault: hybrid `__check_auth` with the policy, guardian, timelocked recovery. 16 KB of WASM. |
| [`contracts/vault/src/test.rs`](contracts/vault/src/test.rs) | 25 tests: signatures (either key alone, foreign keys, wrong payload), destinations, daily limit per asset and its reset, delays, freeze, veto, recovery and its cancellation, rotation, muxed deposits. |
| [`sdk/`](sdk/src) | `countersign-sdk`: deploy, deposit addresses, withdrawals, policy calls, split signing, balances per customer. |
| [`sdk/test`](sdk/test) | SDK tests, including a prepared withdrawal changed in transit (destination, amount, expiry, fee payer). |
| [`sdk/scripts`](sdk/scripts) | `demo.ts` (the one-command testnet run), `verify.ts` (checks the evidence), `cli.ts` (the CLI), `fixtures.ts` (contract test vectors). |
| [`web/`](web) | Landing page with a live policy panel and a live per-customer ledger, both read from testnet in the browser. Next.js 16, React 19, Tailwind 4, Motion; every illustration is SVG drawn in code. |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | What each key and role can do, the attacks the vault stops, and what it does not cover. |
| [`AGENTS.md`](AGENTS.md) | How to build, test and run everything, for people and coding agents. |

## Build and test

Requirements: Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+, Node 22.18+.

```bash
cargo test                        # 25 contract tests
stellar contract build            # target/wasm32v1-none/release/countersign_vault.wasm

cd sdk && npm install
npm test                          # SDK tests, including a cross-check against the contract's fixtures
npm run typecheck
npm run demo                      # fresh vault and full walkthrough on testnet

cd ../web && npm install && npm run dev   # http://localhost:3000
```

CI runs on every push: `cargo fmt --check`, `clippy -D warnings`, contract tests and WASM build; SDK typecheck, tests and `verify` against testnet; web lint, build and typecheck.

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
