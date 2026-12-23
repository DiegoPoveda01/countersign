# AGENTS.md

Countersign is a custody vault on Stellar: a Soroban custom account that releases funds only with an Ed25519 **and** an ML-DSA-65 signature, and only within an on-chain policy (allowlist, daily limit, 24 h delays, guardian, recovery). This file is for anyone, human or agent, who has to check it, run it or change it.

- Reviewing the project: read [Check it](#check-it), then [Claims and where to check them](#claims-and-where-to-check-them).
- Changing the code: read [Commands](#commands) and [Rules for changes](#rules-for-changes).

## Check it

Needs Node 22.18+ and network access. No account, wallet, key, API token or environment variable. Rust is only needed for the contract tests.

```bash
git clone https://github.com/DiegoPoveda01/countersign && cd countersign/sdk
npm install
npm run verify     # about 10 s: re-reads the recorded run from testnet. Ends with "all checks passed"
npm test           # a few seconds: 18 tests, 0 fail
npm run verify -- mainnet   # about a minute: the same for the mainnet run. Read-only; it signs and sends nothing
npm run demo       # about 100 s: deploys a new vault on testnet and walks through every rule
cd .. && cargo test   # 47 tests (44 vault, 3 role); the first build compiles soroban-sdk and is slower
```

Each command exits 0 on success and non-zero on failure. What each one needs, if your environment is restricted:

| You have | You can run |
|---|---|
| Only the files | Read the code; look up the hashes in `evidence/*.json` in any Stellar explorer |
| Node 22.18+, no network after `npm install` | `npm test`, `npm run typecheck`. `verify` and `demo` fail without network, which says nothing about the vault |
| Node 22.18+ and network | All of the above, `verify` and `demo` |
| Rust 1.91+ | `cargo test`, which runs the contract code in a local Soroban environment |
| `curl` | `https://horizon-testnet.stellar.org/transactions/<hash>` (`https://horizon.stellar.org` for mainnet) for any hash in the README or `evidence/` |

An older Node cannot run the scripts: they are TypeScript files that Node runs directly.

Things that can look like a failure and are not:

- `npm run demo` prints refused withdrawals. They are the point: each refusal names the rule that stopped it. The run fails only if it exits non-zero.
- `npm run demo` overwrites `evidence/testnet.json`, so `verify` then checks your vault. `git restore evidence/testnet.json` brings back the recorded one.
- `npm run verify -- mainnet` skips the 0.5 USDC withdrawal until it is on the ledger: it was signed ahead and is valid from 2026-12-23 22:35 UTC.
- `npm run verify` may print `skip`: public RPC keeps events for about 7 days, and the recorded Ed25519 signature expires. A skip is not counted as a pass; the last line says how many there were.
- The testnet vault may read as frozen. The demo ends with an unfreeze that waits 24 h.
- `npm install` reports 2 high-severity advisories, both the same one: `axios`, through `@stellar/stellar-sdk`. The only fix npm offers is an older major version of the Stellar SDK, without Protocol 30.
- Testnet and friendbot are sometimes busy. Run the command again.

Without installing anything: https://countersign-vault.vercel.app/#sandbox deploys a vault on testnet from the browser and lets you try to rob it, in about a minute. It needs a browser with JavaScript; fetching the page gives only its text. `npm run demo` does the same from a terminal, and more. The [85-second video](https://countersign-vault.vercel.app/countersign.mp4) has its text in `web/public/countersign.en.vtt`.

What `verify` proves: the vault on testnet runs the recorded code with the recorded keys and policy; every recorded transaction called that vault with those arguments; and a signature by its real Ed25519 key alone is refused now. What it does not: the refusals recorded in the evidence other than that one, because a refused call never reaches the ledger. `npm run demo` and `cargo test` repeat those.

## Claims and where to check them

| Claim | Code | Check |
|---|---|---|
| One key alone moves nothing, whichever it is | `__check_auth` in `contracts/vault/src/lib.rs` | `cargo test alone`; `verify` replays a genuine signature by the live vault's Ed25519 key and it is refused |
| Both signatures are verified on chain, not by the client | `ed25519_verify` and `ml_dsa_65_verify` in `__check_auth` | same as above |
| Both keys stolen: still only approved destinations, within a daily limit per asset | `check_destination`, `spend` | `cargo test destination`; `cargo test limit`; demo, the steps that start "both keys, but" |
| A signed withdrawal moves the token and a refused one moves nothing | `__check_auth`, reached from the asset contract's own `transfer` | `cargo test tokens`: nothing is mocked, the entries are signed in the test |
| Loosening the policy waits; tightening is immediate | `set_limit`, `allow`, `disallow` | `cargo test raising_the_limit`; `cargo test waits` |
| After the wait, a new destination, an unfreeze and a recovery do take effect | `allow`, `unfreeze`, `finish_recovery` | `verify`, the vault with a 60 s delay: it compares ledger times; `npm run demo:delays` repeats it (about 6 minutes) |
| A freeze holds against both keys | `freeze`, `unfreeze`, `rotate`, `cancel_recovery`, `allow`, `disallow`, `set_limit` | `cargo test stolen_keys_cannot_outrun`; `cargo test frozen_vault`; demo, from "guardian freezes the vault" |
| The guardian cannot move funds; a hostile guardian or recovery address can be replaced | `freeze`, `veto`, `replace_guardian`, `replace_recovery` | `cargo test guardian`; `cargo test hostile`; demo, the last two steps |
| Guardian and recovery need both signatures too | `contracts/role/src/lib.rs` | `cargo test -p countersign-role`; `verify` checks the live contracts' code hash |
| A deposit address per customer, with no account per customer | `sdk/src/muxed.ts`, `sdk/src/ledger.ts` | `verify` rebuilds the balances from chain events |
| A withdrawal request changed between the two signers is caught | `sdk/src/review.ts` | `sdk/test/tamper.test.ts` |
| The WASM on testnet is built from this repository | `wasm-matches-testnet` in `.github/workflows/ci.yml` | that job rebuilds it on every push and compares it with the hash in the evidence; `verify` compares that hash with the one on chain. A Windows build gives a different hash |
| It has run on mainnet with real XLM and USDC | `evidence/mainnet.json` | `npm run verify -- mainnet`; the transactions in the README's Mainnet section |

What is not done or not covered is stated, not hidden: the README's "What is real and what is not" and "Limits", and "Not covered" in `THREAT_MODEL.md`. The main ones: no audit; the mainnet vault runs the first contract version, without the freeze locks and with plain Ed25519 guardian and recovery; the signature schemes are fixed and there is no upgrade; senders need a wallet that accepts `W…` addresses; keys are JSON files, not HSMs; the SDK is not on npm.

## Layout

| Path | What |
|---|---|
| `contracts/vault/src/lib.rs` | The vault. Start at `__check_auth`; the policy functions are above it |
| `contracts/role/src/lib.rs` | The account used as guardian and as recovery address: both signatures for every action |
| `sdk/src/vault.ts` | The client: deploy, deposit, withdraw, policy calls, split signing |
| `sdk/scripts/` | `demo.ts`, `delays.ts`, `verify.ts`, `cli.ts`, `mainnet.ts`, `sync-readme.ts` (updates the README after a demo), `fixtures.ts` (test vectors for the contract tests) |
| `web/` | Next.js 16 site. No backend: it reads testnet from the browser and imports the SDK from `../sdk` |
| `evidence/testnet.json` | Written by the demo; read by `verify` and by the site |
| `evidence/delays.json` | Written by `npm run demo:delays`; read by `verify` |
| `evidence/mainnet.json` | The mainnet run |
| `.github/workflows/` | `ci.yml`; `refresh-testnet.yml` repeats the demo on 27 December so its events stay readable; `mainnet-usdc-withdrawal.yml` submits one pre-signed withdrawal |

## Commands

Run from the repository root.

| Goal | Command | Needs |
|---|---|---|
| Contract tests | `cargo test` | Rust |
| Contract lint | `cargo fmt --all --check && cargo clippy --all-targets -- -D warnings` | rustfmt, clippy |
| Contract WASM | `stellar contract build` | `wasm32v1-none` target, Stellar CLI 30+ |
| SDK tests and types | `cd sdk && npm install && npm test && npm run typecheck` | Node 22.18+ |
| Demo, evidence check | `cd sdk && npm run demo`, `npm run verify`, `npm run verify -- mainnet` | network |
| CLI | `cd sdk && npm run cli` prints the usage; the README has a full walkthrough | network |
| Site | `npm ci --prefix sdk && cd web && npm ci && npm run dev` | Node 22.18+ |
| Site checks | `cd web && npx eslint . && npm run build && npx tsc --noEmit` | build before `tsc`: it generates route types |

Node runs the `.ts` files directly; the SDK has no build step. The only environment variable is `COUNTERSIGN_PAYER_SECRET`, the fee payer's secret, for the CLI (instead of `--payer-key`) and for `npm run mainnet`.

## Rules for changes

- **Never run `npm run mainnet`, or send any mainnet transaction, without the owner's go-ahead.** It spends real XLM (about 20). Everything else here is testnet or offline.
- Never commit `.keys/` or `sdk/.keys/`, or print what is in them.
- Before a commit, run what CI runs for the part you touched (table above). A change to a rule in the contract needs a test that fails without it.
- `VaultError` in `contracts/vault/src/lib.rs` and `VAULT_ERRORS` in `sdk/src/vault.ts` list the same errors. Change both.
- Any change to contract code changes its WASM hash, so `wasm-matches-testnet` fails until the demo is run again with a Linux build. The `refresh-testnet` workflow does that and commits the new evidence.
- After a local `npm run demo` whose evidence you want to keep, run `node sdk/scripts/sync-readme.ts` before committing.
- Claims in the README, the site and this file must be checkable. If a change makes one false, fix the text in the same commit.
- `web/AGENTS.md` has notes on Next.js 16, which differs from earlier versions.
