// A short run on Stellar mainnet. Writes evidence/mainnet.json.
//
//   COUNTERSIGN_PAYER_SECRET=S... npm run mainnet
//   COUNTERSIGN_PAYER_SECRET=S... TEST_USDC_ISSUER=G... npm run mainnet -- rehearse   (testnet, evidence in .keys/)
//
// It installs the exact bytes the recorded testnet vault runs, which CI rebuilds
// from this repository. The fee payer is a funded mainnet account and is also
// the treasury; the cost is fees, rent and the 2 XLM left in the vault.
// Refusals are shown by simulation and cost nothing. Each one is set up so the
// token transfer itself would succeed (the destination can receive, the vault
// holds enough), so the only thing saying no is the vault's policy. Keys go to
// .keys/mainnet-v2-*.json (git-ignored).
//
// Every finished step is saved in .keys/<network>-v2-run.json, so a run that
// stops halfway continues from there and never deploys twice.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Address, Asset, Keypair, Networks, xdr } from "@stellar/stellar-sdk";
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
const USDC_LIMIT = XLM; // USDC has 7 decimals too: 1 USDC a day
const USDC_DEPOSIT = XLM / 2n;
const USDC_WITHDRAWAL = XLM / 4n;
const rehearsal = process.argv[2] === "rehearse";
const network = rehearsal ? "testnet" : "mainnet";
const net = rehearsal
  ? { rpcUrl: "https://soroban-testnet.stellar.org", networkPassphrase: Networks.TESTNET }
  : { rpcUrl: process.env.COUNTERSIGN_RPC ?? "https://mainnet.sorobanrpc.com", networkPassphrase: Networks.PUBLIC };
const HORIZON = rehearsal ? "https://horizon-testnet.stellar.org" : "https://horizon.stellar.org";

// Circle's issuer. A rehearsal uses a test asset the payer already holds.
const usdc = new Asset("USDC", rehearsal ? process.env.TEST_USDC_ISSUER : "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN");
const usdcContract = usdc.contractId(net.networkPassphrase);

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
const runFile = at(`.keys/${network}-v2-run.json`);
const run: Record<string, any> = existsSync(runFile) ? JSON.parse(readFileSync(runFile, "utf8")) : {};
const startBalance = await once("starting balance", () => balanceOf(treasury));
console.log(`fee payer / treasury ${treasury}: ${startBalance} XLM`);

// Stop before the first upload rather than halfway: both uploads and the deploys hold up to about 31 XLM.
if (!run["vault code"]) {
  if (startBalance < 34) fail("the fee payer needs at least 34 XLM");
  if ((await balanceOf(treasury, usdc)) < Number(USDC_DEPOSIT) / 1e7) fail("the fee payer needs 0.5 USDC");
}

step("install the code the testnet vault runs");
const recorded = JSON.parse(readFileSync(at("evidence/testnet.json"), "utf8"));
await once("vault code", () => install(recorded.wasmHash));
await once("role code", () => install(recorded.roleWasmHash));
const wasmHash = fromHex(recorded.wasmHash);
const roleWasmHash = fromHex(recorded.roleWasmHash);

step("guardian and recovery address: accounts that need both signatures");
const roles: string[] = [];
for (const [name, k] of [["guardian", guardianKeys], ["recovery", recoveryKeys]] as const) {
  const { contract, hash } = await once(`deploy ${name}`, () =>
    Vault.deployRole({ ...net, wasmHash: roleWasmHash, signers: publicKeys(k), feePayer: payer }),
  );
  await checkSigners(contract, k);
  roles.push(contract);
  actions.push({ name: `deploy ${name}`, hash });
  console.log(`  ${name} ${contract}`);
}
const [guardian, recovery] = roles;

step("deploy: 2 XLM and 1 USDC a day, only to the treasury, 24 h delay on loosening");
const native = Vault.connect({ contractId: "", ...net }).nativeAsset;
const { contractId, hash: deployHash } = await once("deploy", async () => {
  const { vault, hash } = await Vault.deploy({
    ...net,
    wasmHash,
    signers: pub,
    guardian,
    recovery,
    delay: DELAY,
    limits: { [native]: DAILY_LIMIT, [usdcContract]: USDC_LIMIT },
    allowed: [treasury],
    feePayer: payer,
  });
  return { contractId: vault.contractId, hash };
});
const vault = Vault.connect({ contractId, ...net });
actions.push({ name: "deploy", hash: deployHash });
console.log(`  vault ${vault.contractId}\n  wasm  ${toHex(wasmHash)}`);
const deployLedger = await ledgerOf(deployHash);

await checkSigners(contractId, keys);

step("customers deposit to their own muxed addresses");
const deposits = [];
for (const [customerId, stroops] of [[1001n, XLM], [1002n, XLM / 2n], [1003n, XLM]] as const) {
  const address = vault.depositAddress(customerId);
  const hash = await once(`deposit ${customerId}`, () => vault.deposit({ customerId, amount: stroops, from: payer }));
  deposits.push({ customerId: customerId.toString(), address, amount: stroops.toString(), hash });
  console.log(`  ${customerId}  ${Number(stroops) / 1e7} XLM -> ${address}\n        ${hash}`);
}

const half = XLM / 2n;

step("attacker with only the Ed25519 key tries to withdraw");
await refused("Ed25519 key alone", () => vault.withdraw({ to: treasury, amount: half, signer: ed25519OnlySigner(keys), feePayer: payer }));

