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
// and the 32-byte payloads both keys sign. `sign` trusts none of it: it
// recomputes the payloads from the entries, shows the call they authorize and
// asks before signing.
//
// Read-only commands: address, balances, policy. `keys` makes a new key pair
// as two files, one per custodian, plus the public half. `payer`, `deploy` and
// `deposit` set up a vault of your own on testnet. The other prepare-* commands
// change the vault's policy or keys, signed and submitted like a withdrawal.
// `freeze` and `veto` are the guardian's, for when something looks wrong;
// `start-recovery` is the recovery address's, for when a vault key is lost.

import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Address, Keypair, nativeToScVal, type xdr } from "@stellar/stellar-sdk";
import {
  Vault,
  depositAddress,
  fromHex,
  generateKeys,
  hybridSigner,
  publicKeys,
  reviewPrepared,
  tally,
  toHex,
  type PreparedCall,
} from "../src/index.ts";

const USAGE = `usage:
  countersign address  <vault> <customer-id>
  countersign balances <vault> [--asset C...] [--from-ledger N]
  countersign policy   <vault> [--asset C...]
  countersign keys     --ed-out ed.key.json --pq-out pq.key.json [--pub-out pub.json]
  countersign payer    --out payer.key.json      (testnet account funded by friendbot)
  countersign deploy   --keys pub.json --guardian <C...|pub.json> --recovery <C...|pub.json>
                       --allow G... --limit N [--asset C...] [--delay-hours 24]
  countersign deposit  <vault> <customer-id> --amount N [--asset C...]
  countersign prepare  <vault> --to G... --amount N --payer G... [--asset C...] [--out req.json]
  countersign prepare-limit    <vault> --limit N --payer G... [--asset C...] [--out req.json]
  countersign prepare-allow    <vault> <address> --payer G... [--out req.json]
  countersign prepare-disallow <vault> <address> --payer G... [--out req.json]
  countersign prepare-rotate   <vault> --keys new.pub.json --payer G... [--out req.json]
  countersign prepare-unfreeze <vault> --payer G... [--out req.json]
  countersign prepare-cancel-recovery <vault> --payer G... [--out req.json]
  countersign sign     <req.json> --ed <key.json> | --pq <key.json> [--yes]
  countersign submit   <req.json>
  countersign freeze   <vault> --ed <key.json> --pq <key.json>             (the guardian's keys)
  countersign veto     <vault> <address> --ed <key.json> --pq <key.json>   (the guardian's keys)
                              <address> is the pending destination, the asset contract (cancels a limit raise)
                              or the recovery address (cancels a recovery)
  countersign start-recovery  <vault> --keys new.pub.json --ed <key.json> --pq <key.json>
                              (the recovery address's keys)
  countersign finish-recovery <vault>                    (anyone, once the delay has passed)

Amounts are XLM, or the Stellar asset whose contract --asset names (7 decimals).
The signatures on a prepare-* request last 1 hour; --valid-hours N changes that (up to 168).
Commands that send a transaction pay fees from --payer-key payer.key.json or from
the secret in COUNTERSIGN_PAYER_SECRET.`;

/** Request file: a prepared call plus whatever signatures have been added. */
type Request = PreparedCall & { ed?: string[]; pq?: string[] };

