// Re-checks evidence/testnet.json against Stellar testnet, or
// evidence/mainnet.json against mainnet. Needs no keys and sends nothing.
//
//   cd sdk && npm install && npm run verify
//   npm run verify -- mainnet
//   npm run verify -- mainnet-v1
//
// 1. the vault runs the published WASM and stores the published keys and policy
// 2. every deposit address decodes to (vault, customer id), and its tx paid the
//    recorded amount to it
// 3. every recorded action succeeded and is what its name says: the contract,
//    function and arguments are decoded from the signed transaction
// 4. the guardian and the recovery address are contracts that need both keys
// 5. a withdrawal carrying a valid signature by the vault's own Ed25519 key,
//    but none by the ML-DSA-65 key, is refused right now, in simulation
//    (nothing is submitted)
// 6. per-customer balances rebuilt from chain events match the deposits
//
// The mainnet runs recorded no signature for 5. mainnet-v1 is the first contract
// version (evidence/mainnet-v1.json): its guardian and recovery address are plain
// accounts, so 4 does not apply to it.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Address, Keypair, Networks, StrKey, TransactionBuilder, hash as sha256, scValToNative, xdr } from "@stellar/stellar-sdk";
import { SIZES, Vault, fromHex, generateKeys, hybridSigner, parseDepositAddress, reviewPrepared, tally, toHex, type WithdrawResult } from "../src/index.ts";

const network = process.argv[2] ?? "testnet";
if (!["testnet", "mainnet", "mainnet-v1"].includes(network))
  throw new Error(`usage: npm run verify [-- mainnet | mainnet-v1], not "${network}"`);
const mainnet = network !== "testnet";
/** The first mainnet vault: Ed25519 guardian and recovery, no delay on unfreezing. */
const v1 = network === "mainnet-v1";
const HORIZON = mainnet ? "https://horizon.stellar.org" : "https://horizon-testnet.stellar.org";
const chain = mainnet ? { rpcUrl: "https://mainnet.sorobanrpc.com", networkPassphrase: Networks.PUBLIC } : {};
const evidence = JSON.parse(readFileSync(new URL(`../../evidence/${network}.json`, import.meta.url), "utf8"));
const vault = Vault.connect({ contractId: evidence.vault, ...chain });

