#!/usr/bin/env node
// countersign: command line for a Countersign vault on testnet.
//
// Withdrawals are signed in separate steps so the two keys never need to be
// on the same machine:
//
//   countersign prepare <vault> --to G... --amount 2 --payer G...   > req.json
//   countersign sign req.json --ed ed.key.json        (machine A, Ed25519 only)
//   countersign sign req.json --pq pq.key.json        (machine B, ML-DSA-65 only)
//   COUNTERSIGN_PAYER_SECRET=S... countersign submit req.json
//
// The request file holds only public data: the call, the authorization entries
// and the 32-byte payloads both keys sign. Each signature is checked against
// the vault's stored public key before it is written.
//
// Read-only commands: address, balances, policy. `keys` makes a new key pair
// as two files, one per custodian.

import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair } from "@stellar/stellar-sdk";
import {
  Vault,
  depositAddress,
  fromHex,
  generateKeys,
  publicKeys,
  tally,
  toHex,
  type PreparedCall,
} from "../src/index.ts";

const USAGE = `usage:
  countersign address  <vault> <customer-id>
  countersign balances <vault> [--from-ledger N]
  countersign policy   <vault> [--asset C...]
  countersign keys     --ed-out ed.key.json --pq-out pq.key.json
  countersign prepare  <vault> --to G... --amount XLM --payer G... [--out req.json]
  countersign sign     <req.json> --ed <key.json> | --pq <key.json>
  countersign submit   <req.json>        (fee payer secret in COUNTERSIGN_PAYER_SECRET)`;

/** Request file: a prepared call plus whatever signatures have been added. */
type Request = PreparedCall & { ed?: string[]; pq?: string[] };

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    to: { type: "string" },
    amount: { type: "string" },
    payer: { type: "string" },
    out: { type: "string" },
    ed: { type: "string" },
    pq: { type: "string" },
    asset: { type: "string" },
    "from-ledger": { type: "string" },
    "ed-out": { type: "string" },
    "pq-out": { type: "string" },
  },
});
const [command, target, extra] = positionals;
const xlm = (stroops: bigint) => `${Number(stroops) / 1e7} XLM`;
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
const need = <T>(v: T | undefined, what: string): T => v ?? fail(`missing ${what}\n\n${USAGE}`);
const readJSON = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;

