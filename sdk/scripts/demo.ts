// End-to-end run on Stellar testnet. Writes evidence/testnet.json.
//
//   cd sdk && npm install && npm run demo
//
// Needs nothing else. It creates a throwaway testnet account (funded by
// friendbot) for the fee payer / treasury, deploys a guardian and a recovery
// address that each need two signatures, deploys a vault with a policy, and
// walks through what the policy allows and refuses. Keys go to .keys/
// (git-ignored) and are testnet-only. If the contracts were built locally
// (stellar contract build) those WASMs are uploaded; otherwise the ones
// recorded in the evidence are reused.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Account, Address, BASE_FEE, Keypair, MuxedAccount, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  Vault,
  ed25519OnlySigner,
  fromHex,
  generateKeys,
  hybridSigner,
  keysFromJSON,
  keysToJSON,
  publicKeys,
  toHex,
  type HybridRole,
  type VaultKeys,
  type WithdrawResult,
} from "../src/index.ts";

const XLM = 10_000_000n;
const DAILY_LIMIT = 5n * XLM;
const DELAY = 24 * 60 * 60;
// About 58 days: longer than anyone needs to run `npm run verify` on this run.
const PROBE_LEDGERS = 1_000_000;

const root = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, root);
mkdirSync(at(".keys/"), { recursive: true });

// ---- Keys and accounts ------------------------------------------------------

const keyFile = at(".keys/vault.json");
const keys: VaultKeys = existsSync(keyFile)
  ? keysFromJSON(JSON.parse(readFileSync(keyFile, "utf8")))
  : save(keyFile, generateKeys(), keysToJSON);
const pub = publicKeys(keys);

const accountsFile = at(".keys/accounts.json");
const payer = existsSync(accountsFile)
  ? Keypair.fromSecret((JSON.parse(readFileSync(accountsFile, "utf8")) as { payer: string }).payer)
  : save(accountsFile, Keypair.random(), (kp) => ({ payer: kp.secret() }));
const treasury = payer.publicKey();
const signer = hybridSigner(keys);

const step = (s: string) => console.log(`\n> ${s}`);
const actions: { name: string; hash: string }[] = [];
const refusals: { name: string; error: string }[] = [];

step("testnet account for fees, also the treasury (friendbot)");
await fund(payer.publicKey());
console.log(`  ${payer.publicKey()}`);

// ---- Deploy -------------------------------------------------------------------

const previous = existsSync(at("evidence/testnet.json"))
  ? JSON.parse(readFileSync(at("evidence/testnet.json"), "utf8"))
  : undefined;
const roleWasmHash = await wasm("countersign_role", previous?.roleWasmHash);
const wasmHash = await wasm("countersign_vault", previous?.wasmHash);

step("deploy the guardian and the recovery address: each needs Ed25519 and ML-DSA-65");
const recoveryKeys = generateKeys();
const guardian = await role("guardian", generateKeys());
const recovery = await role("recovery", recoveryKeys);

step("deploy vault: 5 XLM a day, only to the treasury, 24 h delay on loosening");
const native = Vault.connect({ contractId: "" }).nativeAsset;
const { vault, hash: deployHash } = await Vault.deploy({
  wasmHash,
  signers: pub,
  guardian: guardian.contract,
  recovery: recovery.contract,
  delay: DELAY,
  limits: { [native]: DAILY_LIMIT },
  allowed: [treasury],
  feePayer: payer,
});
actions.push({ name: "deploy", hash: deployHash });
console.log(`  vault ${vault.contractId}\n  wasm  ${toHex(wasmHash)}`);
const deployLedger = await ledgerOf(deployHash);

const onChain = await vault.signers();
if (toHex(onChain.ed) !== toHex(pub.ed) || toHex(onChain.pq) !== toHex(pub.pq))
  throw new Error("signers stored on chain do not match the local keys");

// ---- Deposits ------------------------------------------------------------------

step("customers deposit to their own muxed addresses");
const deposits = [];
for (const [customerId, xlm] of [[1001n, 5n], [1002n, 10n], [1003n, 3n]] as const) {
  const address = vault.depositAddress(customerId);
  const hash = await transfer(address, xlm * XLM);
  deposits.push({ customerId: customerId.toString(), address, amount: (xlm * XLM).toString(), hash });
  console.log(`  ${customerId}  ${xlm} XLM -> ${address}\n        ${hash}`);
}

// ---- Withdrawals ---------------------------------------------------------------

const outsider = Keypair.random().publicKey();

step("attacker with only the Ed25519 key tries to withdraw");
const attack = await vault.withdraw({ to: treasury, amount: 2n * XLM, signer: ed25519OnlySigner(keys), feePayer: payer });
refused("Ed25519 key alone", attack);