let failed = 0;
let skipped = 0;
type Result = boolean | string | { skip: string };
// "Account not found" is about the fee payer, which exists: public mainnet RPC sometimes answers that for a moment.
const BUSY = /processing limit|status code 429|horizon 429|Account not found/i;
/** A public server that refuses or cannot find an account says nothing about the vault: wait, then skip. */
async function unlessBusy(fn: () => Promise<Result>): Promise<Result> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      // The SDK can reject with the raw JSON-RPC error object, not an Error.
      if (!BUSY.test((e as { message?: string }).message ?? "")) throw e;
      if (i === 4) return { skip: "the public server refused or could not answer; run again later" };
      await new Promise((r) => setTimeout(r, 2000 * i));
    }
  }
}
const check = async (label: string, fn: () => Promise<Result>) => {
  try {
    const r = await unlessBusy(fn);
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

/** What a successful transaction did, decoded from its envelope: a call, or a contract it created. */
type Done = { contract: string; method: string; args: unknown[] } | { created: string; wasm: string };

async function decodeTx(hash: string): Promise<Done & { time: number }> {
  const res = await fetch(`${HORIZON}/transactions/${hash}`);
  if (!res.ok) throw new Error(`horizon ${res.status}`);
  const tx = (await res.json()) as { successful: boolean; envelope_xdr: string; created_at: string };
  if (!tx.successful) throw new Error("the transaction failed on chain");
  const time = Date.parse(tx.created_at) / 1000;
  const parsed = TransactionBuilder.fromXDR(tx.envelope_xdr, vault.networkPassphrase);
  const [op] = parsed.operations;
  if (parsed.operations.length !== 1 || op.type !== "invokeHostFunction") throw new Error("not a contract call");
  const fn = op.func;
  if (fn.type === "hostFunctionTypeInvokeContract") {
    const c = fn.invokeContract;
    return { contract: Address.fromScAddress(c.contractAddress).toString(), method: c.functionName.toString(), args: c.args.map(scValToNative), time };
  }
  if (fn.type === "hostFunctionTypeCreateContractV2") {
    const { contractIdPreimage, executable } = fn.createContractV2;
    if (executable.type !== "contractExecutableWasm") throw new Error("not a WASM contract");
    const id = xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({ networkId: sha256(Buffer.from(vault.networkPassphrase)), contractIdPreimage }),
    );
    return { created: StrKey.encodeContract(sha256(id.toXDR())), wasm: toHex(executable.wasmHash.toXDR()), time };
  }
  throw new Error(`unexpected ${fn.type}`);
}

const ANY = Symbol("any argument");
const isCall = (t: Done, contract: string, method: string, args: unknown[]) =>
  "method" in t &&
  t.contract === contract &&
  t.method === method &&
  t.args.length === args.length &&
  args.every((a, i) => a === ANY || a === t.args[i]);

console.log(`vault ${evidence.vault} on ${evidence.network}\n`);

await check("vault runs the published WASM", async () => {
  const code = await vault.server.getContractWasmByContractId(evidence.vault);
  return createHash("sha256").update(code).digest("hex") === evidence.wasmHash && evidence.wasmHash.slice(0, 8);
});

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
    v1 ? null : vault.unfreezeAt(),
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

if (!v1)
  await check("guardian and recovery address each need Ed25519 and ML-DSA-65", async () => {
    const roles = [evidence.policy.guardian, evidence.policy.recovery] as string[];
    const same = await Promise.all(
      roles.map(async (contractId) => {
        const code = await vault.server.getContractWasmByContractId(contractId);
        const { ed, pq } = await Vault.connect({ contractId, ...chain }).signers();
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
  await check(`deposit ${d.customerId}: tx ${d.hash.slice(0, 8)} paid ${Number(d.amount) / 1e7} XLM to it`, async () => {
    const t = await decodeTx(d.hash);
    return isCall(t, evidence.policy.asset, "transfer", [ANY, d.address, BigInt(d.amount)]);
  });
}

// What each recorded action must be on chain. An unknown name fails.
const { policy, withdrawal, wasmHash, roleWasmHash } = evidence;
const created = (wasm: string, address?: string) => (t: Done) =>
  "created" in t && t.wasm === wasm && (address === undefined || t.created === address);
const onVault = (method: string, args: unknown[]) => (t: Done) => isCall(t, evidence.vault, method, args);
const paid = (stroops: bigint) => (t: Done) => isCall(t, policy.asset, "transfer", [evidence.vault, policy.treasury, stroops]);
const ON_MAINNET_V1: Record<string, (t: Done) => boolean> = {
  deploy: created(wasmHash, evidence.vault),
  "withdraw 0.5 XLM to treasury": paid(5_000_000n),
  "withdraw 0.9 XLM to treasury (within the limit)": paid(9_000_000n),
};
const ON_MAINNET: Record<string, (t: Done) => boolean> = {
  "deploy guardian": created(roleWasmHash, policy.guardian),
  "deploy recovery": created(roleWasmHash, policy.recovery),
  deploy: created(wasmHash, evidence.vault),
  "withdraw 0.5 XLM to treasury": paid(5_000_000n),
  "guardian freeze": onVault("freeze", []),
  "unfreeze (pending 24 h)": onVault("unfreeze", []),
};
const ON_TESTNET: Record<string, (t: Done) => boolean> = {
  "deploy guardian": created(roleWasmHash),
  "deploy recovery": created(roleWasmHash),
  deploy: created(wasmHash, evidence.vault),
  "withdraw 2 XLM to treasury": (t) => paid(20_000_000n)(t) && withdrawal.to === policy.treasury,
  "allow outsider (pending 24 h)": onVault("allow", [ANY]),
  "guardian veto": onVault("veto", [ANY]),
  "guardian freeze": onVault("freeze", []),
  "start recovery (pending 24 h)": onVault("start_recovery", [ANY]),
  "guardian vetoes the recovery": onVault("veto", [ANY]),
  "unfreeze (pending 24 h)": onVault("unfreeze", []),
  "deploy new guardian": created(roleWasmHash, policy.guardian),
  "replace the guardian": onVault("replace_guardian", [policy.guardian]),
  "deploy new recovery": created(roleWasmHash, policy.recovery),
  "replace the recovery address": onVault("replace_recovery", [policy.recovery]),
};
const EXPECTED = v1 ? ON_MAINNET_V1 : mainnet ? ON_MAINNET : ON_TESTNET;
for (const name of Object.keys(EXPECTED))
  if (!evidence.actions.some((a: { name: string }) => a.name === name)) await check(`${name}: recorded`, async () => false);
for (const a of evidence.actions as { name: string; hash: string }[]) {
  await check(`${a.name}: tx ${a.hash.slice(0, 8)} did that`, async () => EXPECTED[a.name]?.(await decodeTx(a.hash)) ?? false);
}

if (mainnet) {
  const { asset, dailyLimit, setLimit, deposit, withdrawal: out } = evidence.usdc;
  if (v1)
    await check(`USDC limit of ${Number(dailyLimit) / 1e7} a day: tx ${setLimit.slice(0, 8)} set it`, async () =>
      onVault("set_limit", [asset, BigInt(dailyLimit)])(await decodeTx(setLimit)),
    );
  else
    await check(`USDC limit of ${Number(dailyLimit) / 1e7} a day`, async () => (await vault.policy(asset)).limit === BigInt(dailyLimit));
  await check(`USDC deposit ${deposit.customerId}: tx ${deposit.hash.slice(0, 8)} paid ${Number(deposit.amount) / 1e7} USDC to it`, async () =>
    isCall(await decodeTx(deposit.hash), asset, "transfer", [ANY, deposit.address, BigInt(deposit.amount)]),
  );
  await check(`USDC withdrawal: tx ${out.hash.slice(0, 8)} paid ${Number(out.amount) / 1e7} USDC to the treasury`, async () =>
    isCall(await decodeTx(out.hash), asset, "transfer", [evidence.vault, policy.treasury, BigInt(out.amount)]),
  );
}

/** The refusal a bad signature gives. Any other failure (network, policy) is not the point being checked. */
function badSignature(r: WithdrawResult): string | false {
  return !r.ok && !r.error && /Error\(Auth, InvalidAction\)/.test(r.reason) && r.reason.split("\n")[0].slice(0, 60);
}

// Simulation needs an existing source account but no signature: a public key
// alone (here, the recorded destination) cannot sign, so nothing can be sent.
const payer = Keypair.fromPublicKey(evidence.withdrawal.to);
const probe = { to: payer.publicKey(), amount: 1n, feePayer: payer };

if (!mainnet)
  await check("withdrawal signed by the vault's real Ed25519 key alone is refused now", async () => {
    const { request, ed } = evidence.ed25519Only;
    const latest = (await vault.server.getLatestLedger()).sequence;
    if (request.validUntil <= latest) return { skip: "the recorded signature has expired; npm run demo makes a new one" };
    // The Ed25519 half is genuine: made by the key the vault stores, over this exact withdrawal.
    const review = await reviewPrepared(request);
    const [payload] = review.payloads;
    if (review.contract !== policy.asset || review.transfer?.from !== evidence.vault || review.transfer?.to !== policy.treasury) return false;
    const signature = fromHex(ed[0]);
    const vaultKey = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey((await vault.signers()).ed));
    if (request.vault !== evidence.vault || !vaultKey.verify(payload, signature)) return false;
    const r = await vault.submitPrepared(request, [{ ed: signature, pq: new Uint8Array(SIZES.pqSig) }], payer);
    return badSignature(r) && `its signature is valid; ${badSignature(r)}`;
  });

await check("withdrawal signed with the wrong pair of keys is refused now", async () => {
  const r = await vault.withdraw({ ...probe, signer: hybridSigner(generateKeys()) });
  return badSignature(r);
});

await check("vault still holds what the run left in it", async () => {
  const balance = await vault.balance(); // anyone can deposit, so it may hold more
  return balance >= BigInt(evidence.balanceAfter) && `${Number(balance) / 1e7} XLM`;
});

// Rebuild per-customer balances from the asset contract's events alone.
await check("per-customer deposits rebuilt from chain events match the evidence", async () => {
  const expired = "the deposits are older than the RPC's event window (about 7 days)";
  const moves = await vault.movements(undefined, evidence.deployLedger).catch((e: { message?: string }) => {
    if (/startLedger/i.test(e.message ?? "")) return expired;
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

// The vault of `npm run demo:delays`: the same code with a delay of one minute,
// so its changes had time to apply.
if (!mainnet) {
  const d = JSON.parse(readFileSync(new URL("../../evidence/delays.json", import.meta.url), "utf8"));
  const short = Vault.connect({ contractId: d.vault });
  const call = (method: string, args: unknown[]) => (t: Done) => isCall(t, d.vault, method, args);
  const pays = (to: string) => (t: Done) => isCall(t, d.asset, "transfer", [d.vault, to, BigInt(d.amount)]);
  /** Both transactions did what they should, and the ledger closed the second at least the delay after the first. */
  const waited = async (asked: string, was: (t: Done) => boolean, then: string, did: (t: Done) => boolean) => {
    const [a, b] = await Promise.all([decodeTx(d.steps[asked]), decodeTx(d.steps[then])]);
    return was(a) && did(b) && b.time - a.time >= d.delaySeconds && `${b.time - a.time} s later, tx ${d.steps[then].slice(0, 8)}`;
  };
  console.log(`\nvault ${d.vault}, with a ${d.delaySeconds} s delay\n`);
  await check("it runs the vault's WASM, with that delay", async () => {
    const code = await short.server.getContractWasmByContractId(d.vault);
    const hash = createHash("sha256").update(code).digest("hex");
    return hash === d.wasmHash && (await short.config()).delay === d.delaySeconds && hash.slice(0, 8);
  });
  await check("a new destination was paid only after the delay", () =>
    waited("allow", call("allow", [d.destination]), "pay the new destination", pays(d.destination)),
  );
  await check("a frozen vault paid again only after the unfreeze waited out the delay", async () =>
    call("freeze", [])(await decodeTx(d.steps.freeze)) &&
    waited("unfreeze", call("unfreeze", []), "withdraw after the unfreeze", pays(d.treasury)),
  );
  await check("a recovery installed its new keys after the delay", () =>
    waited("start recovery", call("start_recovery", [ANY]), "finish recovery", call("finish_recovery", [])),
  );
  await check("the vault now holds the keys the recovery proposed, and they withdrew", async () => {
    const proposal = (await decodeTx(d.steps["start recovery"])) as unknown as { args: [{ ed: Uint8Array; pq: Uint8Array }] };
    const now = await short.signers();
    const [{ ed, pq }] = proposal.args;
    return toHex(now.ed) === toHex(ed) && toHex(now.pq) === toHex(pq) && pays(d.treasury)(await decodeTx(d.steps["the new keys withdraw"]));
  });
}

const rest = skipped ? `, ${skipped} skipped` : "";
console.log(failed ? `\n${failed} check(s) failed${rest}` : `\n${skipped ? "no check failed" : "all checks passed"}${rest}`);
process.exit(failed ? 1 : 0);
