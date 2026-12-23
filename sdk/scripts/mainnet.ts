// A short run on Stellar mainnet. Writes evidence/mainnet.json.
//
//   COUNTERSIGN_PAYER_SECRET=S... npm run mainnet
//   COUNTERSIGN_PAYER_SECRET=S... npm run mainnet -- rehearse   (the same on testnet, evidence in .keys/)
//
// It installs the exact bytes the recorded testnet vault runs, which CI rebuilds
// from this repository. The fee payer is a funded mainnet account and is also
// the treasury; the cost is fees, rent and the 2 XLM left in the vault.
// Refusals are shown by simulation and cost nothing. Each one is set up so the
// token transfer itself would succeed (the destination can receive, the vault
// holds enough), so the only thing saying no is the vault's policy. Keys go to
// .keys/mainnet-v2-*.json (git-ignored).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Address, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  Vault,
  ed25519OnlySigner,
  generateKeys,
  hybridSigner,
  keysFromJSON,
  keysToJSON,
  publicKeys,
  fromHex,
  toHex,
  type VaultKeys,
  type WithdrawResult,
} from "../src/index.ts";

const XLM = 10_000_000n;
const DAILY_LIMIT = 2n * XLM;
const DELAY = 24 * 60 * 60;
const rehearsal = process.argv[2] === "rehearse";
const network = rehearsal ? "testnet" : "mainnet";
const net = rehearsal
  ? { rpcUrl: "https://soroban-testnet.stellar.org", networkPassphrase: Networks.TESTNET }
  : { rpcUrl: process.env.COUNTERSIGN_RPC ?? "https://mainnet.sorobanrpc.com", networkPassphrase: Networks.PUBLIC };
const HORIZON = rehearsal ? "https://horizon-testnet.stellar.org" : "https://horizon.stellar.org";

const root = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, root);
mkdirSync(at(".keys/"), { recursive: true });

const payer = Keypair.fromSecret(process.env.COUNTERSIGN_PAYER_SECRET ?? fail("set COUNTERSIGN_PAYER_SECRET"));
const treasury = payer.publicKey();

const keyPair = (name: string): VaultKeys => {
  const file = at(`.keys/${network}-v2-${name}.json`);
  return existsSync(file) ? keysFromJSON(JSON.parse(readFileSync(file, "utf8"))) : save(file, generateKeys(), keysToJSON);
};
const keys = keyPair("vault");
const guardianKeys = keyPair("guardian");
const recoveryKeys = keyPair("recovery");
const pub = publicKeys(keys);
const signer = hybridSigner(keys);

const step = (s: string) => console.log(`\n> ${s}`);
const actions: { name: string; hash: string }[] = [];
const refusals: { name: string; error: string }[] = [];
const startBalance = await xlmBalance(treasury);
console.log(`fee payer / treasury ${treasury}: ${startBalance} XLM`);

// Both uploads and the deploys hold up to about 31 XLM; stop before the first one rather than halfway.
if (!rehearsal && startBalance < 34) fail("the fee payer needs at least 34 XLM");

step("install the code the testnet vault runs");
const recorded = JSON.parse(readFileSync(at("evidence/testnet.json"), "utf8"));
const wasmHash = await install(recorded.wasmHash);
const roleWasmHash = await install(recorded.roleWasmHash);

step("guardian and recovery address: accounts that need both signatures");
const roles: string[] = [];
for (const [name, k] of [["guardian", guardianKeys], ["recovery", recoveryKeys]] as const) {
  const { contract, hash } = await Vault.deployRole({ ...net, wasmHash: roleWasmHash, signers: publicKeys(k), feePayer: payer });
  roles.push(contract);
  actions.push({ name: `deploy ${name}`, hash });
  console.log(`  ${name} ${contract}`);
}
const [guardian, recovery] = roles;