step("custodian withdraws 2 XLM to the treasury with both keys");
const release = await vault.withdraw({ to: treasury, amount: 2n * XLM, signer, feePayer: payer });
if (!release.ok) throw new Error(`hybrid withdrawal failed: ${release.reason}`);
actions.push({ name: "withdraw 2 XLM to treasury", hash: release.hash });
console.log(`  released  ${release.hash}\n  envelope ${release.envelopeBytes} bytes, ${release.cpuInstructions} cpu instructions`);

step("both keys, but to an address that is not on the list");
refused("both keys, unapproved destination", await vault.withdraw({ to: outsider, amount: XLM, signer, feePayer: payer }));

step("both keys, to the treasury's account but another customer's muxed id there");
const otherCustomer = new MuxedAccount(new Account(treasury, "0"), "666").accountId();
refused("both keys, unapproved muxed id", await vault.withdraw({ to: otherCustomer, amount: XLM, signer, feePayer: payer }));

step("both keys, but 4 XLM more today (limit 5)");
refused("both keys, over the daily limit", await vault.withdraw({ to: treasury, amount: 4n * XLM, signer, feePayer: payer }));

// ---- Policy changes ------------------------------------------------------------

step("stolen keys add their own address: it only becomes usable after 24 h");
done("allow outsider (pending 24 h)", await vault.allow(outsider, signer, payer));
console.log(`  usable from ${new Date((await vault.allowedFrom(outsider))! * 1000).toISOString()}`);
refused("withdraw to a pending destination", await vault.withdraw({ to: outsider, amount: XLM, signer, feePayer: payer }));

step("guardian vetoes the pending destination");
done("guardian veto", await vault.veto(outsider, guardian));
if ((await vault.allowedFrom(outsider)) !== null) throw new Error("veto did not remove the destination");

step("guardian freezes the vault");
done("guardian freeze", await vault.freeze(guardian));
refused("both keys while frozen", await vault.withdraw({ to: treasury, amount: XLM, signer, feePayer: payer }));
refused("both keys allow a destination while frozen", await vault.allow(outsider, signer, payer));

// ---- Recovery ------------------------------------------------------------------

step("attacker with only the recovery address's Ed25519 key proposes their own keys");
refused(
  "recovery's Ed25519 key alone",
  await vault.startRecovery(publicKeys(generateKeys()), { ...recovery, signer: ed25519OnlySigner(recoveryKeys) }),
);

step("recovery address proposes new keys; while frozen the keys cannot stop it");
const proposal = publicKeys(generateKeys());
done("start recovery (pending 24 h)", await vault.startRecovery(proposal, recovery));
refused("finish recovery before the delay", await vault.finishRecovery(payer));
refused("both keys cancel the recovery while frozen", await vault.cancelRecovery(signer, payer));
refused("both keys unfreeze while a recovery is pending", await vault.unfreeze(signer, payer));

step("guardian vetoes the recovery; both keys ask to unfreeze, which waits 24 h");
done("guardian vetoes the recovery", await vault.veto(recovery.contract, guardian));
done("unfreeze (pending 24 h)", await vault.unfreeze(signer, payer));
console.log(`  unfreezes at ${new Date((await vault.unfreezeAt())! * 1000).toISOString()}`);

step("the vault's keys and the recovery address together replace the guardian");
const nextGuardian = await role("new guardian", generateKeys());
done("replace the guardian", await vault.replaceGuardian(nextGuardian.contract, signer, recovery));
if ((await vault.config()).guardian !== nextGuardian.contract) throw new Error("the guardian was not replaced");

step("the vault's keys and the guardian together replace the recovery address");
const nextRecovery = await role("new recovery", generateKeys());
done("replace the recovery address", await vault.replaceRecovery(nextRecovery.contract, signer, nextGuardian));
if ((await vault.config()).recovery !== nextRecovery.contract) throw new Error("the recovery address was not replaced");

// What a quantum attacker could make: a withdrawal the vault's real Ed25519 key
// signed. `npm run verify` checks that signature and that the vault still
// refuses it. Useless to anyone: the ML-DSA-65 half is missing.
const probe = await vault.prepareWithdrawal({ to: treasury, amount: 1n, feePayer: treasury, validFor: PROBE_LEDGERS });
if ("ok" in probe) throw new Error(`could not prepare the probe: ${probe.reason}`);
const ed25519Only = { request: probe, ed: probe.payloads.map((h) => toHex(ed25519OnlySigner(keys)(fromHex(h)).ed)) };

// ---- Evidence ------------------------------------------------------------------