switch (command) {
  case "address": {
    console.log(depositAddress(need(target, "<vault>"), BigInt(need(extra, "<customer-id>"))));
    break;
  }

  case "balances": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const from = values["from-ledger"] ? Number(values["from-ledger"]) : undefined;
    const t = tally(await vault.movements(undefined, from));
    for (const [id, amount] of [...t.customers].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      console.log(`customer ${id}  ${xlm(amount)}  ${depositAddress(target, id)}`);
    }
    if (t.untagged) console.log(`untagged deposits  ${xlm(t.untagged)}`);
    console.log(`withdrawn  ${xlm(t.withdrawn)}`);
    console.log(`on chain   ${xlm(await vault.balance())}`);
    break;
  }

  case "policy": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const [config, policy, frozen, recovery] = await Promise.all([
      vault.config(),
      vault.policy(values.asset),
      vault.frozen(),
      vault.recovery(),
    ]);
    console.log(`daily limit     ${xlm(policy.limit)} (spent today ${xlm(policy.spentToday)})`);
    if (policy.pendingEta > 0) {
      console.log(`pending limit   ${xlm(policy.pendingLimit)} from ${new Date(policy.pendingEta * 1000).toISOString()}`);
    }
    console.log(`delay           ${config.delay / 3600} h for new destinations, raised limits and recovery`);
    console.log(`guardian        ${config.guardian} (can freeze and veto, cannot move funds)`);
    console.log(`recovery        ${config.recovery}`);
    console.log(`frozen          ${frozen}`);
    console.log(
      `recovery state  ${recovery ? `new keys proposed, usable from ${new Date(recovery.eta * 1000).toISOString()}` : "none"}`,
    );
    break;
  }

  case "keys": {
    const keys = generateKeys();
    const pub = publicKeys(keys);
    const edOut = need(values["ed-out"], "--ed-out");
    const pqOut = need(values["pq-out"], "--pq-out");
    writeFileSync(edOut, JSON.stringify({ edSeed: toHex(keys.edSeed) }) + "\n", { mode: 0o600, flag: "wx" });
    writeFileSync(pqOut, JSON.stringify({ pqSeed: toHex(keys.pqSeed) }) + "\n", { mode: 0o600, flag: "wx" });
    console.log(`wrote ${edOut} and ${pqOut}: give each to a different custodian`);
    console.log(`ed25519 public key  ${toHex(pub.ed)}`);
    console.log(`ml-dsa-65 key sha256 ${sha256(pub.pq)}`);
    break;
  }

  case "prepare": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const amount = BigInt(Math.round(Number(need(values.amount, "--amount")) * 1e7));
    const req = await vault.prepareWithdrawal({
      to: need(values.to, "--to"),
      amount,
      feePayer: need(values.payer, "--payer"),
      asset: values.asset,
    });
    if ("ok" in req) fail(`refused before signing: ${req.error ?? req.reason}`);
    const json = JSON.stringify(req, null, 2) + "\n";
    if (values.out) writeFileSync(values.out, json);
    else process.stdout.write(json);
    console.error(`${req.payloads.length} payload(s) to sign with both keys, valid until ledger ${req.validUntil}`);
    break;
  }

  case "sign": {
    const file = need(target, "<req.json>");
    const req = readJSON<Request>(file);
    const vault = Vault.connect({ contractId: req.vault, networkPassphrase: req.network });
    const stored = await vault.signers();
    if (values.ed) {
      const seed = fromHex(need(readJSON<{ edSeed?: string }>(values.ed).edSeed, "edSeed in key file"));
      const kp = Keypair.fromRawEd25519Seed(Buffer.from(seed));
      if (toHex(kp.rawPublicKey()) !== toHex(stored.ed)) fail("this Ed25519 key is not the vault's");
      req.ed = req.payloads.map((p) => toHex(kp.sign(Buffer.from(fromHex(p)))));
      console.log(`signed ${req.ed.length} payload(s) with Ed25519`);
    } else if (values.pq) {
      const seed = fromHex(need(readJSON<{ pqSeed?: string }>(values.pq).pqSeed, "pqSeed in key file"));
      const { publicKey, secretKey } = ml_dsa65.keygen(seed);
      if (toHex(publicKey) !== toHex(stored.pq)) fail("this ML-DSA-65 key is not the vault's");
      req.pq = req.payloads.map((p) => toHex(ml_dsa65.sign(fromHex(p), secretKey)));
      console.log(`signed ${req.pq.length} payload(s) with ML-DSA-65`);
    } else {
      fail(`pass --ed or --pq\n\n${USAGE}`);
    }
    writeFileSync(file, JSON.stringify(req, null, 2) + "\n");
    break;
  }

  case "submit": {
    const req = readJSON<Request>(need(target, "<req.json>"));
    if (!req.ed || !req.pq) fail(`missing the ${req.ed ? "ML-DSA-65" : "Ed25519"} signature: run sign first`);
    const payer = Keypair.fromSecret(need(process.env.COUNTERSIGN_PAYER_SECRET, "COUNTERSIGN_PAYER_SECRET"));
    const vault = Vault.connect({ contractId: req.vault, networkPassphrase: req.network });
    const sigs = req.payloads.map((_, i) => ({ ed: fromHex(req.ed![i]), pq: fromHex(req.pq![i]) }));
    const r = await vault.submitPrepared(req, sigs, payer);
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log(`released  ${r.hash}`);
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  default:
    console.log(USAGE);
    if (command) process.exit(1);
}