step("custodian withdraws 0.5 XLM to the treasury with both keys");
const release = await done("withdraw", () => vault.withdraw({ to: treasury, amount: half, signer, feePayer: payer }));
actions.push({ name: "withdraw 0.5 XLM to treasury", hash: release.hash });
console.log(`  released  ${release.hash}\n  envelope ${release.envelopeBytes} bytes, ${release.cpuInstructions} cpu instructions`);

step("a customer deposits 0.5 USDC, and both keys withdraw 0.25");
const usdcDeposit = await once("USDC deposit", () =>
  vault.deposit({ customerId: 1001n, amount: USDC_DEPOSIT, from: payer, asset: usdcContract }),
);
const usdcRelease = await done("USDC withdrawal", () =>
  vault.withdraw({ to: treasury, amount: USDC_WITHDRAWAL, asset: usdcContract, signer, feePayer: payer }),
);
console.log(`  deposit   ${usdcDeposit}\n  released  ${usdcRelease.hash}`);

step("both keys, but to an address that is not on the list");
await refused("both keys, unapproved destination", () => vault.withdraw({ to: guardian, amount: half, signer, feePayer: payer }));

step("both keys, but 1.6 XLM more today (0.5 of 2 spent; the vault holds 2)");
await refused("both keys, over the daily limit", () => vault.withdraw({ to: treasury, amount: 16n * XLM / 10n, signer, feePayer: payer }));

step("the guardian freezes the vault with both of its keys");
const freeze = await done("freeze", () =>
  vault.freeze({ contract: guardian, signer: hybridSigner(guardianKeys), feePayer: payer }),
);
actions.push({ name: "guardian freeze", hash: freeze.hash });
console.log(`  frozen  ${freeze.hash}`);
await refused("both keys, frozen vault", () => vault.withdraw({ to: treasury, amount: half, signer, feePayer: payer }));

step("both keys ask to open it again: that waits 24 h, so a thief's request leaves time to act");
const unfreeze = await done("unfreeze", () => vault.unfreeze(signer, payer));
actions.push({ name: "unfreeze (pending 24 h)", hash: unfreeze.hash });
console.log(`  requested  ${unfreeze.hash}`);

const policy = await vault.policy();
const endBalance = await balanceOf(treasury);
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
  usdc: {
    asset: usdcContract,
    dailyLimit: USDC_LIMIT.toString(),
    deposit: { customerId: "1001", address: vault.depositAddress(1001n), amount: USDC_DEPOSIT.toString(), hash: usdcDeposit },
    withdrawal: { to: treasury, amount: USDC_WITHDRAWAL.toString(), hash: usdcRelease.hash },
  },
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

/**
 * Runs a step once across runs: a finished step returns its saved result. A
 * step that stopped midway may still have landed, so it is never repeated blindly.
 */
async function once<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (run[name]?.started)
    fail(`"${name}" stopped midway in an earlier run. Look for its transaction on ${treasury}, then write its result, or delete the entry, in .keys/${network}-v2-run.json`);
  if (!run[name]) {
    writeFileSync(runFile, JSON.stringify({ ...run, [name]: { started: true } }, null, 2));
    run[name] = { result: await fn() };
    writeFileSync(runFile, JSON.stringify(run, null, 2));
    // Public RPC is several nodes; one may still lack what another just confirmed.
    await new Promise((r) => setTimeout(r, 30_000));
  }
  return run[name].result;
}

/** A step the vault must accept. */
function done(name: string, fn: () => Promise<WithdrawResult>) {
  return once(name, async () => {
    const r = await fn();
    if (!r.ok) throw new Error(`${name} failed: ${r.reason}`);
    return r;
  });
}

/** The contract must hold the public halves of the keys saved here. */
async function checkSigners(contract: string, k: VaultKeys) {
  const [stored, mine] = [await Vault.connect({ contractId: contract, ...net }).signers(), publicKeys(k)];
  if (toHex(stored.ed) !== toHex(mine.ed) || toHex(stored.pq) !== toHex(mine.pq)) fail(`${contract} stores other keys`);
}

/** Uploads the bytes testnet holds under `hash`, after checking they are the right ones. */
async function install(hash: string): Promise<string> {
  const code = await Vault.connect({ contractId: "" }).server.getContractWasmByHash(fromHex(hash) as Buffer);
  if (createHash("sha256").update(code).digest("hex") !== hash) fail(`testnet returned other code for ${hash}`);
  await Vault.upload(code, payer, net);
  console.log(`  ${hash}  ${code.length} bytes`);
  return hash;
}

async function refused(name: string, attempt: () => Promise<WithdrawResult>) {
  const error = await once(name, async () => {
    const r = await attempt();
    if (r.ok) throw new Error(`${name}: expected a refusal, but tx ${r.hash} went through`);
    return r.error ?? r.reason.split("\n").find((l) => l.trim()) ?? r.reason;
  });
  refusals.push({ name, error });
  console.log(`  refused: ${error}`);
}

async function balanceOf(account: string, asset?: Asset): Promise<number> {
  const { balances } = await (await fetch(`${HORIZON}/accounts/${account}`)).json();
  type Line = { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string };
  const line = (balances as Line[]).find((b) =>
    asset ? b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer() : b.asset_type === "native",
  );
  return Number(line?.balance ?? 0);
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