step("deploy: 2 XLM a day, only to the treasury, 24 h delay on loosening");
const native = Vault.connect({ contractId: "", ...net }).nativeAsset;
const { vault, hash: deployHash } = await Vault.deploy({
  ...net,
  wasmHash,
  signers: pub,
  guardian,
  recovery,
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

step("customers deposit to their own muxed addresses");
const deposits = [];
for (const [customerId, stroops] of [[1001n, XLM], [1002n, XLM / 2n], [1003n, XLM]] as const) {
  const address = vault.depositAddress(customerId);
  const hash = await transfer(address, stroops);
  deposits.push({ customerId: customerId.toString(), address, amount: stroops.toString(), hash });
  console.log(`  ${customerId}  ${Number(stroops) / 1e7} XLM -> ${address}\n        ${hash}`);
}

const half = XLM / 2n;

step("attacker with only the Ed25519 key tries to withdraw");
refused("Ed25519 key alone", await vault.withdraw({ to: treasury, amount: half, signer: ed25519OnlySigner(keys), feePayer: payer }));

step("custodian withdraws 0.5 XLM to the treasury with both keys");
const release = await vault.withdraw({ to: treasury, amount: half, signer, feePayer: payer });
if (!release.ok) throw new Error(`hybrid withdrawal failed: ${release.reason}`);
actions.push({ name: "withdraw 0.5 XLM to treasury", hash: release.hash });
console.log(`  released  ${release.hash}\n  envelope ${release.envelopeBytes} bytes, ${release.cpuInstructions} cpu instructions`);

step("both keys, but to an address that is not on the list");
refused("both keys, unapproved destination", await vault.withdraw({ to: guardian, amount: half, signer, feePayer: payer }));

step("both keys, but 1.6 XLM more today (0.5 of 2 spent; the vault holds 2)");
refused("both keys, over the daily limit", await vault.withdraw({ to: treasury, amount: 16n * XLM / 10n, signer, feePayer: payer }));

step("the guardian freezes the vault with both of its keys");
const freeze = await vault.freeze({ contract: guardian, signer: hybridSigner(guardianKeys), feePayer: payer });
if (!freeze.ok) throw new Error(`freeze failed: ${freeze.reason}`);
actions.push({ name: "guardian freeze", hash: freeze.hash });
console.log(`  frozen  ${freeze.hash}`);
refused("both keys, frozen vault", await vault.withdraw({ to: treasury, amount: half, signer, feePayer: payer }));

step("both keys ask to open it again: that waits 24 h, so a thief's request leaves time to act");
const unfreeze = await vault.unfreeze(signer, payer);
if (!unfreeze.ok) throw new Error(`unfreeze failed: ${unfreeze.reason}`);
actions.push({ name: "unfreeze (pending 24 h)", hash: unfreeze.hash });
console.log(`  requested  ${unfreeze.hash}`);

const policy = await vault.policy();
const endBalance = await xlmBalance(treasury);
const evidence = {
  network,
  generatedAt: new Date().toISOString(),
  vault: vault.contractId,
  deployLedger,
  wasmHash: recorded.wasmHash,
  roleWasmHash: recorded.roleWasmHash,
  signers: { ed25519: toHex(pub.ed), mlDsa65Sha256: createHash("sha256").update(pub.pq).digest("hex") },
  policy: { asset: native, dailyLimit: policy.limit.toString(), delaySeconds: DELAY, treasury, guardian, recovery },
  deposits,
  withdrawal: { to: treasury, amount: half.toString(), ...release },
  actions,
  refusals,
  balanceAfter: (await vault.balance()).toString(),
  // XLM the treasury spent on the whole run (deposits left in the vault + fees and rent).
  treasuryCostXlm: (startBalance - endBalance).toFixed(7),
  web: {
    vaultTopic: new Address(vault.contractId).toScVal().toXDR("base64"),
    stateKeys: {
      instance: stateKey(xdr.ScVal.scvLedgerKeyContractInstance()),
      limit: stateKey(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Limit"), new Address(native).toScVal()])),
      spent: stateKey(xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Spent"), new Address(native).toScVal()])),
    },
  },
};
const out = rehearsal ? ".keys/rehearsal.json" : "evidence/mainnet.json";
writeFileSync(at(out), JSON.stringify(evidence, null, 2) + "\n");
console.log(`\ntreasury ${startBalance} -> ${endBalance} XLM\nwrote ${out}`);

/** Uploads the bytes testnet holds under `hash`, after checking they are the right ones. */
async function install(hash: string): Promise<Uint8Array> {
  const code = await Vault.connect({ contractId: "" }).server.getContractWasmByHash(fromHex(hash) as Buffer);
  if (createHash("sha256").update(code).digest("hex") !== hash) fail(`testnet returned other code for ${hash}`);
  await Vault.upload(code, payer, net);
  console.log(`  ${hash}  ${code.length} bytes`);
  return fromHex(hash);
}

function refused(name: string, r: WithdrawResult) {
  if (r.ok) throw new Error(`${name}: expected a refusal, but tx ${r.hash} went through`);
  const error = r.error ?? r.reason.split("\n").find((l) => l.trim()) ?? r.reason;
  refusals.push({ name, error });
  console.log(`  refused: ${error}`);
}

async function transfer(toAddress: string, stroops: bigint): Promise<string> {
  const account = await vault.server.getAccount(payer.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: vault.networkPassphrase })
    .addOperation(
      Operation.invokeContractFunction({
        contract: vault.nativeAsset,
        function: "transfer",
        args: [new Address(payer.publicKey()).toScVal(), new Address(toAddress).toScVal(), nativeToScVal(stroops, { type: "i128" })],
      }),
    )
    .setTimeout(120)
    .build();
  const ready = await vault.server.prepareTransaction(tx);
  ready.sign(payer);
  return vault.submit(ready);
}

async function xlmBalance(account: string): Promise<number> {
  const res = await fetch(`${HORIZON}/accounts/${account}`);
  const { balances } = await res.json();
  return Number(balances.find((b: { asset_type: string }) => b.asset_type === "native").balance);
}

async function ledgerOf(hash: string): Promise<number> {
  return (await (await fetch(`${HORIZON}/transactions/${hash}`)).json()).ledger;
}

function save<T>(file: URL, value: T, encode: (v: T) => unknown): T {
  writeFileSync(file, JSON.stringify(encode(value)));
  return value;
}

function fail(message: string): never {
  throw new Error(message);
}

function stateKey(key: xdr.ScVal): string {
  const data = new xdr.LedgerKeyContractData({
    contract: new Address(vault.contractId).toScAddress(),
    key,
    durability: xdr.ContractDataDurability.persistent,
  });
  return xdr.LedgerKey.contractData(data).toXDR("base64");
}