const policy = await vault.policy();
const evidence = {
  network: "testnet",
  generatedAt: new Date().toISOString(),
  vault: vault.contractId,
  deployLedger,
  wasmHash: toHex(wasmHash),
  roleWasmHash: toHex(roleWasmHash),
  signers: { ed25519: toHex(pub.ed), mlDsa65Sha256: createHash("sha256").update(pub.pq).digest("hex") },
  policy: {
    asset: native,
    dailyLimit: policy.limit.toString(),
    delaySeconds: DELAY,
    treasury,
    guardian: nextGuardian.contract,
    recovery: nextRecovery.contract,
  },
  deposits,
  withdrawal: { to: treasury, amount: (2n * XLM).toString(), ...release },
  actions,
  refusals,
  ed25519Only,
  balanceAfter: (await vault.balance()).toString(),
  // Imported by web/lib/evidence.ts: what the site needs to read this vault live.
  web: {
    vaultTopic: new Address(vault.contractId).toScVal().toXDR("base64"),
    stateKeys: {
      instance: stateKey(xdr.ScVal.scvLedgerKeyContractInstance()),
      limit: stateKey(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Limit"), new Address(native).toScVal()])),
      spent: stateKey(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Spent"), new Address(native).toScVal()])),
    },
  },
};
mkdirSync(at("evidence/"), { recursive: true });
writeFileSync(at("evidence/testnet.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("\nwrote evidence/testnet.json");

// ---- Helpers -------------------------------------------------------------------

/** Uploads the locally built WASM, or reuses the one from the recorded run. */
async function wasm(name: string, recorded?: string): Promise<Uint8Array> {
  const file = at(`target/wasm32v1-none/release/${name}.wasm`);
  if (existsSync(file)) return Vault.upload(readFileSync(file), payer);
  return fromHex(recorded ?? fail("build the contracts first: stellar contract build"));
}

/** Deploys a role account and records it. Its keys are kept in .keys/. */
async function role(name: string, roleKeys: VaultKeys): Promise<HybridRole> {
  save(at(`.keys/${name.replace(" ", "-")}.json`), roleKeys, keysToJSON);
  const { contract, hash } = await Vault.deployRole({ wasmHash: roleWasmHash, signers: publicKeys(roleKeys), feePayer: payer });
  actions.push({ name: `deploy ${name}`, hash });
  console.log(`  ${name.padEnd(12)} ${contract}`);
  return { contract, signer: hybridSigner(roleKeys), feePayer: payer };
}

function refused(name: string, r: WithdrawResult) {
  if (r.ok) throw new Error(`${name}: expected a refusal, but tx ${r.hash} went through`);
  const error = r.error ?? firstLine(r.reason);
  refusals.push({ name, error });
  console.log(`  refused: ${error}`);
}

function done(name: string, r: WithdrawResult) {
  if (!r.ok) throw new Error(`${name} failed: ${r.reason}`);
  actions.push({ name, hash: r.hash });
  console.log(`  ${name}  ${r.hash}`);
}

async function transfer(toAddress: string, stroops: bigint): Promise<string> {
  const account = await vault.server.getAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: vault.networkPassphrase })
    .addOperation(
      Operation.invokeContractFunction({
        contract: vault.nativeAsset,
        function: "transfer",
        args: [
          new Address(payer.publicKey()).toScVal(),
          new Address(toAddress).toScVal(),
          nativeToScVal(stroops, { type: "i128" }),
        ],
      }),
    )
    .setTimeout(120)
    .build();
  const ready = await vault.server.prepareTransaction(tx);
  ready.sign(payer);
  return vault.submit(ready);
}

async function fund(account: string) {
  const exists = await fetch(`https://horizon-testnet.stellar.org/accounts/${account}`);
  if (exists.ok) return;
  const res = await fetch(`https://friendbot.stellar.org/?addr=${account}`);
  if (!res.ok) throw new Error(`friendbot ${res.status} for ${account}`);
}

async function ledgerOf(hash: string): Promise<number> {
  const res = await fetch(`https://horizon-testnet.stellar.org/transactions/${hash}`);
  return (await res.json()).ledger;
}

function save<T>(file: URL, value: T, encode: (v: T) => unknown): T {
  writeFileSync(file, JSON.stringify(encode(value)));
  return value;
}

function fail(message: string): never {
  throw new Error(message);
}

function firstLine(s: string) {
  return s.split("\n").find((l) => l.trim()) ?? s;
}

/** getLedgerEntries key (base64 XDR) for one persistent entry of the vault. */
function stateKey(key: xdr.ScVal): string {
  const data = new xdr.LedgerKeyContractData({
    contract: new Address(vault.contractId).toScAddress(),
    key,
    durability: xdr.ContractDataDurability.persistent,
  });
  return xdr.LedgerKey.contractData(data).toXDR("base64");
}
