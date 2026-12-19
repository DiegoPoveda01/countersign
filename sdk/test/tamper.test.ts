import { Address, Networks, authorizeEntry, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Keypair, Vault, fromHex, generateKeys, hybridSigner, toHex, type PreparedCall } from "../src/index.ts";

// A prepared withdrawal travels between machines as JSON. These tests change
// it in transit and check that submitPrepared refuses before anything is sent.
// The RPC URL points nowhere: reaching the network would fail the test.

const VAULT = "CD6O5OHMI6TDHXXAKP2RPHXRYH73KY4QWK52UI4NIPPT64H2IF2Y25GU";
const SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const vault = Vault.connect({ contractId: VAULT, rpcUrl: "https://127.0.0.1:9" });
const feePayer = Keypair.random();
const treasury = Keypair.random().publicKey();
const thief = Keypair.random().publicKey();

function transferArgs(to: string, amount: bigint) {
  return [new Address(VAULT).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })];
}

function entryFor(to: string, amount: bigint) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(VAULT).toScAddress(),
        nonce: xdr.Int64.fromString("7"),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(SAC).toScAddress(),
          functionName: "transfer",
          args: transferArgs(to, amount),
        }),
      ),
      subInvocations: [],
    }),
  });
}

/** What `prepare` would return for a 10 XLM withdrawal to the treasury. */
async function prepared(): Promise<PreparedCall> {
  let payload = "";
  const entry = await authorizeEntry(entryFor(treasury, 100_000_000n), async (_p, hash) => {
    payload = toHex(hash);
    return { signatureScVal: xdr.ScVal.scvVoid() };
  }, 1000, Networks.TESTNET);
  return {
    network: Networks.TESTNET,
    vault: VAULT,
    contract: SAC,
    method: "transfer",
    args: transferArgs(treasury, 100_000_000n).map((a) => a.toXDR("base64")),
    feePayer: feePayer.publicKey(),
    validUntil: 1000,
    entries: [entry.toXDR("base64")],
    payloads: [payload],
  };
}

const sign = (req: PreparedCall) => req.payloads.map((h) => hybridSigner(generateKeys())(fromHex(h)));

test("a swapped destination no longer matches what the keys signed", async () => {
  const req = await prepared();
  const sigs = sign(req);
  req.entries = [entryFor(thief, 100_000_000n).toXDR("base64")];
  await assert.rejects(vault.submitPrepared(req, sigs, feePayer), /payload changed since prepare/);
});

test("a raised amount no longer matches what the keys signed", async () => {
  const req = await prepared();
  const sigs = sign(req);
  req.entries = [entryFor(treasury, 100_000_000_000n).toXDR("base64")];
  await assert.rejects(vault.submitPrepared(req, sigs, feePayer), /payload changed since prepare/);
});

test("a later expiry changes the payload too", async () => {
  const req = await prepared();
  const sigs = sign(req);
  req.validUntil += 100_000;
  await assert.rejects(vault.submitPrepared(req, sigs, feePayer), /payload changed since prepare/);
});

test("only the fee payer named at prepare time can submit", async () => {
  const req = await prepared();
  await assert.rejects(vault.submitPrepared(req, sign(req), Keypair.random()), /prepared for fee payer/);
});

test("every payload needs its own signature", async () => {
  const req = await prepared();
  await assert.rejects(vault.submitPrepared(req, [], feePayer), /one signature per payload/);
});
