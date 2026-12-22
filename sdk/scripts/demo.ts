// End-to-end run on Stellar testnet. Writes evidence/testnet.json.
//
//   cd sdk && npm install && npm run demo
//
// Needs nothing else. It creates throwaway testnet accounts (funded by
// friendbot) for the fee payer / treasury, the guardian and the recovery
// address, deploys a vault with a policy, and walks through what the policy
// allows and refuses. Keys go to .keys/ (git-ignored) and are testnet-only.
// If the contract was built locally (stellar contract build) that WASM is
// uploaded; otherwise the one recorded in the evidence is reused.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Address, BASE_FEE, Keypair, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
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
  type VaultKeys,
  type WithdrawResult,
} from "../src/index.ts";

const XLM = 10_000_000n;
const DAILY_LIMIT = 5n * XLM;
const DELAY = 24 * 60 * 60;

const root = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, root);
mkdirSync(at(".keys/"), { recursive: true });

// ---- Keys and accounts ------------------------------------------------------

const keyFile = at(".keys/vault.json");
const keys: VaultKeys = existsSync(keyFile)
  ? keysFromJSON(JSON.parse(readFileSync(keyFile, "utf8")))
  : save(keyFile, generateKeys(), keysToJSON);
const pub = publicKeys(keys);

type Role = "payer" | "guardian" | "recovery";
const accountsFile = at(".keys/accounts.json");
const accounts = (
  existsSync(accountsFile)
    ? Object.fromEntries(
        Object.entries(JSON.parse(readFileSync(accountsFile, "utf8")) as Record<string, string>).map(([k, s]) => [
          k,
          Keypair.fromSecret(s),
        ]),
      )
    : save(accountsFile, { payer: Keypair.random(), guardian: Keypair.random(), recovery: Keypair.random() }, (a) =>
        Object.fromEntries(Object.entries(a).map(([k, kp]) => [k, kp.secret()])),
      )
) as Record<Role, Keypair>;
const { payer, guardian, recovery } = accounts;
const treasury = payer.publicKey();
const signer = hybridSigner(keys);

const step = (s: string) => console.log(`\n> ${s}`);
const actions: { name: string; hash: string }[] = [];
const refusals: { name: string; error: string }[] = [];

step("testnet accounts (friendbot)");
for (const [role, kp] of Object.entries(accounts)) {
  await fund(kp.publicKey());
  console.log(`  ${role.padEnd(8)} ${kp.publicKey()}`);
}

// ---- Deploy -------------------------------------------------------------------

step("deploy vault: 5 XLM a day, only to the treasury, 24 h delay on loosening");
const wasmFile = at("target/wasm32v1-none/release/countersign_vault.wasm");
const previous = existsSync(at("evidence/testnet.json"))
  ? JSON.parse(readFileSync(at("evidence/testnet.json"), "utf8"))
  : undefined;
const wasmHash = existsSync(wasmFile)
  ? await Vault.upload(readFileSync(wasmFile), payer)
  : fromHex(previous?.wasmHash ?? fail("build the contract first: stellar contract build"));
const native = Vault.connect({ contractId: "" }).nativeAsset;
const { vault, hash: deployHash } = await Vault.deploy({
  wasmHash,
  signers: pub,
  guardian: guardian.publicKey(),
  recovery: recovery.publicKey(),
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

// ---- Recovery ------------------------------------------------------------------

step("recovery address proposes new keys; while frozen the keys cannot stop it");
const proposal = publicKeys(generateKeys());
done("start recovery (pending 24 h)", await vault.startRecovery(proposal, recovery));
refused("finish recovery before the delay", await vault.finishRecovery(payer));
refused("both keys cancel the recovery while frozen", await vault.cancelRecovery(signer, payer));
refused("both keys unfreeze while a recovery is pending", await vault.unfreeze(signer, payer));

step("guardian vetoes the recovery; both keys ask to unfreeze, which waits 24 h");
done("guardian vetoes the recovery", await vault.veto(recovery.publicKey(), guardian));
done("unfreeze (pending 24 h)", await vault.unfreeze(signer, payer));
console.log(`  unfreezes at ${new Date((await vault.unfreezeAt())! * 1000).toISOString()}`);

// ---- Evidence ------------------------------------------------------------------

const policy = await vault.policy();
const evidence = {
  network: "testnet",
  generatedAt: new Date().toISOString(),
  vault: vault.contractId,
  deployLedger,
  wasmHash: toHex(wasmHash),
  signers: { ed25519: toHex(pub.ed), mlDsa65Sha256: createHash("sha256").update(pub.pq).digest("hex") },
  policy: {
    asset: native,
    dailyLimit: policy.limit.toString(),
    delaySeconds: DELAY,
    treasury,
    guardian: guardian.publicKey(),
    recovery: recovery.publicKey(),
  },
  deposits,
  withdrawal: { to: treasury, amount: (2n * XLM).toString(), ...release },
  actions,
  refusals,
  balanceAfter: (await vault.balance()).toString(),
  // Copied into web/lib/evidence.ts: what the site needs to read this vault live.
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
