// Re-checks evidence/testnet.json against Stellar testnet. Needs no keys.
//
//   cd sdk && npm install && npm run verify
//
// 1. the vault contract exists and stores the published signer keys
// 2. every deposit address decodes to (vault, customer id) and its tx succeeded
// 3. the hybrid withdrawal tx succeeded
// 4. a withdrawal signed with an Ed25519 key but no ML-DSA-65 key is refused
//    right now, in simulation (nothing is submitted)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { Vault, ed25519OnlySigner, generateKeys, hybridSigner, parseDepositAddress, tally, toHex } from "../src/index.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const evidence = JSON.parse(readFileSync(new URL("../../evidence/testnet.json", import.meta.url), "utf8"));
const vault = Vault.connect({ contractId: evidence.vault });

let failed = 0;
const check = async (label: string, fn: () => Promise<boolean | string>) => {
  try {
    const r = await fn();
    const ok = r === true || typeof r === "string";
    if (!ok) failed++;
    console.log(`${ok ? "ok  " : "FAIL"}  ${label}${typeof r === "string" ? `  (${r})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${label}  (${(e as Error).message.split("\n")[0]})`);
  }
};

const txSucceeded = async (hash: string) => {
  const res = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!res.ok) throw new Error(`horizon ${res.status}`);
  return (await res.json()).successful === true;
};

console.log(`vault ${evidence.vault} on ${evidence.network}\n`);

await check("vault stores the published Ed25519 and ML-DSA-65 keys", async () => {
  const s = await vault.signers();
  const pqHash = createHash("sha256").update(s.pq).digest("hex");
  return toHex(s.ed) === evidence.signers.ed25519 && pqHash === evidence.signers.mlDsa65Sha256 && s.pq.length === 1952;
});

for (const d of evidence.deposits) {
  await check(`deposit ${d.customerId}: address belongs to the vault`, async () => {
    const p = parseDepositAddress(d.address);
    return p.vaultId === evidence.vault && p.customerId === BigInt(d.customerId);
  });
  await check(`deposit ${d.customerId}: tx ${d.hash.slice(0, 8)} succeeded`, () => txSucceeded(d.hash));
}

await check(`hybrid withdrawal: tx ${evidence.withdrawal.hash.slice(0, 8)} succeeded`, () =>
  txSucceeded(evidence.withdrawal.hash),
);

// Simulation needs an existing source account but no signature: a public key
// alone (here, the recorded destination) cannot sign, so nothing can be sent.
const payer = Keypair.fromPublicKey(evidence.withdrawal.to);
const probe = { to: payer.publicKey(), amount: 1n, feePayer: payer };

await check("withdrawal without the ML-DSA-65 signature is refused now", async () => {
  const r = await vault.withdraw({ ...probe, signer: ed25519OnlySigner(generateKeys()) });
  return r.ok ? false : r.reason.split("\n")[0].slice(0, 60);
});

await check("withdrawal signed with the wrong pair of keys is refused now", async () => {
  const r = await vault.withdraw({ ...probe, signer: hybridSigner(generateKeys()) });
  return r.ok ? false : r.reason.split("\n")[0].slice(0, 60);
});

await check("vault balance", async () => `${Number(await vault.balance()) / 1e7} XLM`);

// Rebuild per-customer balances from the asset contract's events alone.
await check("per-customer deposits rebuilt from chain events match the evidence", async () => {
  const first = await (await fetch(`${HORIZON}/transactions/${evidence.deposits[0].hash}`)).json();
  const expired = "skipped: the deposits are older than the RPC's event window (about 7 days)";
  const moves = await vault.movements(undefined, first.ledger).catch((e: Error) => {
    if (/startLedger/i.test(e.message)) return null;
    throw e;
  });
  if (!moves) return expired;
  const t = tally(moves);
  const xlm = (stroops: bigint) => Number(stroops) / 1e7;
  const allMatch = evidence.deposits.every(
    (d: { customerId: string; amount: string }) => t.customers.get(BigInt(d.customerId)) === BigInt(d.amount),
  );
  return allMatch && t.net === (await vault.balance())
    ? [...t.customers].map(([id, v]) => `${id}: ${xlm(v)}`).join(", ") + ` XLM, withdrawn ${xlm(t.withdrawn)}`
    : false;
});

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
