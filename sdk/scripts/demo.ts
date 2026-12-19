// End-to-end run on Stellar testnet. Writes evidence/testnet.json.
//
//   stellar keys generate me --network testnet --fund
//   stellar contract build            (from the repo root)
//   STRONGROOM_SOURCE=me npm run demo
//
// The source identity deploys the vault, makes the customer deposits, pays
// fees and receives the withdrawal. The vault keys are written to .keys/
// (git-ignored) and are testnet-only.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
} from "@stellar/stellar-sdk";
import {
  Vault,
  ed25519OnlySigner,
  generateKeys,
  hybridSigner,
  keysFromJSON,
  keysToJSON,
  publicKeys,
  toHex,
} from "../src/index.ts";

const root = new URL("../../", import.meta.url);
const at = (p: string) => new URL(p, root);
const identity = process.env.STRONGROOM_SOURCE ?? "orbit-spike";
const stellar = (...args: string[]) =>
  execFileSync("stellar", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// Vault keys: reuse if present so reruns hit the same vault.
mkdirSync(at(".keys/"), { recursive: true });
const keyFile = at(".keys/vault.json");
const keys = existsSync(keyFile)
  ? keysFromJSON(JSON.parse(readFileSync(keyFile, "utf8")))
  : (() => {
      const k = generateKeys();
      writeFileSync(keyFile, JSON.stringify(keysToJSON(k)));
      return k;
    })();
const pub = publicKeys(keys);
const source = Keypair.fromSecret(stellar("keys", "secret", identity));

const step = (s: string) => console.log(`\n> ${s}`);

step("deploy vault");
const wasm = at("target/wasm32v1-none/release/strongroom_vault.wasm");
if (!existsSync(wasm)) throw new Error("build the contract first: stellar contract build");
const contractId = stellar(
  "contract", "deploy", "--wasm", fileURLToPath(wasm),
  "--source-account", identity, "--network", "testnet",
  "--", "--ed", toHex(pub.ed), "--pq", toHex(pub.pq),
).split("\n").pop()!;
console.log("  vault", contractId);

const vault = Vault.connect({ contractId });
const onChain = await vault.signers();
if (toHex(onChain.ed) !== toHex(pub.ed) || toHex(onChain.pq) !== toHex(pub.pq))
  throw new Error("signers stored on chain do not match the local keys");

step("customers deposit to their own muxed addresses");
const deposits = [];
for (const [customerId, xlm] of [[1001n, 5n], [1002n, 10n], [1003n, 3n]] as const) {
  const address = vault.depositAddress(customerId);
  const hash = await transfer(address, xlm * 10_000_000n);
  deposits.push({ customerId: customerId.toString(), address, amount: (xlm * 10_000_000n).toString(), hash });
  console.log(`  ${customerId}  ${xlm} XLM -> ${address}\n        ${hash}`);
}

const to = source.publicKey();
const amount = 20_000_000n;

step("attacker with only the Ed25519 key tries to withdraw");
const attack = await vault.withdraw({ to, amount, signer: ed25519OnlySigner(keys), feePayer: source });
if (attack.ok) throw new Error("vault released funds without the ML-DSA-65 signature");
console.log("  rejected:", firstLine(attack.reason));

step("custodian withdraws with both keys");
const release = await vault.withdraw({ to, amount, signer: hybridSigner(keys), feePayer: source });
if (!release.ok) throw new Error(`hybrid withdrawal failed: ${release.reason}`);
console.log(`  released 2 XLM  ${release.hash}\n  envelope ${release.envelopeBytes} bytes, ${release.cpuInstructions} cpu instructions`);

const evidence = {
  network: "testnet",
  generatedAt: new Date().toISOString(),
  vault: contractId,
  signers: { ed25519: toHex(pub.ed), mlDsa65Sha256: createHash("sha256").update(pub.pq).digest("hex") },
  deposits,
  attack: { signer: "ed25519-only", rejected: true, reason: firstLine(attack.reason) },
  withdrawal: { to, amount: amount.toString(), ...release },
  balanceAfter: (await vault.balance()).toString(),
};
mkdirSync(at("evidence/"), { recursive: true });
writeFileSync(at("evidence/testnet.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("\nwrote evidence/testnet.json");

async function transfer(toAddress: string, stroops: bigint): Promise<string> {
  const account = await vault.server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: vault.networkPassphrase })
    .addOperation(Operation.invokeContractFunction({
      contract: vault.nativeAsset,
      function: "transfer",
      args: [
        new Address(source.publicKey()).toScVal(),
        new Address(toAddress).toScVal(),
        nativeToScVal(stroops, { type: "i128" }),
      ],
    }))
    .setTimeout(120)
    .build();
  const ready = await vault.server.prepareTransaction(tx);
  ready.sign(source);
  return vault.submit(ready);
}

function firstLine(s: string) {
  return s.split("\n").find((l) => l.trim()) ?? s;
}
