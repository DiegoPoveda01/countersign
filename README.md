# Countersign

**Steal both keys. You still can't rob it.** An exchange's shared wallet is only as safe as its keys. Countersign adds rules that the keys alone cannot break at once. It is quantum-safe custody for exchanges and custodians on Stellar: a thief with both keys meets an allowlist, a daily limit and a 24-hour wait in which a guardian can veto.

Four ways to check it, shortest first:

1. **On mainnet.** [0.25 USDC released](https://stellar.expert/explorer/public/tx/62997448ebf7b7275793b57a669089ef860f6b8c89a9b9fed247fb5ff460cfc3) by a withdrawal that carries both signatures, Ed25519 and ML-DSA-65. The rest of that run is under [Mainnet](#mainnet).
2. **In your browser.** [Make a vault on testnet and rob it](https://countersign-vault.vercel.app/#sandbox): about a minute, no wallet needed.
3. **On video.** [85 seconds](https://countersign-vault.vercel.app/countersign.mp4), with its [text](web/public/countersign.en.vtt).
4. **From a clone.** `cd sdk && npm install && npm run demo` walks through every rule on a new testnet vault in about 100 seconds. [AGENTS.md](AGENTS.md#claims-and-where-to-check-them) lists each claim with the code and the test behind it.

One Soroban vault holds every customer's funds:

- **Deposits (CAP-84).** Each customer gets a muxed deposit address: the vault's contract id plus a 64-bit customer id (`W…`). The transfer event names the customer (`to_muxed_id`), so each customer's deposits come straight from chain events. No account per customer, no reserves.
- **Withdrawals (CAP-87).** The vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same payload, both verified on chain (`ed25519_verify`, `ml_dsa_65_verify`, Protocol 30).
- **Policy, on chain.** Both signatures are not enough on their own. A withdrawal must also go to an approved destination, fit a daily limit and find the vault open. Loosening the policy waits 24 hours; a guardian can freeze the vault and veto changes but never move funds; a recovery address can install new keys after the delay. Guardian and recovery are accounts that need both signatures too, so breaking Ed25519 opens no side door. If both keys are stolen, the guardian's freeze holds: while frozen the keys cannot rotate, cancel a recovery, change the policy or unfreeze at once. This needs a guardian who watches: a destination or a higher limit asked for with stolen keys applies after 24 hours unless the guardian vetoes it. A freeze stops every withdrawal but does not cancel that request, so the guardian should do both.

Built for Stellar Hacks: Full Orbit (2026). **Testnet and a small mainnet deployment; not audited.** Live site: https://countersign-vault.vercel.app

## Why

**The problem.** A Stellar account that pools many customers' funds is only as safe as its Ed25519 keys: one key, or a threshold of several. A quantum computer that breaks Ed25519 could forge every one of those signatures and empty it, and the public keys it would start from are already on the ledger: a `G…` address is one. Key theft is the same failure without the quantum computer.

**Who it is for.** Custodians, exchanges, wallets and treasuries on Stellar that hold funds for many customers and have to answer "what happens if the key leaks?" to auditors and regulators.

**Where it sits.** It is the reserve, not the hot wallet. Customers deposit straight into the vault; the vault refills the hot wallet that pays them out, up to a daily limit. A new destination waits 24 hours, so the vault does not pay arbitrary customer addresses on demand, on purpose: what a stolen hot wallet can lose is what was refilled.

**How a custodian adopts it.** A pilot runs next to the existing hot wallet: one vault, that hot wallet as the only destination, a small daily limit. The Ed25519 key stays wherever the custodian keeps keys today; the ML-DSA-65 key lives in a second signing service run by other people, and the CLI's `prepare` / `sign` / `submit` is that handoff. Any Stellar asset works through its asset contract, USDC included, with its own daily limit. Customers get a `W…` deposit address instead of an address and a memo, and the indexer credits them from `to_muxed_id`; the sending wallet has to support `W…` addresses, which are as new as Protocol 30 (see [Limits](#limits)). The custodian pays the fees: about 1.2 XLM once to deploy a vault with its guardian and recovery accounts (the code is already uploaded), then 0.002 to 0.035 XLM a withdrawal, as charged on mainnet.

**Why now.** Protocol 30 added on-chain ML-DSA-65 verification (CAP-87) and muxed contract addresses (CAP-84). Before it, a post-quantum vault with per-customer deposit addresses could not be built on Stellar. NIST standardised ML-DSA in 2024, and [NIST IR 8547](https://csrc.nist.gov/pubs/ir/8547/final) (October 2026) marks quantum-vulnerable signatures such as EdDSA deprecated after 2030 and disallowed under its standards after 2035. The move has started: Fireblocks is [migrating its platform and wallet signing](https://www.fireblocks.com/blog/post-quantum-readiness-roadmap) in phases through the end of 2027.

**Why both signatures.** ML-DSA is young. Stellar [says](https://stellar.org/quantum-readiness) that recent research, a theoretical attack at much larger settings than ML-DSA uses, poses no practical danger today but does reduce long-term confidence in this kind of math. With Ed25519 required as well, a flaw in either scheme alone does not open the vault.

**What else exists on Stellar.** Stellar's [quantum-readiness plan](https://stellar.org/quantum-readiness) adds post-quantum signers to ordinary accounts in Q1 2027, and lists Crossmint, Utila and Volta Circuit as already supporting post-quantum signatures. [Volta Circuit](https://www.voltacircuit.com/blog/post-quantum-ready-on-stellar), the closest to this one, is a multisig vault that can have an ML-DSA-65 owner among its owners. Its [version 2](https://docs.voltacircuit.com/stellar/v2/), on testnet, adds delays, cancelling and a minority veto. Volta has published audits; Countersign has none. [OpenZeppelin's smart accounts](https://docs.openzeppelin.com/stellar-contracts/accounts/policies) ship threshold and spending-limit policies, with Ed25519 and WebAuthn verifiers. Requiring both signatures is not new either: [Nido](https://developers.stellar.org/docs/build/quantum-readiness/ecosystem), a passkey wallet, does it by default. What Countersign adds, going by those projects' documentation in December 2026, is the custody side in one contract: an allowlist, daily limit, freeze and recovery that still hold when both keys are in the wrong hands, and a deposit address per customer on the vault itself.

**Why not a custody provider's policy engine?** Its rules normally run on the provider's servers, so they hold as long as those servers do. Here the ledger enforces them: whoever holds both keys still meets the allowlist, the daily limit and the 24-hour delay, and anyone can read the rules on chain. The two can be used together.

## Run the demo (one command)

Requirements: Node 22.18+. No Stellar account, CLI identity or environment variables.

```bash
cd sdk && npm install && npm run demo
```

It creates throwaway testnet accounts (funded by friendbot), deploys a fresh vault with a 5 XLM daily limit, and walks through the whole product on testnet:

1. Three customers deposit to their own `W…` addresses.
2. A withdrawal signed with Ed25519 alone is refused; with both keys it is released.
3. With both keys: an unapproved destination, another customer's id at an approved one, an amount over the daily limit, and a destination still in its 24 h wait are each refused, by name.
4. The guardian vetoes the pending destination and freezes the vault. Withdrawals and new destinations are refused.
5. The recovery address proposes new keys; its Ed25519 key alone cannot. Installing them early is refused, and while the vault is frozen both keys together can neither cancel the recovery nor unfreeze.
6. The guardian vetoes the recovery and both keys ask to unfreeze, which applies 24 h later.
7. The vault's keys and the recovery address together replace the guardian; the keys and the new guardian together replace the recovery address.

It overwrites [`evidence/testnet.json`](evidence/testnet.json) with your run, so `npm run verify` then checks your vault; `git restore evidence/testnet.json` brings back the recorded one the site shows. Keys go to `.keys/` (git-ignored, testnet only). If you have built the contract (`stellar contract build`), the demo uploads your WASM; otherwise it reuses the WASM already on testnet.

## Check it yourself

No keys needed. This re-reads the vault, its code, its policy and every recorded transaction from testnet (what each one called, with which arguments, not only that it succeeded), and asks the live vault to release funds with a genuine Ed25519 signature from its own key and no valid ML-DSA-65 one (simulation only, nothing is sent):

```bash
cd sdk && npm install && npm run verify
npm run verify -- mainnet      # the same for the mainnet run below; read-only
npm run verify -- mainnet-v1   # and for the first mainnet vault
```

```
ok    vault runs the published WASM  (d43e73e9)
ok    vault stores the published Ed25519 and ML-DSA-65 keys
ok    vault enforces the published policy (daily limit, treasury, guardian, recovery, delay)  (5 XLM a day, 24 h delay)
ok    guardian and recovery address each need Ed25519 and ML-DSA-65  (both run countersign-role 8b3c8357)
ok    deposit 1001: address belongs to the vault
ok    deposit 1001: tx e7c32682 paid 5 XLM to it
...
ok    replace the guardian: tx b82fb51b did that
ok    replace the recovery address: tx 6005d707 did that
ok    withdrawal signed by the vault's real Ed25519 key alone is refused now  (its signature is valid; HostError: Error(Auth, InvalidAction))
ok    withdrawal signed with the wrong pair of keys is refused now  (HostError: Error(Auth, InvalidAction))
ok    vault still holds what the run left in it  (16 XLM)
ok    per-customer deposits rebuilt from chain events match the evidence  (1001: 5, 1002: 10, 1003: 3 XLM, withdrawn 2)
all checks passed
```

## Testnet evidence

Vault [`CDLKYO6G…ZURX`](https://stellar.expert/explorer/testnet/contract/CDLKYO6GAUA47U2A2MNC2JDA5LU4RF6WK75TL2FYORELLLPEJDCCZURX) (WASM `d43e73e9…`), from the run recorded in [`evidence/testnet.json`](evidence/testnet.json). Its guardian [`CAGF7SZ6…7RQU`](https://stellar.expert/explorer/testnet/contract/CAGF7SZ6HNPLT4SRUH7R55MVSV6MO74AKCFXVMQ46PVMRJMJ5STC7RQU) and recovery address [`CAKJMCJK…NYKD`](https://stellar.expert/explorer/testnet/contract/CAKJMCJK7W54KMPVKPRRBZW34RBX2UPE4DKBLRF6ARUZQDWN5ZYKNYKD) are [`contracts/role`](contracts/role/src/lib.rs) accounts (WASM `8b3c8357…`). Both WASMs are the ones CI builds from this repository on Linux with Rust 1.98.1 and stellar-cli 30.0.1; the `wasm-matches-testnet` job rebuilds them on every push and checks the bytes. A Windows build compiles the same code but orders a few functions differently, so its hash differs.

| What | Result | Transaction |
|---|---|---|
| Deposit, customer 1001, 5 XLM | credited by `to_muxed_id` | [`e7c32682…2b8a`](https://stellar.expert/explorer/testnet/tx/e7c326829ccdbe13fe6cb1b75d35f3155ac37a073ad4d8aab7185ba0885b2b8a) |
| Deposit, customer 1002, 10 XLM | credited by `to_muxed_id` | [`b70caf6f…4450`](https://stellar.expert/explorer/testnet/tx/b70caf6ffdb1635cd535b9225b18027c425cf2bf1ab8294e960aee0dfb1a4450) |
| Deposit, customer 1003, 3 XLM | credited by `to_muxed_id` | [`47be9c9c…039b`](https://stellar.expert/explorer/testnet/tx/47be9c9c06a26b780bd8bbe56492814fec9bdb8e8aed591e2743089bf1b9039b) |
| Withdrawal, Ed25519 only, 2 XLM | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 2 XLM to the treasury | released | [`94a58d2c…2413`](https://stellar.expert/explorer/testnet/tx/94a58d2c4c79e8aa5fe3e9bb6d06dee48ad34bef901046da7e2f3566f5cf2413) |
| Both keys, unapproved destination | refused, `DestinationNotAllowed` | simulation |
| Both keys, another customer's id at the treasury | refused, `DestinationNotAllowed` | simulation |
| Both keys, 4 XLM (over the 5 XLM daily limit) | refused, `OverDailyLimit` | simulation |
| Allow a new destination | pending 24 h | [`fc21362b…2ca3`](https://stellar.expert/explorer/testnet/tx/fc21362b869c0eae26dd847b5aecb0c9bf5cba9b911b513eda4c8f562d592ca3) |
| Both keys, to that pending destination | refused, `DestinationNotAllowed` | simulation |
| Guardian vetoes it | removed | [`801fb478…5711`](https://stellar.expert/explorer/testnet/tx/801fb478b587f3d8f7a8de329a359b61a59915443c7d3c11f45612034be15711) |
| Guardian freezes the vault | frozen | [`e839bbe2…c470`](https://stellar.expert/explorer/testnet/tx/e839bbe21a44a6854bf1bc9e8d99b7a03554cfa08d79567c57a17ec1e3bfc470) |
| Both keys, vault frozen | refused, `Frozen` | simulation |
| Both keys add a destination while frozen | refused, `Frozen` | simulation |
| Recovery address, Ed25519 only, proposes new keys | refused, `Error(Auth, InvalidAction)` | simulation |
| Recovery address proposes new keys | pending 24 h | [`e1bdc1e0…74b4`](https://stellar.expert/explorer/testnet/tx/e1bdc1e010c11ff74a41aa5b8232badbf471711dcc2a375d6baa0830a99b74b4) |
| Install them before the delay | refused, `RecoveryNotReady` | simulation |
| Both keys cancel the recovery while frozen | refused, `Frozen` | simulation |
| Both keys unfreeze while the recovery waits | refused, `RecoveryPending` | simulation |
| Guardian vetoes the recovery | cancelled | [`daca8554…b8e0`](https://stellar.expert/explorer/testnet/tx/daca855407b6e9f6e05ba2ffd084c5bc7915e9563c6cf93d3c6b46d39beeb8e0) |
| Both keys ask to unfreeze | open 24 h later | [`f9699fb3…48de`](https://stellar.expert/explorer/testnet/tx/f9699fb3458f3a8bab832678ed57c98ba3e76151153e0bf7471eeca90f0948de) |
| Vault keys and recovery address replace the guardian | replaced | [`b82fb51b…1583`](https://stellar.expert/explorer/testnet/tx/b82fb51b2cbfcadb9f1b0eb3fc4b881ccae5779f2935f108c9be25a2788e1583) |
| Vault keys and guardian replace the recovery address | replaced | [`6005d707…9b84`](https://stellar.expert/explorer/testnet/tx/6005d707999e4cb23eca33912ae2fe3a0b07a5453c49306fbce81c2200af9b84) |

On an earlier testnet vault ([`CAINXI2O…2QQ7`](https://stellar.expert/explorer/testnet/contract/CAINXI2O4W47IYIT77QJP66MVR2XW6RI4OM5E6TWUVDNXLWBSF5Y2QQ7)), 1 XLM went to the treasury with the split-signing CLI below ([`8df9ac79…dced5`](https://stellar.expert/explorer/testnet/tx/8df9ac79e20d91edca75a710c6146bb1c8f207891896f62fa9f62f3b6dddced5)); a 3 XLM request the same day was refused with `OverDailyLimit`.

### The delays, run to the end

The vault above waits 24 hours, so its run shows changes being asked for, refused early and vetoed. A second vault, [`CCX7BF5X…KNZX`](https://stellar.expert/explorer/testnet/contract/CCX7BF5XF3Q3M3TK45XNJ7JVQLZYMDZPL7HZJ5YEAS23B2OB5O3HKNZX), runs the same WASM with a delay of one minute and shows them take effect. `npm run demo:delays` repeats it in about 6 minutes; the run is in [`evidence/delays.json`](evidence/delays.json), and `npm run verify` checks on the ledger that each change came at least the delay after it was asked for.

| Change | Before the delay | After it |
|---|---|---|
| A new destination ([`274cdeb0…9c2e`](https://stellar.expert/explorer/testnet/tx/274cdeb036d6fe04ec96fb83d9a1ba55b8f45884a28c53dbccdfdc7f930c9c2e)) | paying it: refused, `DestinationNotAllowed` | paid: [`5469c338…036f`](https://stellar.expert/explorer/testnet/tx/5469c33836c3ef9fb0646eb888523e792d696ee9ceb90117b0a99d9e35e7036f) |
| Unfreeze ([`2ffb83e8…e7b1`](https://stellar.expert/explorer/testnet/tx/2ffb83e884fe309625d70c15364692797fd726c198ea00d1f4be6aecf0c6e7b1)) | a withdrawal: refused, `Frozen` | withdrawn: [`855bae63…8462`](https://stellar.expert/explorer/testnet/tx/855bae63fa6c1c1f3d08b5eb763fbca525c6a57ef5c298d0e62afde9b68d8462) |
| Recovery, both keys stolen and the vault frozen ([`376b8ef6…9029`](https://stellar.expert/explorer/testnet/tx/376b8ef6ad18e4a4f26ee9eb7b3b44aa374c281650fe2edcfcc4334f02b39029)) | finishing it: refused, `RecoveryNotReady`; the stolen keys cancelling it: refused, `Frozen` | new keys installed: [`2c0f1ef3…d71c`](https://stellar.expert/explorer/testnet/tx/2c0f1ef32b604cc968adc269e39ae8046dd979c23f9dc22819f8674e662ad71c). They unfreeze and withdraw: [`3006fae4…adc2`](https://stellar.expert/explorer/testnet/tx/3006fae410dba080f8c45b43132008da514a91f3421f4ac393c45e317a72adc2); the stolen keys are refused |

Cost of the second key: the signed withdrawal is 4,692 bytes (the ML-DSA-65 signature alone is 3,309) and uses about 4.8M CPU instructions, well inside one Soroban transaction.

## Mainnet

The same contract, byte for byte, runs on Stellar mainnet with real XLM and USDC: vault [`CDLQ7G44…FVXY`](https://stellar.expert/explorer/public/contract/CDLQ7G44CU7D63L6HH3RZFYWDAYFYOAUBZBIZBMCPMBZGKSV34MDFVXY), deployed on 24 December 2026 with a [guardian](https://stellar.expert/explorer/public/contract/CB6ZQ3THK7FSFR5JXBOT2KCUUC4TUGOFEIAYMTXYMNZHOSKILI4VEYWR) and a [recovery address](https://stellar.expert/explorer/public/contract/CAAC3QJI7CJERSICONELQ7QL2QRQJSLWKI36RYXU4M3IS4B62D25DVIV) that each need both signatures. `npm run mainnet` (`sdk/scripts/mainnet.ts`) recorded the run in [`evidence/mainnet.json`](evidence/mainnet.json). Amounts are small and the treasury is the fee payer's own account. Each refusal is set up so the token transfer itself would succeed, so only the vault says no.

| What | Result | Transaction |
|---|---|---|
| Deploy (WASM `d43e73e9…`, 2 XLM and 1 USDC a day, treasury only) | live | [`01e79f9c…b9ef`](https://stellar.expert/explorer/public/tx/01e79f9c711d05118e614c8e3e3c3446e46116981d60d60434effe59f751b9ef) |
| Deposit, customer 1001, 1 XLM | credited by `to_muxed_id` | [`4bd74122…0eb9`](https://stellar.expert/explorer/public/tx/4bd741228a47995d9aacb219df4b1e1ef326741165f029e5d6ebeb3a4caa0eb9) |
| Deposit, customer 1002, 0.5 XLM | credited by `to_muxed_id` | [`8231392f…c2f8`](https://stellar.expert/explorer/public/tx/8231392fb5cbaeb581733d87343fa1fa52f5410be96c4e16f486b06c176dc2f8) |
| Deposit, customer 1003, 1 XLM | credited by `to_muxed_id` | [`a56e65a6…b6f9`](https://stellar.expert/explorer/public/tx/a56e65a64e927fa47f17bc2599b3b726e365d1786fda1b779ca8860d43c0b6f9) |
| Withdrawal, Ed25519 only | refused, `Error(Auth, InvalidAction)` | simulation |
| Withdrawal, both keys, 0.5 XLM to the treasury | released | [`564ec6e0…f6b2`](https://stellar.expert/explorer/public/tx/564ec6e05d60a8f0cbb94910327cfcee5107eb28bff8d0c2f7f5fd6c2574f6b2) |
| Both keys, to an existing account not on the list | refused, `DestinationNotAllowed` | simulation |
| Both keys, over the daily limit | refused, `OverDailyLimit` | simulation |
| Deposit, customer 1001, 0.5 USDC (Circle's) | credited by `to_muxed_id` | [`4f6e0290…418d`](https://stellar.expert/explorer/public/tx/4f6e0290cce9904016ff6dbdde9405c9c08adf1579521599808fc8f5d684418d) |
| Withdrawal, both keys, 0.25 USDC to the treasury | released | [`62997448…cfc3`](https://stellar.expert/explorer/public/tx/62997448ebf7b7275793b57a669089ef860f6b8c89a9b9fed247fb5ff460cfc3) |
| Guardian freezes the vault | frozen | [`e0ee47fc…876d`](https://stellar.expert/explorer/public/tx/e0ee47fc62d92db19bbdcb50302555f0b3a45ab99bef7d80ec30224d87d9876d) |
| Both keys, vault frozen | refused, `Frozen` | simulation |
| Both keys ask to unfreeze | open 24 h later, on 2026-12-25 03:09 UTC | [`ba1b23c6…3ab0`](https://stellar.expert/explorer/public/tx/ba1b23c6f8c46ade6f407556497bf991ce79a4d977eaf2562d19466d8cca3ab0) |

What it cost, in fees actually charged on mainnet:

| Step | XLM | How often |
|---|---|---|
| Upload both WASMs (vault 20.82, role account 4.23) | 25.04 | once per network; already paid, every later vault reuses them |
| Deploy a vault (0.50) with its guardian and recovery accounts (0.36 each) | 1.22 | once per custodian |
| Deposit | under 0.04 | per deposit, paid by the sender |
| Hybrid withdrawal (4,692 bytes, 4.8M CPU instructions) | 0.035 (0.002 to 0.035 across both mainnet vaults) | per withdrawal |
| Refused withdrawal | 0 | refused in simulation, never submitted |

The whole run cost the treasury 28.43 XLM: those fees plus 2 XLM still in the vault. A deposit address costs nothing: it is computed, not created.

**The first mainnet vault.** [`CCB4KVYO…TKTN`](https://stellar.expert/explorer/public/contract/CCB4KVYOACUU37PA45X2XJNMSPCNC44WDITSHYJZ6JAC3MSW6EA7TKTN), from 19 December, runs an earlier version without the freeze locks and with plain Ed25519 guardian and recovery accounts. It is kept because a full 24 h delay ran out there on mainnet: a USDC limit was [asked for](https://stellar.expert/explorer/public/tx/989f6431918448bf6cd83b5db6f717d2c9c525520276d4c1640dddc4e651da45) on 22 December, a 0.5 USDC withdrawal was refused (`OverDailyLimit`, simulation) while it waited, and the same withdrawal was [released](https://stellar.expert/explorer/public/tx/22ce58f92445aea844d403af186ccd7b2b4fe23d711c6bf843357ff8980c3347) on 23 December, after the delay. Its two XLM withdrawals cost 0.035 and 0.002 XLM. `npm run verify -- mainnet-v1` checks it against [`evidence/mainnet-v1.json`](evidence/mainnet-v1.json).

## Two keys, two machines: the CLI

Requiring two keys only helps if they are not on the same machine. The CLI splits a withdrawal into a request file that holds only public data, signed by each custodian with one key:

```bash
# a vault of your own on testnet; sdk/.keys/ is git-ignored
mkdir -p .keys
npm run cli -- payer --out .keys/payer.json                                  # funded by friendbot, prints its G… address
npm run cli -- keys --ed-out .keys/ed.json --pq-out .keys/pq.json --pub-out .keys/pub.json        # one file per custodian
npm run cli -- keys --ed-out .keys/g-ed.json --pq-out .keys/g-pq.json --pub-out .keys/g-pub.json  # guardian
npm run cli -- keys --ed-out .keys/r-ed.json --pq-out .keys/r-pq.json --pub-out .keys/r-pub.json  # recovery
npm run cli -- deploy --keys .keys/pub.json --guardian .keys/g-pub.json --recovery .keys/r-pub.json --allow G… --limit 5 --payer-key .keys/payer.json
npm run cli -- deposit <vault> 1003 --amount 10 --payer-key .keys/payer.json

# a withdrawal, one key at a time
npm run cli -- prepare <vault> --to G… --amount 2 --payer G… --out .keys/req.json
npm run cli -- sign .keys/req.json --ed .keys/ed.json    # custodian A, Ed25519 only
npm run cli -- sign .keys/req.json --pq .keys/pq.json    # custodian B, ML-DSA-65 only
npm run cli -- submit .keys/req.json --payer-key .keys/payer.json

# changing the policy or the keys: same steps, prepare, then sign twice and submit
npm run cli -- prepare-limit <vault> --limit 3 --payer G… --out .keys/req.json
npm run cli -- prepare-allow <vault> <address> --payer G… --out .keys/req.json      # or prepare-disallow
npm run cli -- keys --ed-out .keys/new-ed.json --pq-out .keys/new-pq.json --pub-out .keys/new-pub.json
npm run cli -- prepare-rotate <vault> --keys .keys/new-pub.json --payer G… --out .keys/req.json

# the guardian, when something looks wrong. <address> is the pending destination,
# the asset contract (cancels a limit raise) or the recovery address (cancels a recovery)
npm run cli -- veto <vault> <address> --ed .keys/g-ed.json --pq .keys/g-pq.json --payer-key .keys/payer.json
npm run cli -- freeze <vault> --ed .keys/g-ed.json --pq .keys/g-pq.json --payer-key .keys/payer.json

# opening it again: both keys sign, one at a time, then the delay runs.
# Until it opens, the vault refuses withdrawals and any other change those keys ask for
npm run cli -- prepare-unfreeze <vault> --payer G… --out .keys/open.json   # then sign and submit as above

# a vault key is lost: the recovery address proposes new keys, anyone installs them after the delay
npm run cli -- start-recovery <vault> --keys .keys/new-pub.json --ed .keys/r-ed.json --pq .keys/r-pq.json --payer-key .keys/payer.json
npm run cli -- finish-recovery <vault> --payer-key .keys/payer.json
npm run cli -- prepare-cancel-recovery <vault> --payer G… --out .keys/req.json      # the current keys say no

npm run cli -- policy <vault>      # limit, today's spending, frozen, guardian, recovery
npm run cli -- balances <vault>    # deposits per customer, and withdrawals, from chain events
npm run cli -- address <vault> 1003
```

Signatures on a `prepare` request last one hour; `--valid-hours 24` gives custodians in different places longer. `prepare-limit --limit 0` stops an asset from leaving, at once. Replacing the guardian or the recovery address is in the SDK only (`replaceGuardian`, `replaceRecovery`), with both signers in one process.

Amounts are XLM. `--asset C…` on `deploy`, `deposit`, `prepare`, `prepare-limit`, `policy` and `balances` uses another Stellar asset, by its contract; a `G…` account that pays or receives it needs a trustline.

`sign` does not trust the file: it recomputes the payload from the authorization entry, shows the amount, destination and expiry it authorizes, and asks before signing (`--yes` skips the question). It also checks the key against the one the vault stores; `submit` refuses a request whose payload changed since `prepare`. The fee payer is any funded account: it pays the fee and cannot move vault funds.

## The policy

| Rule | Who changes it | When the change applies |
|---|---|---|
| Destinations allowlist; a muxed `M…`/`W…` address is its own entry | both keys | adding waits 24 h, removing is immediate; both refused while frozen |
| Daily limit per asset (UTC day) | both keys | raising waits 24 h, lowering is immediate; both refused while frozen |
| Freeze | guardian | immediate; a new freeze also cancels a waiting unfreeze |
| Unfreeze | both keys; refused while a recovery waits | 24 h |
| Veto a pending destination, raise or recovery | guardian | immediate |
| Replace the guardian | both keys and the recovery address together | immediate |
| Replace the recovery address | both keys and the guardian together | immediate; drops the recovery it had proposed |
| New keys by rotation | both keys; refused while frozen | immediate; drops a recovery still waiting |
| New keys by recovery | recovery address proposes, anyone installs after the delay; both keys cancel unless frozen | 24 h |

The delay (at most 30 days) is set at deploy and cannot change. Everything a withdrawal is checked against lives in contract storage, so the site's policy panel reads it with one `getLedgerEntries` call.

## Use the SDK

```ts
import { Vault, hybridSigner, tally } from "countersign-vault-sdk";

const vault = Vault.connect({ contractId: "CDLKYO6G…ZURX" }); // testnet by default
vault.depositAddress(1003n);                                  // "WDLKYO6G…NYQQ"

const result = await vault.withdraw({
  to: "G…",
  amount: 20_000_000n,        // stroops
  signer: hybridSigner(keys), // Ed25519 + ML-DSA-65
  feePayer,                   // any funded account; it cannot move vault funds
});
// { ok: false, error: "OverDailyLimit", reason } when the policy refuses

const balances = tally(await vault.movements());
```

Also: `Vault.deploy`, `prepare` / `submitPrepared` (split signing), `setLimit`, `allow`, `disallow`, `freeze`, `veto`, `unfreeze`, `unfreezeAt`, `startRecovery`, `finishRecovery`, `cancelRecovery`, `rotate`, `deployRole`, `replaceGuardian`, `replaceRecovery`, `reviewPrepared` (what a request file really authorizes), and reads for each part of the policy. Refusals carry the vault's error name, decoded from the simulation's diagnostic events.

## Repository

| Path | What |
|---|---|
| [`contracts/vault`](contracts/vault/src/lib.rs) | The Soroban vault: hybrid `__check_auth` with the policy, guardian, timelocked recovery. 20 KB of WASM. |
| [`contracts/role`](contracts/role/src/lib.rs) | The guardian's and recovery address's account: every action needs its Ed25519 and ML-DSA-65 signatures. 4 KB of WASM, 3 tests. |
| [`contracts/vault/src/test.rs`](contracts/vault/src/test.rs) | 44 tests: withdrawals of a real Stellar asset signed at run time with both keys, signatures (either key alone, foreign keys, wrong payload), destinations, someone else's funds, daily limit per asset, across transfers and its reset, delays, freeze and the delayed unfreeze, veto, recovery and its cancellation, stolen keys against a freeze, rotation, replacing a hostile guardian or recovery address, no policy change while frozen, storage lifetime, muxed deposits and destinations, constructor limits. |
| [`sdk/`](sdk/src) | `countersign-vault-sdk`: deploy, deposit addresses, withdrawals, policy calls, split signing, deposits per customer. |
| [`sdk/test`](sdk/test) | SDK tests, including a prepared withdrawal changed in transit (destination, amount, expiry, fee payer) and the review shown before signing. |
| [`sdk/scripts`](sdk/scripts) | `demo.ts` (the one-command testnet run), `delays.ts` (the delays run to the end), `verify.ts` (checks the evidence), `cli.ts` (the CLI), `fixtures.ts` (contract test vectors). |
| [`web/`](web) | Landing page with a live policy panel and a live per-customer ledger, both read from testnet in the browser. Next.js 16, React 19, Tailwind 4, Motion; every illustration is SVG drawn in code. |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | What each key and role can do, the attacks the vault stops, and what it does not cover. |
| [`AGENTS.md`](AGENTS.md) | Where to check each claim, and how to build, test and change the code, for reviewers and coding agents. |

## Build and test

Requirements: Rust with the `wasm32v1-none` target, the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30+, Node 22.18+.

```bash
cargo test                        # 47 contract tests
stellar contract build            # target/wasm32v1-none/release/countersign_{vault,role}.wasm

cd sdk && npm install
npm test                          # SDK tests, including a cross-check against the contract's fixtures
npm run typecheck
npm run demo                      # fresh vault and full walkthrough on testnet

cd ../web && npm install && npm run dev   # http://localhost:3000
```

CI runs on every push: `cargo fmt --check`, `clippy -D warnings`, contract tests on Linux and Windows and WASM build; SDK typecheck, tests and `verify` against testnet; web lint, build and typecheck.

## What is real and what is not

**Real, on testnet and in smaller amounts on mainnet:** the contract and every check it makes, both signature verifications, the policy, guardian and recovery, deposits to muxed addresses, every transaction in the tables above, the balances and policy the website reads live.

**Simplified for the demo:**

- Both keys are generated by the demo on one machine and stored in `.keys/`. The CLI shows how they split across two machines; in production the Ed25519 key would sit in an HSM and the ML-DSA-65 key in a separate signer.
- The demo's fee payer is also the treasury, and the demo holds the guardian's and recovery address's keys as well. In production they would be separate parties (for example a security team and a cold-storage multisig).
- The npm package is not published; the SDK ships in the repo.

## Limits

- **Sending to a `W…` address.** The sender's wallet must accept it. Stellar's [guide](https://developers.stellar.org/docs/build/guides/transactions/send-and-receive-c-accounts) asks apps that accept `C…` to accept `W…` too, but software from before Protocol 30 rejects it. Until a customer's wallet is updated, a custodian can receive at an ordinary `M…` address and sweep into the vault.
- **The scheme is fixed.** The vault verifies Ed25519 and ML-DSA-65 and has no upgrade function. Stellar recommends at least ML-DSA-65, with the option to move to ML-DSA-87, and may retire Ed25519 later. Either change, or a bug, means a new vault: approve its address on the old one, wait out the delay and move the funds within the daily limit. For a large reserve, ask for a higher limit at the same time; it waits the same 24 hours.
- **Safety costs availability.** With the 24-hour delay, any freeze stops withdrawals for at least 24 hours, and a theft for at least 48: recovery first, then the unfreeze. The hot wallet has to hold enough to last through one.
- **What stays on Ed25519.** Validators sign consensus with it, and an asset issued by an ordinary account depends on that account's keys until Stellar adds post-quantum signers. The vault protects its own withdrawals, not those.
- Not audited. The mainnet vaults hold a few XLM and under 1 USDC, for evidence only; do not send funds to them. See [THREAT_MODEL.md](THREAT_MODEL.md) for what the design does not cover.
- Withdrawals are not tagged with a customer, so they count against the vault as a whole. Assigning them to a customer is the custodian's own bookkeeping.
- Balances are rebuilt from public RPC events, which expire after about 7 days. After that the site shows the recorded run and `verify` skips that check; a production custodian would run its own indexer or archive RPC.
- Contract errors from `__check_auth` reach clients as `Error(Auth, InvalidAction)`; the SDK names the cause from the simulation's diagnostic events, which public RPC returns.
- The daily limit uses UTC days (ledger time / 86,400), not a rolling 24-hour window.

## Credits

See [CREDITS.md](CREDITS.md).

## License

MIT
