# Countersign site

The page at https://countersign-vault.vercel.app. Next.js, static, no backend: the live panels read a public Stellar testnet RPC from the browser.

```bash
npm ci --prefix ../sdk   # the site imports the SDK from ../sdk
npm install
npm run dev              # http://localhost:3000
```

Checks: `npx eslint . && npx tsc --noEmit && npm run build`.

| Where | What |
|---|---|
| `app/page.tsx` | The page. |
| `lib/evidence.ts` | The recorded testnet and mainnet runs, copied from `../evidence/*.json`. |
| `components/live-ledger.tsx` | Per-customer deposits rebuilt from the asset contract's events. |
| `components/live-policy.tsx` | The vault's policy read from contract storage. |
| `components/sandbox.tsx` | Make a testnet vault in the tab and try to break it. |
| `components/section-art.tsx` | The diagrams, drawn as SVG in code. |

After a new `npm run demo` in `../sdk`, update `lib/evidence.ts` and `VAULT_TOPIC` in `components/live-ledger.tsx` from the new evidence.