// A bad argument or an unreachable network is one line, not a stack trace.
process.on("uncaughtException", (e) => fail(e.message.split("\n")[0]));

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
    "pub-out": { type: "string" },
    "payer-key": { type: "string" },
    keys: { type: "string" },
    guardian: { type: "string" },
    recovery: { type: "string" },
    allow: { type: "string" },
    limit: { type: "string" },
    "delay-hours": { type: "string", default: "24" },
    "valid-hours": { type: "string", default: "1" },
    yes: { type: "boolean", default: false },
  },
});
const [command, target, extra] = positionals;
/** 25000000n -> "2.5". Exact, like `stroops` below. */
function decimal(units: bigint): string {
  const digits = String(units < 0n ? -units : units).padStart(8, "0");
  const fraction = digits.slice(-7).replace(/0+$/, "");
  return `${units < 0n ? "-" : ""}${digits.slice(0, -7)}${fraction && `.${fraction}`}`;
}
const xlm = (stroops: bigint) => `${decimal(stroops)} XLM`;
/** An amount of the asset in --asset, or of XLM. */
const money = (units: bigint) => (values.asset ? `${decimal(units)} of asset ${values.asset}` : xlm(units));
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
function fail(message: string): never {
  // Refusals the network raises, not the vault. The vault's own codes stop at 9 and are printed by name.
  if (message.includes("Error(Contract, #10)")) message = "refused: not enough balance of this asset";
  if (message.includes("Error(Contract, #13)")) message = "refused: an account in this transfer has no trustline for this asset";
  if (message.includes("Error(Auth, ExistingValue)")) message = "refused: this request was already used";
  console.error(message);
  process.exit(1);
}
const need = <T>(v: T | undefined, what: string): T => v ?? fail(`missing ${what}\n\n${USAGE}`);
/** "2.5" -> 25000000n. Exact: no rounding, no exponents. */
function stroops(text: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text) ?? fail(`not an amount: ${text} (use up to 7 decimals, like 2.5)`);
  return BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
}
function positive(text: string): bigint {
  const n = stroops(text);
  return n > 0n ? n : fail("the amount must be more than 0");
}
/** --valid-hours in ledgers of about 5 s. */
function validFor(): number {
  const hours = Number(values["valid-hours"]);
  if (!(hours > 0 && hours <= 168)) fail("--valid-hours must be more than 0 and at most 168");
  return Math.ceil(hours * 720);
}
function payerKey(): Keypair {
  const secret = values["payer-key"]
    ? readJSON<{ secret?: string }>(values["payer-key"]).secret
    : process.env.COUNTERSIGN_PAYER_SECRET;
  return Keypair.fromSecret(need(secret, "--payer-key or COUNTERSIGN_PAYER_SECRET"));
}
/** Both key files of the guardian or the recovery address, used together: freezing cannot wait for a second machine. */
async function asRole(vault: Vault, role: "guardian" | "recovery") {
  const { edSeed } = readJSON<{ edSeed?: string }>(need(values.ed, "--ed"));
  const { pqSeed } = readJSON<{ pqSeed?: string }>(need(values.pq, "--pq"));
  const keys = { edSeed: fromHex(need(edSeed, "edSeed in key file")), pqSeed: fromHex(need(pqSeed, "pqSeed in key file")) };
  return { contract: (await vault.config())[role], signer: hybridSigner(keys), feePayer: payerKey() };
}
const readPublic = (file: string) => {
  const j = readJSON<{ ed?: string; pq?: string }>(file);
  return { ed: fromHex(need(j.ed, `ed in ${file}`)), pq: fromHex(need(j.pq, `pq in ${file}`)) };
};
const readJSON = <T>(file: string | URL): T => JSON.parse(readFileSync(file, "utf8")) as T;

function writeRequest(req: Awaited<ReturnType<Vault["prepare"]>>) {
  if ("ok" in req) fail(`refused before signing: ${req.error ?? req.reason}`);
  const json = JSON.stringify(req, null, 2) + "\n";
  if (values.out) writeFileSync(values.out, json);
  else process.stdout.write(json);
  console.error(`${req.payloads.length} payload(s) to sign with both keys, valid until ledger ${req.validUntil}`);
}

/** Writes the request for a call the vault makes to itself, signed like a withdrawal. */
async function prepareChange(vault: Vault, method: string, args: xdr.ScVal[]) {
  const feePayer = need(values.payer, "--payer");
  writeRequest(await vault.prepare({ contract: vault.contractId, method, args, feePayer, validFor: validFor() }));
}
const addressArg = (a: string) => new Address(a).toScVal();

/** An argument as a custodian can check it: a key's hash is what `keys` printed. */
function show(arg: unknown): string {
  if (arg instanceof Uint8Array) return arg.length > 32 ? `ml-dsa-65 key sha256 ${sha256(arg)}` : toHex(arg);
  return typeof arg === "bigint" ? decimal(arg) : String(arg);
}

