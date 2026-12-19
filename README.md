# Strongroom

Quantum-safe custody on Stellar. One Soroban vault holds every customer's funds:

- **Deposits (CAP-84).** Each customer gets their own muxed deposit address: the vault's contract id plus a 64-bit customer id (`W…`). The asset contract credits the vault and tags the transfer event with `to_muxed_id`, so an indexer knows whose balance to credit. No account per customer, no reserves.
- **Withdrawals (CAP-87).** The vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same authorization payload, both verified on chain (`ed25519_verify`, `ml_dsa_65_verify`, Protocol 30). A stolen Ed25519 key moves nothing; neither does a stolen ML-DSA key.

Built for Stellar Hacks: Full Orbit (2026). Testnet only, not audited.

Live site: https://strongroom-ten.vercel.app

## Check it yourself

No keys needed. This re-reads the contract and every transaction below from testnet, and asks the live vault to release funds without the ML-DSA-65 signature (simulation only, nothing is sent):

```bash
cd sdk && npm install && npm run verify
```

```
ok    vault stores the published Ed25519 and ML-DSA-65 keys
ok    deposit 1001: address belongs to the vault
ok    deposit 1001: tx 2f5737d3 succeeded
...
ok    withdrawal without the ML-DSA-65 signature is refused now  (HostError: Error(Auth, InvalidAction))
ok    withdrawal signed with the wrong pair of keys is refused now  (HostError: Error(Auth, InvalidAction))
ok    vault balance  (17 XLM)
ok    per-customer deposits rebuilt from chain events match the evidence  (1001: 5, 1002: 10, 1003: 3, 2026: 1 XLM, withdrawn 2)
all checks passed
```

## Testnet evidence

Produced by `sdk/scripts/demo.ts`, recorded in [`evidence/testnet.json`](evidence/testnet.json).

| What | Result | Transaction |
|---|---|---|
| Vault contract | deployed with both public keys | [`CDPEQVEP…PPD6`](https://stellar.expert/explorer/testnet/contract/CDPEQVEPBT34CU2MHQWZ4JL2ZCALAL4BAUFNTST4GJSGXNXB27RWPPD6) |
| Deposit, customer 1001, 5 XLM | to `WDPEQVEP…H4SE` | [`2f5737d3…e4c1`](https://stellar.expert/explorer/testnet/tx/2f5737d3f299d9be9af80fed9724d28bd252dad60b92d09a43c2158b9bd7e4c1) |
| Deposit, customer 1002, 10 XLM | to `WDPEQVEP…KNBE` | [`950f1e00…864b`](https://stellar.expert/explorer/testnet/tx/950f1e004211cfb2bd3c8b9bd27155209659985ac663af682ce2d0be1d06864b) |
| Deposit, customer 1003, 3 XLM | to `WDPEQVEP…O5QE` | [`1afbc411…3c12`](https://stellar.expert/explorer/testnet/tx/1afbc4111505a71b578e25887cc9e07ddf7bc48af8dec090cd3b13dc0db03c12) |
| Withdrawal, Ed25519 only, 2 XLM | rejected, `Error(Auth, InvalidAction)` | refused in simulation |
| Withdrawal, Ed25519 + ML-DSA-65, 2 XLM | released | [`2b4b205f…0a32`](https://stellar.expert/explorer/testnet/tx/2b4b205f6e0c4b61ec7523fae2ff078acc51b841781b41e92f621d0a76320a32) |

After the run, customer 2026 received 1 XLM sent with the plain Stellar CLI ([`77986672�9cbc`](https://stellar.expert/explorer/testnet/tx/77986672db956abf3f3d718d31b740b3781386f152da18ec52c6a430f7859cbc)), the same command the website gives visitors.

Cost of the second key: the signed withdrawal is 4,348 bytes (the ML-DSA-65 signature alone is 3,309) and uses about 4.3M CPU instructions, well inside one Soroban transaction.

## Repository

| Path | What |
|---|---|
| [`contracts/vault`](contracts/vault/src/lib.rs) | The Soroban vault: hybrid `__check_auth`, `signers`, self-authorized `rotate`. 5.3 KB of WASM. |
| [`contracts/vault/src/test.rs`](contracts/vault/src/test.rs) | 9 tests: both keys release; either key alone, a signature from another key, or one over another payload is refused; rotation needs the vault's own auth and retires the old key; muxed deposits land in the vault. |
| [`sdk/`](sdk/src) | `strongroom-sdk`: `Vault.connect`, `depositAddress`, `withdraw`, `movements` + `tally` (balances per customer), `hybridSigner`, key generation. |
| [`sdk/scripts`](sdk/scripts) | `demo.ts` (full testnet run), `verify.ts` (checks the evidence), `fixtures.ts` (contract test vectors). |
| [`web/`](web) | Landing page with a live per-customer ledger read from testnet: Next.js 16, React 19, Tailwind 4, Motion. Every illustration is SVG drawn in code and driven by scroll. |

## Per-customer balances without a database

The vault is one contract, but its books are per customer. Every deposit to a muxed address emits the asset contract's normal `transfer` event, with the customer in `to_muxed_id`:

```
transfer  from=GASD�7SHC  to=CDPE�PPD6  asset=native   { amount: 10000000, to_muxed_id: 2026 }
```

`vault.movements()` reads those events and `tally()` turns them into balances per customer. The website does the same in the browser with one JSON-RPC call (`getEvents`, `xdrFormat: "json"`) and refreshes every 12 seconds, so a deposit made from the "Try it" box shows up on the page within seconds.

Public RPC nodes keep about 7 days of events. After that the site falls back to the recorded run and `verify` reports the check as skipped. A production custodian would run its own indexer or archive RPC.

## Use the SDK

```ts
import { Vault, hybridSigner, tally } from "strongroom-sdk";

const vault = Vault.connect({ contractId: "CDPEQVEP…PPD6" }); // testnet by default
vault.depositAddress(1003n);                                  // "WDPEQVEP…O5QE"

const result = await vault.withdraw({
  to: "G…",
  amount: 20_000_000n,        // stroops
  signer: hybridSigner(keys), // Ed25519 + ML-DSA-65
  feePayer,                   // any funded account; it cannot move vault funds
});
```

`withdraw` records the authorization the asset contract asks for, signs the payload with both keys, simulates again (this is where `__check_auth` runs), then submits. A refused authorization comes back as `{ ok: false, reason }`.

## Build and run

Requirements: Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+, Node 22.18+.

```bash
cargo test                        # contract tests
stellar contract build            # target/wasm32v1-none/release/strongroom_vault.wasm

cd sdk && npm install
npm test                          # SDK tests, including a cross-check against the contract's fixtures

# deploy a fresh vault and run the whole flow on testnet
stellar keys generate me --network testnet --fund
STRONGROOM_SOURCE=me npm run demo # writes evidence/testnet.json; vault keys go to .keys/ (git-ignored)

cd ../web && npm install && npm run dev   # http://localhost:3000
```

## Limits

- Testnet only and not audited.
- Withdrawals are not tagged with a customer, so they are shown against the vault as a whole. Assigning them to a customer is the custodian's own bookkeeping.
- Balances are rebuilt from public RPC events, which expire after about 7 days (see above).
- Both keys are held by one custodian in the demo. In production they would live in separate systems (for example an HSM for Ed25519 and a separate signer for ML-DSA-65), which is the point of requiring both.

## Credits

See [CREDITS.md](CREDITS.md).

## License

MIT
