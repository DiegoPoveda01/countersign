# Strongroom

Quantum-safe custody on Stellar. One Soroban vault holds every customer's coins:

- **Deposits (CAP-84):** each customer gets their own muxed deposit address (`vault + customer id`). The SAC transfer event carries `to_muxed_id`, so the indexer knows whose balance to credit. No account per customer, no reserves.
- **Withdrawals (CAP-87):** the vault is a custom account. Its `__check_auth` requires an Ed25519 signature **and** an ML-DSA-65 (FIPS 204) signature over the same payload, verified on chain with Protocol 30's `ml_dsa_65_verify`. A stolen Ed25519 key moves nothing.

Built for Stellar Hacks: Full Orbit (2026). Testnet only, not audited.

## Testnet evidence

| What | Result | Transaction |
|---|---|---|
| Vault contract | deployed | [`CD6O5OHMI6TDHXXAKP2RPHXRYH73KY4QWK52UI4NIPPT64H2IF2Y25GU`](https://stellar.expert/explorer/testnet/contract/CD6O5OHMI6TDHXXAKP2RPHXRYH73KY4QWK52UI4NIPPT64H2IF2Y25GU) |
| Deposit, customer 1001, 5 XLM | credited by `to_muxed_id` | [`292c825c…7dd6`](https://stellar.expert/explorer/testnet/tx/292c825ca7792c20105599bf11008d2360e1dbddc085dcc0809ff8782ca47dd6) |
| Deposit, customer 1002, 10 XLM | credited by `to_muxed_id` | [`6a62d31d…0abd`](https://stellar.expert/explorer/testnet/tx/6a62d31de895422f59cbfe49bd65b75c25d6de65323726b1b46eb20b97510abd) |
| Withdrawal, Ed25519 only, 2 XLM | rejected, `Error(Auth, InvalidAction)` | fails in simulation |
| Withdrawal, Ed25519 + ML-DSA-65, 2 XLM | released | [`da322e91…4bae`](https://stellar.expert/explorer/testnet/tx/da322e9180eede1b77e13bee8e728c79ad571ef547ce505f95e1e993c9464bae) |

## Repository

- `web/`: landing page and console (Next.js 16, React 19, Tailwind 4, Motion). The vault illustration is SVG drawn in code and driven by scroll.
- `contracts/`: the Soroban vault (coming next).

## Run the web app

```bash
cd web
npm install
npm run dev   # http://localhost:3000
```

## License

MIT
