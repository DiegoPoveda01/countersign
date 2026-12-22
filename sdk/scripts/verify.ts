// Re-checks evidence/testnet.json against Stellar testnet. Needs no keys.
//
//   cd sdk && npm install && npm run verify
//
// 1. the vault contract exists and stores the published signer keys and policy
// 2. every deposit address decodes to (vault, customer id) and its tx succeeded
// 3. every recorded action succeeded: the hybrid withdrawal, the pending
//    destination, the guardian's veto and freeze, the recovery proposal, the
//    guardian's veto of it, the delayed unfreeze and the guardian's replacement
// 4. the guardian and the recovery address are contracts that need both keys
// 5. a withdrawal carrying a valid signature by the vault's own Ed25519 key,
//    but none by the ML-DSA-65 key, is refused right now, in simulation
//    (nothing is submitted)
// 6. per-customer balances rebuilt from chain events match the deposits
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { SIZES, Vault, fromHex, generateKeys, hybridSigner, parseDepositAddress, reviewPrepared, tally, toHex } from "../src/index.ts";

const HORIZON = "https://horizon-testnet.stellar.org";
const evidence = JSON.parse(readFileSync(new URL("../../evidence/testnet.json", import.meta.url), "utf8"));
const vault = Vault.connect({ contractId: evidence.vault });

let failed = 0;
let skipped = 0;
const check = async (label: string, fn: () => Promise<boolean | string | { skip: string }>) => {
  try {
    const r = await fn();
    if (typeof r === "object") {
      skipped++;
      console.log(`skip  ${label}  (${r.skip})`);
      return;
    }
    if (r === false) failed++;
    console.log(`${r === false ? "FAIL" : "ok  "}  ${label}${typeof r === "string" ? `  (${r})` : ""}`);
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

await check("vault enforces the published policy (daily limit, treasury, guardian, recovery, delay)", async () => {
  const [config, policy, treasuryFrom, frozen, unfreezeAt, recovery] = await Promise.all([
    vault.config(),
    vault.policy(evidence.policy.asset),
    vault.allowedFrom(evidence.policy.treasury),
    vault.frozen(),
    vault.unfreezeAt(),
    vault.recovery(),
  ]);
  const ok =
    config.guardian === evidence.policy.guardian &&
    config.recovery === evidence.policy.recovery &&
    config.delay === evidence.policy.delaySeconds &&
    policy.limit === BigInt(evidence.policy.dailyLimit) &&
    treasuryFrom === 0 &&
    // The demo ends with an unfreeze that waits out the delay.
    (!frozen || unfreezeAt !== null) &&
    recovery === null;
  const state = frozen ? `, frozen until ${new Date(unfreezeAt! * 1000).toISOString()}` : "";
  return ok ? `${Number(policy.limit) / 1e7} XLM a day, ${config.delay / 3600} h delay${state}` : false;
});

await check("guardian and recovery address each need Ed25519 and ML-DSA-65", async () => {
  const roles = [evidence.policy.guardian, evidence.policy.recovery] as string[];
  const same = await Promise.all(
    roles.map(async (contractId) => {
      const code = await vault.server.getContractWasmByContractId(contractId);
      const { ed, pq } = await Vault.connect({ contractId }).signers();
      const hash = createHash("sha256").update(code).digest("hex");
      return hash === evidence.roleWasmHash && ed.length === SIZES.edPk && pq.length === SIZES.pqPk;
    }),
  );
  return same.every(Boolean) && `both run countersign-role ${evidence.roleWasmHash.slice(0, 8)}`;
});

for (const d of evidence.deposits) {
  await check(`deposit ${d.customerId}: address belongs to the vault`, async () => {
    const p = parseDepositAddress(d.address);
    return p.vaultId === evidence.vault && p.customerId === BigInt(d.customerId);
  });
  await check(`deposit ${d.customerId}: tx ${d.hash.slice(0, 8)} succeeded`, () => txSucceeded(d.hash));
}

for (const a of evidence.actions as { name: string; hash: string }[]) {
  await check(`${a.name}: tx ${a.hash.slice(0, 8)} succeeded`, () => txSucceeded(a.hash));
}

// Simulation needs an existing source account but no signature: a public key
// alone (here, the recorded destination) cannot sign, so nothing can be sent.
const payer = Keypair.fromPublicKey(evidence.withdrawal.to);
const probe = { to: payer.publicKey(), amount: 1n, feePayer: payer };

await check("withdrawal signed by the vault's real Ed25519 key alone is refused now", async () => {
  const { request, ed } = evidence.ed25519Only;
  const latest = (await vault.server.getLatestLedger()).sequence;
  if (request.validUntil <= latest) return { skip: "the recorded signature has expired; npm run demo makes a new one" };
  // The Ed25519 half is genuine: made by the key the vault stores, over this exact withdrawal.
  const [payload] = (await reviewPrepared(request)).payloads;
  const signature = fromHex(ed[0]);
  const vaultKey = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey((await vault.signers()).ed));
  if (request.vault !== evidence.vault || !vaultKey.verify(payload, signature)) return false;
  const r = await vault.submitPrepared(request, [{ ed: signature, pq: new Uint8Array(SIZES.pqSig) }], payer);
  return r.ok ? false : `its signature is valid; ${r.reason.split("\n")[0].slice(0, 60)}`;
});

await check("withdrawal signed with the wrong pair of keys is refused now", async () => {
  const r = await vault.withdraw({ ...probe, signer: hybridSigner(generateKeys()) });
  return r.ok ? false : r.reason.split("\n")[0].slice(0, 60);
});

await check("vault balance", async () => `${Number(await vault.balance()) / 1e7} XLM`);

// Rebuild per-customer balances from the asset contract's events alone.
await check("per-customer deposits rebuilt from chain events match the evidence", async () => {
  const expired = "the deposits are older than the RPC's event window (about 7 days)";
  const busy = "the public RPC refused the event scan (processing limit); run again later";
  const moves = await vault.movements(undefined, evidence.deployLedger).catch((e: { message?: string }) => {
    if (/startLedger/i.test(e.message ?? "")) return expired;
    if (/processing limit/i.test(e.message ?? "")) return busy;
    throw e;
  });
  if (typeof moves === "string") return { skip: moves };
  const t = tally(moves);
  const xlm = (stroops: bigint) => Number(stroops) / 1e7;
  const allMatch = evidence.deposits.every(
    (d: { customerId: string; amount: string }) => t.customers.get(BigInt(d.customerId)) === BigInt(d.amount),
  );
  return allMatch && t.net === (await vault.balance())
    ? [...t.customers].map(([id, v]) => `${id}: ${xlm(v)}`).join(", ") + ` XLM, withdrawn ${xlm(t.withdrawn)}`
    : false;
});

const rest = skipped ? `, ${skipped} skipped` : "";
console.log(failed ? `\n${failed} check(s) failed${rest}` : `\nall checks passed${rest}`);
process.exit(failed ? 1 : 0);