/** What a submitted change did, by contract method. */
const DONE: Record<string, string> = {
  set_limit: "limit changed: a lower one applies now, a higher one after the vault's delay",
  allow: "approved: it can receive funds after the vault's delay, unless the guardian vetoes it",
  disallow: "removed: it can no longer receive funds",
  rotate: "new keys installed: the old ones no longer sign",
  unfreeze: "asked to unfreeze: the vault opens after its delay, unless the guardian freezes it again",
  cancel_recovery: "recovery cancelled: the current keys stay",
};

switch (command) {
  case "address": {
    console.log(depositAddress(need(target, "<vault>"), BigInt(need(extra, "<customer-id>"))));
    break;
  }

  case "balances": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const from = values["from-ledger"] ? Number(values["from-ledger"]) : undefined;
    if (from !== undefined && !(Number.isInteger(from) && from > 0)) fail("--from-ledger must be a ledger number");
    const t = tally(await vault.movements(values.asset, from));
    for (const [id, amount] of [...t.customers].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      console.log(`customer ${id}  ${money(amount)}  ${depositAddress(target, id)}`);
    }
    if (t.untagged) console.log(`untagged deposits  ${money(t.untagged)}`);
    console.log(`withdrawn  ${money(t.withdrawn)}`);
    console.log(`on chain   ${money(await vault.balance(values.asset))}`);
    if (from === undefined) console.log("(deposits and withdrawals of about the last 7 days, what public RPC keeps)");
    break;
  }

  case "policy": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const [config, policy, frozen, unfreezeAt, recovery] = await Promise.all([
      vault.config(),
      vault.policy(values.asset),
      vault.frozen(),
      vault.unfreezeAt(),
      vault.recovery(),
    ]);
    console.log(`daily limit     ${money(policy.limit)} (spent today ${money(policy.spentToday)})`);
    if (policy.pendingEta > 0) {
      console.log(`pending limit   ${money(policy.pendingLimit)} from ${new Date(policy.pendingEta * 1000).toISOString()} (to cancel: veto ${values.asset ?? vault.nativeAsset})`);
    }
    console.log(`delay           ${config.delay / 3600} h for new destinations, raised limits and recovery`);
    console.log(`guardian        ${config.guardian} (can freeze and veto, cannot move funds)`);
    console.log(`recovery        ${config.recovery}`);
    const opens = unfreezeAt ? `, opens ${new Date(unfreezeAt * 1000).toISOString()}` : "";
    console.log(`frozen          ${frozen}${frozen ? opens : ""}`);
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
    if (values["pub-out"]) {
      writeFileSync(values["pub-out"], JSON.stringify({ ed: toHex(pub.ed), pq: toHex(pub.pq) }) + "\n", { flag: "wx" });
    }
    console.log(`wrote ${edOut} and ${pqOut}: give each to a different custodian`);
    console.log(`ed25519 public key  ${toHex(pub.ed)}`);
    console.log(`ml-dsa-65 key sha256 ${sha256(pub.pq)}`);
    break;
  }

  case "payer": {
    const out = need(values.out, "--out");
    const kp = Keypair.random();
    writeFileSync(out, JSON.stringify({ secret: kp.secret() }) + "\n", { mode: 0o600, flag: "wx" });
    const res = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!res.ok) fail(`friendbot answered ${res.status}; delete ${out} and try again`);
    console.log(`funded  ${kp.publicKey()}\nwrote ${out} (testnet only)`);
    break;
  }

  case "deploy": {
    const signers = readPublic(need(values.keys, "--keys"));
    const guardian = need(values.guardian, "--guardian");
    const recovery = need(values.recovery, "--recovery");
    const allowed = [need(values.allow, "--allow")];
    const limit = positive(need(values.limit, "--limit"));
    const delay = Math.round(Number(values["delay-hours"]) * 3600);
    if (!(delay > 0 && delay <= 30 * 86_400)) fail("--delay-hours must be more than 0 and at most 720");
    const feePayer = payerKey();
    // The WASM the recorded testnet run uploaded.
    const run = readJSON<{ wasmHash: string; roleWasmHash: string }>(new URL("../../evidence/testnet.json", import.meta.url));
    // A pub.json becomes a role account that needs both of its keys to sign.
    const role = async (name: string, v: string) => {
      if (!v.endsWith(".json")) return v;
      const { contract } = await Vault.deployRole({ wasmHash: fromHex(run.roleWasmHash), signers: readPublic(v), feePayer });
      console.log(`${name.padEnd(9)} ${contract}`);
      return contract;
    };
    const { vault, hash } = await Vault.deploy({
      wasmHash: fromHex(run.wasmHash),
      signers,
      guardian: await role("guardian", guardian),
      recovery: await role("recovery", recovery),
      delay,
      limits: { [values.asset ?? Vault.connect({ contractId: "" }).nativeAsset]: limit },
      allowed,
      feePayer,
    });
    console.log(`vault     ${vault.contractId}\nhttps://stellar.expert/explorer/testnet/tx/${hash}`);
    break;
  }

  case "deposit": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const customerId = BigInt(need(extra, "<customer-id>"));
    const amount = positive(need(values.amount, "--amount"));
    const hash = await vault.deposit({ customerId, amount, from: payerKey(), asset: values.asset });
    console.log(`deposited  ${money(amount)} for customer ${customerId}\nhttps://stellar.expert/explorer/testnet/tx/${hash}`);
    break;
  }

  case "prepare": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const amount = positive(need(values.amount, "--amount"));
    const to = need(values.to, "--to");
    // The vault decides when the signed call arrives; these only save the
    // custodians from signing something it would refuse today.
    const [frozen, from, policy] = await Promise.all([vault.frozen(), vault.allowedFrom(to), vault.policy(values.asset)]);
    if (frozen) console.error("warning: the vault is frozen and refuses withdrawals");
    if (from === null) console.error("warning: this destination is not approved");
    else if (from * 1000 > Date.now()) console.error(`warning: approved only from ${new Date(from * 1000).toISOString()}`);
    if (amount + policy.spentToday > policy.limit) console.error("warning: over today's limit");
    const req = await vault.prepareWithdrawal({
      to,
      amount,
      feePayer: need(values.payer, "--payer"),
      asset: values.asset,
      validFor: validFor(),
    });
    writeRequest(req);
    break;
  }

  case "prepare-limit": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    // 0 is allowed: it stops an asset from leaving, at once.
    const limit = nativeToScVal(stroops(need(values.limit, "--limit")), { type: "i128" });
    await prepareChange(vault, "set_limit", [addressArg(values.asset ?? vault.nativeAsset), limit]);
    break;
  }

  case "prepare-allow":
  case "prepare-disallow": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    await prepareChange(vault, command.slice("prepare-".length), [addressArg(need(extra, "<address>"))]);
    break;
  }

  case "prepare-rotate": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const next = readPublic(need(values.keys, "--keys"));
    await prepareChange(vault, "rotate", [nativeToScVal(next.ed), nativeToScVal(next.pq)]);
    break;
  }

  case "prepare-cancel-recovery": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    await prepareChange(vault, "cancel_recovery", []);
    break;
  }

  // Opening a frozen vault is signed like a withdrawal, one key at a time.
  case "prepare-unfreeze": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    if (!(await vault.frozen())) fail("the vault is not frozen");
    await prepareChange(vault, "unfreeze", []);
    break;
  }

  case "sign": {
    if (values.ed && values.pq) fail("pass --ed or --pq, not both: each key signs on its own");
    if (!values.ed && !values.pq) fail(`pass --ed or --pq\n\n${USAGE}`);
    const file = need(target, "<req.json>");
    const req = readJSON<Request>(file);
    const vault = Vault.connect({ contractId: req.vault, networkPassphrase: req.network });
    const review = await reviewPrepared(req);
    const [stored, latest] = await Promise.all([vault.signers(), vault.server.getLatestLedger()]);
    const minutes = Math.round(((review.validUntil - latest.sequence) * 5) / 60);
    if (minutes <= 0) fail("this request has expired: run prepare again");
    console.log(`vault    ${review.vault}\nnetwork  ${req.network}`);
    if (review.transfer) {
      const native = review.contract === vault.nativeAsset;
      console.log(`sends    ${native ? xlm(review.transfer.amount) : `${review.transfer.amount} units (${decimal(review.transfer.amount)} with 7 decimals) of asset ${review.contract}`}`);
      console.log(`to       ${review.transfer.to}`);
    } else {
      console.log(`calls    ${review.method} on ${review.contract}`);
      for (const a of review.args) console.log(`         ${show(a)}`);
    }
    console.log(`valid    about ${minutes} more minutes`);
    if (!values.yes) {
      if (!process.stdin.isTTY) fail("not signed: check the call above and pass --yes to sign it");
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await rl.question("Sign this? [y/N] ");
      rl.close();
      if (!/^y(es)?$/i.test(answer.trim())) fail("not signed");
    }
    if (values.ed) {
      const seed = fromHex(need(readJSON<{ edSeed?: string }>(values.ed).edSeed, "edSeed in key file"));
      const kp = Keypair.fromRawEd25519Seed(Buffer.from(seed));
      if (toHex(kp.rawPublicKey()) !== toHex(stored.ed)) fail("this Ed25519 key is not the vault's");
      req.ed = review.payloads.map((p) => toHex(kp.sign(Buffer.from(p))));
      console.log(`signed ${req.ed.length} payload(s) with Ed25519`);
    } else {
      const seed = fromHex(need(readJSON<{ pqSeed?: string }>(need(values.pq, "--pq")).pqSeed, "pqSeed in key file"));
      const { publicKey, secretKey } = ml_dsa65.keygen(seed);
      if (toHex(publicKey) !== toHex(stored.pq)) fail("this ML-DSA-65 key is not the vault's");
      req.pq = review.payloads.map((p) => toHex(ml_dsa65.sign(p, secretKey)));
      console.log(`signed ${req.pq.length} payload(s) with ML-DSA-65`);
    }
    writeFileSync(file, JSON.stringify(req, null, 2) + "\n");
    break;
  }

  case "submit": {
    const req = readJSON<Request>(need(target, "<req.json>"));
    if (!req.ed || !req.pq) fail(`missing the ${req.ed ? "ML-DSA-65" : "Ed25519"} signature: run sign first`);
    const payer = payerKey();
    const vault = Vault.connect({ contractId: req.vault, networkPassphrase: req.network });
    if (req.validUntil <= (await vault.server.getLatestLedger()).sequence) fail("this request has expired: run prepare again");
    const sigs = req.payloads.map((_, i) => ({ ed: fromHex(req.ed![i]), pq: fromHex(req.pq![i]) }));
    const r = await vault.submitPrepared(req, sigs, payer);
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log(DONE[req.method] ?? `released  ${r.hash}`);
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  case "freeze": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const r = await vault.freeze(await asRole(vault, "guardian"));
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log(`frozen: no withdrawals until the vault's keys ask to open it and the delay passes`);
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  case "veto": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const what = need(extra, "<address>");
    const r = await vault.veto(what, await asRole(vault, "guardian"));
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log(`veto sent for ${what}: it cancels a change still pending, not one already active`);
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  case "start-recovery": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const next = readPublic(need(values.keys, "--keys"));
    const r = await vault.startRecovery(next, await asRole(vault, "recovery"));
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log("new keys proposed: finish-recovery installs them after the delay, unless the current keys cancel");
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  case "finish-recovery": {
    const vault = Vault.connect({ contractId: need(target, "<vault>") });
    const r = await vault.finishRecovery(payerKey());
    if (!r.ok) fail(`refused: ${r.error ?? r.reason}`);
    console.log("recovered: the new keys sign from now on");
    console.log(`https://stellar.expert/explorer/testnet/tx/${r.hash}`);
    break;
  }

  default:
    console.log(USAGE);
    if (command) process.exit(1);
}
