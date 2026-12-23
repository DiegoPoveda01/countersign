// Lets the vault's delays run out on Stellar testnet. Writes evidence/delays.json.
//
//   cd sdk && npm run demo:delays     (about 6 minutes)
//
// The other vaults wait 24 h, so their runs can only show changes being asked
// for. This one runs the same code with a delay of one minute: an approved
// destination, an unfreeze and a recovery are each refused before the delay and
// go through after it. Its keys and accounts are throwaway and not saved.
import { readFileSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import { Vault, fromHex, generateKeys, hybridSigner, publicKeys, type HybridRole, type WithdrawResult } from "../src/index.ts";

const XLM = 10_000_000n;
const DELAY = 60;
const at = (p: string) => new URL(`../../${p}`, import.meta.url);
const { wasmHash, roleWasmHash } = JSON.parse(readFileSync(at("evidence/testnet.json"), "utf8"));

const steps: Record<string, string> = {};
const refusals: { name: string; error: string }[] = [];
const say = (s: string) => console.log(`\n> ${s}`);

const payer = Keypair.random();
const funded = await fetch(`https://friendbot.stellar.org/?addr=${payer.publicKey()}`);
if (!funded.ok) throw new Error(`friendbot ${funded.status}`);
const treasury = payer.publicKey();

say(`deploy a vault with a ${DELAY} s delay`);
const guardian = await role();
const recovery = await role();
const oldKeys = generateKeys();
const native = Vault.connect({ contractId: "" }).nativeAsset;
const { vault, hash: deploy } = await Vault.deploy({
  wasmHash: fromHex(wasmHash),
  signers: publicKeys(oldKeys),
  guardian: guardian.contract,
  recovery: recovery.contract,
  delay: DELAY,
  limits: { [native]: 5n * XLM },
  allowed: [treasury],
  feePayer: payer,
});
steps.deploy = deploy;
steps.deposit = await vault.deposit({ customerId: 1001n, amount: 5n * XLM, from: payer });
console.log(`  ${vault.contractId}`);

const pay = (to: string, keys = oldKeys) => vault.withdraw({ to, amount: XLM, signer: hybridSigner(keys), feePayer: payer });

say("approve a new destination");
// The guardian's contract, only because it exists and can receive.
const destination = guardian.contract;
done("allow", await vault.allow(destination, hybridSigner(oldKeys), payer));
refused("pay the new destination before the delay", await pay(destination));
await until((await vault.allowedFrom(destination))!);
done("pay the new destination", await pay(destination));

say("freeze, then ask to unfreeze");
done("freeze", await vault.freeze(guardian));
done("unfreeze", await vault.unfreeze(hybridSigner(oldKeys), payer));
refused("withdraw before the unfreeze applies", await pay(treasury));
await until((await vault.unfreezeAt())!);
done("withdraw after the unfreeze", await pay(treasury));

say("both keys are stolen: freeze, and the recovery address installs new ones");
done("freeze again", await vault.freeze(guardian));
const newKeys = generateKeys();
done("start recovery", await vault.startRecovery(publicKeys(newKeys), recovery));
refused("finish the recovery before the delay", await vault.finishRecovery(payer));
refused("the stolen keys cancel the recovery", await vault.cancelRecovery(hybridSigner(oldKeys), payer));
await until((await vault.recovery())!.eta);
done("finish recovery", await vault.finishRecovery(payer));
refused("the stolen keys ask to unfreeze", await vault.unfreeze(hybridSigner(oldKeys), payer));
done("the new keys ask to unfreeze", await vault.unfreeze(hybridSigner(newKeys), payer));
await until((await vault.unfreezeAt())!);
refused("the stolen keys withdraw", await pay(treasury));
done("the new keys withdraw", await pay(treasury, newKeys));

const evidence = {
  network: "testnet",
  generatedAt: new Date().toISOString(),
  vault: vault.contractId,
  wasmHash,
  delaySeconds: DELAY,
  asset: native,
  amount: XLM.toString(),
  treasury,
  destination,
  steps,
  refusals,
};
writeFileSync(at("evidence/delays.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("\nwrote evidence/delays.json");

async function role(): Promise<HybridRole> {
  const keys = generateKeys();
  const { contract } = await Vault.deployRole({ wasmHash: fromHex(roleWasmHash), signers: publicKeys(keys), feePayer: payer });
  return { contract, signer: hybridSigner(keys), feePayer: payer };
}

/** Waits until the ledger's clock, not this machine's, is past `eta`. */
async function until(eta: number) {
  console.log(`  waiting for ${new Date(eta * 1000).toISOString()}`);
  while (Number((await vault.server.getLatestLedger()).closeTime) <= eta) await new Promise((r) => setTimeout(r, 3000));
}

function done(name: string, r: WithdrawResult) {
  if (!r.ok) throw new Error(`${name} failed: ${r.reason}`);
  steps[name] = r.hash;
  console.log(`  ${name}  ${r.hash}`);
}

function refused(name: string, r: WithdrawResult) {
  if (r.ok) throw new Error(`${name}: expected a refusal, but tx ${r.hash} went through`);
  const error = r.error ?? r.reason.split("\n").find((l) => l.trim()) ?? r.reason;
  refusals.push({ name, error });
  console.log(`  ${name}: refused, ${error}`);
}
