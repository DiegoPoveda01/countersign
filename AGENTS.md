# AGENTS.md

How to build, test and run Countersign. For people and coding agents alike.

## Layout

- `contracts/vault/` – Soroban contract (Rust, soroban-sdk 30). `src/lib.rs` is the vault, `src/test.rs` its tests.
- `sdk/` – TypeScript client (`src/`) and scripts (`scripts/`). Node 22.18+ runs the `.ts` files directly, with no build step.
- `web/` – Next.js 16 site. Reads testnet in the browser; there is no backend.
- `evidence/testnet.json` – written by `npm run demo`, read by `npm run verify` and copied by hand into `web/lib/evidence.ts`.

## Commands

| Goal | Command | Needs |
|---|---|---|
| Contract tests | `cargo test` | Rust |
| Contract lint | `cargo fmt --all --check && cargo clippy --all-targets -- -D warnings` | rustfmt, clippy |
| Contract WASM | `stellar contract build` | Rust + `wasm32v1-none`, Stellar CLI 30+ |
| SDK tests | `cd sdk && npm install && npm test` | Node 22.18+ |
| SDK types | `cd sdk && npm run typecheck` | |
| Full testnet demo | `cd sdk && npm run demo` | network access only |
| Mainnet run (spends real XLM, about 20) | `cd sdk && COUNTERSIGN_PAYER_SECRET=S... npm run mainnet` | a funded mainnet account; ask the owner first |
| Check the published evidence | `cd sdk && npm run verify` | network access only |
| CLI | `cd sdk && npm run cli -- <command>` (run with no command for usage) | |
| Site | `cd web && npm install && npm ci --prefix ../sdk && npm run dev` | the site imports the SDK |
| Site checks | `cd web && npx eslint . && npm run build && npx tsc --noEmit` | |

## Environment variables

None are needed for the demo or verify. The CLI's `submit` reads the fee payer's secret from `COUNTERSIGN_PAYER_SECRET`.

## Rules

- The demo is testnet only and creates its own throwaway accounts with friendbot. `npm run mainnet` spends real XLM: never run it without the owner's go-ahead.
- `.keys/` holds the demo's testnet secrets and the mainnet vault, guardian and recovery keys. It is git-ignored: never commit it or print its contents.
- After a new `npm run demo`, update `web/lib/evidence.ts` (vault id, hashes, `START_LEDGER` = `deployLedger`, `STATE_KEYS` = `web.stateKeys`) and `VAULT_TOPIC` in `web/components/live-ledger.tsx` (= `web.vaultTopic`) from the new evidence, then `README.md`.
- Contract errors are listed in `VaultError` (`lib.rs`) and mirrored in `VAULT_ERRORS` (`sdk/src/vault.ts`). Keep the two in step.
