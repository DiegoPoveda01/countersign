// A short run on Stellar mainnet. Writes evidence/mainnet.json.
//
//   COUNTERSIGN_PAYER_SECRET=S... npm run mainnet
//
// The fee payer is a funded mainnet account and is also the treasury, so the
// XLM deposited and withdrawn comes back to it; the cost is fees and rent.
// Refusals are shown by simulation and cost nothing. Each refusal is set up
// so the token transfer itself would succeed (the destination exists, the vault
// holds enough), so the only thing saying no is the vault's policy. Vault keys and the
// guardian / recovery keys go to .keys/mainnet-*.json (git-ignored).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Address, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  Vault,
  ed25519OnlySigner,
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
const DAILY_LIMIT = 2n * XLM;
const DELAY = 24 * 60 * 60;
const net = { rpcUrl: process.env.COUNTERSIGN_RPC ?? "https://mainnet.sorobanrpc.com", networkPassphrase: Networks.PUBLIC };
const HORIZON = "https://horizon.stellar.org";

const root = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, root);
mkdirSync(at(".keys/"), { recursive: true });

const payer = Keypair.fromSecret(process.env.COUNTERSIGN_PAYER_SECRET ?? fail("set COUNTERSIGN_PAYER_SECRET"));
const treasury = payer.publicKey();

const keyFile = at(".keys/mainnet-vault.json");
const keys: VaultKeys = existsSync(keyFile)
  ? keysFromJSON(JSON.parse(readFileSync(keyFile, "utf8")))
  : save(keyFile, generateKeys(), keysToJSON);
const pub = publicKeys(keys);
const signer = hybridSigner(keys);

const rolesFile = at(".keys/mainnet-accounts.json");
const roles = existsSync(rolesFile)
  ? (JSON.parse(readFileSync(rolesFile, "utf8")) as Record<"guardian" | "recovery", string>)
  : save(rolesFile, { guardian: Keypair.random().secret(), recovery: Keypair.random().secret() }, (r) => r);
const guardian = Keypair.fromSecret(roles.guardian).publicKey();
const recovery = Keypair.fromSecret(roles.recovery).publicKey();

const step = (s: string) => console.log(`\n> ${s}`);
const actions: { name: string; hash: string }[] = [];
const refusals: { name: string; error: string }[] = [];
const startBalance = await xlmBalance(treasury);
console.log(`fee payer / treasury ${treasury}: ${startBalance} XLM`);

step("upload and deploy: 2 XLM a day, only to the treasury, 24 h delay on loosening");
const wasm = readFileSync(at("target/wasm32v1-none/release/countersign_vault.wasm"));
const wasmHash = await Vault.upload(wasm, payer, net);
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

// An existing account that is not on the list: the guardian, created here with 1 XLM.
const outsider = guardian;
await createAccount(outsider);
const half = XLM / 2n;

step("attacker with only the Ed25519 key tries to withdraw");
refused("Ed25519 key alone", await vault.withdraw({ to: treasury, amount: half, signer: ed25519OnlySigner(keys), feePayer: payer }));

step("custodian withdraws 0.5 XLM to the treasury with both keys");
const release = await vault.withdraw({ to: treasury, amount: half, signer, feePayer: payer });
if (!release.ok) throw new Error(`hybrid withdrawal failed: ${release.reason}`);
actions.push({ name: "withdraw 0.5 XLM to treasury", hash: release.hash });
console.log(`  released  ${release.hash}\n  envelope ${release.envelopeBytes} bytes, ${release.cpuInstructions} cpu instructions`);

step("both keys, but to an address that is not on the list");
refused("both keys, unapproved destination", await vault.withdraw({ to: outsider, amount: half, signer, feePayer: payer }));

step("both keys, but 1.6 XLM more today (0.5 of 2 spent; the vault holds 2)");
refused("both keys, over the daily limit", await vault.withdraw({ to: treasury, amount: 16n * XLM / 10n, signer, feePayer: payer }));

const policy = await vault.policy();
const endBalance = await xlmBalance(treasury);
const evidence = {
  network: "mainnet",
  generatedAt: new Date().toISOString(),
  vault: vault.contractId,
  deployLedger,
  wasmHash: toHex(wasmHash),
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
mkdirSync(at("evidence/"), { recursive: true });
writeFileSync(at("evidence/mainnet.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(`\ntreasury ${startBalance} -> ${endBalance} XLM\nwrote evidence/mainnet.json`);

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

async function createAccount(destination: string) {
  if ((await fetch(`${HORIZON}/accounts/${destination}`)).ok) return;
  const horizon = new Horizon.Server(HORIZON);
  const tx = new TransactionBuilder(await horizon.loadAccount(payer.publicKey()), { fee: BASE_FEE, networkPassphrase: net.networkPassphrase })
    .addOperation(Operation.createAccount({ destination, startingBalance: "1" }))
    .setTimeout(120)
    .build();
  tx.sign(payer);
  await horizon.submitTransaction(tx);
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
