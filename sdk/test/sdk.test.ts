import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Address, Keypair, StrKey, nativeToScVal, type Transaction } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import {
  SIZES,
  Vault,
  depositAddress,
  ed25519OnlySigner,
  generateKeys,
  hybridSigner,
  keysFromJSON,
  keysToJSON,
  parseDepositAddress,
  publicKeys,
  tally,
  toMovement,
} from "../src/index.ts";

const VAULT = "CD6O5OHMI6TDHXXAKP2RPHXRYH73KY4QWK52UI4NIPPT64H2IF2Y25GU";
const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`../../contracts/vault/fixtures/${n}`, import.meta.url)));

test("deposit addresses are muxed contract strkeys that round-trip", () => {
  for (const id of [0n, 1001n, (1n << 64n) - 1n]) {
    const m = depositAddress(VAULT, id);
    assert.ok(StrKey.isValidMuxedContract(m));
    assert.deepEqual(parseDepositAddress(m), { vaultId: VAULT, customerId: id });
  }
  assert.notEqual(depositAddress(VAULT, 1001n), depositAddress(VAULT, 1002n));
  assert.throws(() => depositAddress(VAULT, 1n << 64n), RangeError);
});

test("hybrid signer produces two signatures that verify", () => {
  const keys = generateKeys();
  const pub = publicKeys(keys);
  const payload = crypto.getRandomValues(new Uint8Array(32));
  const sig = hybridSigner(keys)(payload);
  assert.equal(sig.ed.length, SIZES.edSig);
  assert.equal(sig.pq.length, SIZES.pqSig);
  const edPub = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(pub.ed)));
  assert.ok(edPub.verify(Buffer.from(payload), Buffer.from(sig.ed)));
  assert.ok(ml_dsa65.verify(sig.pq, payload, pub.pq));
});

test("an Ed25519-only signer cannot produce the ML-DSA half", () => {
  const keys = generateKeys();
  const payload = new Uint8Array(32).fill(1);
  const sig = ed25519OnlySigner(keys)(payload);
  assert.equal(ml_dsa65.verify(sig.pq, payload, publicKeys(keys).pq), false);
});

test("SDK derives the same public keys the contract tests use", () => {
  const pub = publicKeys({ edSeed: new Uint8Array(32).fill(3), pqSeed: new Uint8Array(32).fill(7) });
  assert.deepEqual(pub.ed, fixture("ed_pk.bin"));
  assert.deepEqual(pub.pq, fixture("pq_pk.bin"));
});

test("keys serialize to JSON and back", () => {
  const keys = generateKeys();
  assert.deepEqual(keysFromJSON(keysToJSON(keys)), keys);
});

test("transfer events become per-customer balances", () => {
  const G = "GASDLWQE3ZXCUNFQP2EFSBTKTP276UUNKZVTXCTVQD2UYBTDXCDA7SHC";
  const ev = (from: string, to: string, value: unknown) => ({ topic: ["transfer", from, to, "native"], value, txHash: "h", ledger: 1 });
  const moves = [
    ev(G, VAULT, { amount: 50n, to_muxed_id: 1001n }),
    ev(G, VAULT, { amount: 30n, to_muxed_id: 1003n }),
    ev(G, VAULT, { amount: 20n, to_muxed_id: 1001n }),
    ev(G, VAULT, 7n), // plain address, no customer
    ev(VAULT, G, 15n), // withdrawal
    ev(G, G, 99n), // unrelated
  ]
    .map((e) => toMovement(VAULT, e))
    .filter((m) => m !== null);
  assert.equal(moves.length, 5);
  const t = tally(moves);
  assert.deepEqual([...t.customers], [[1001n, 70n], [1003n, 30n]]);
  assert.equal(t.untagged, 7n);
  assert.equal(t.withdrawn, 15n);
  assert.equal(t.net, 92n);
});

test("payments from and to the asset's issuer are counted", () => {
  const issuer = Keypair.random().publicKey();
  const at = (topic: unknown[], value: unknown) => toMovement(VAULT, { topic, value, txHash: "t", ledger: 1 });
  const minted = at(["mint", VAULT, `USDC:${issuer}`], { amount: 5n, to_muxed_id: 1001n });
  assert.deepEqual(minted, { kind: "deposit", customerId: 1001n, amount: 5n, counterparty: issuer, txHash: "t", ledger: 1 });
  for (const name of ["burn", "clawback"]) {
    const m = at([name, VAULT, `USDC:${issuer}`], 2n);
    assert.deepEqual([m?.kind, m?.amount, m?.counterparty], ["withdrawal", 2n, issuer]);
  }
  assert.equal(at(["mint", issuer, `USDC:${issuer}`], 5n), null);
});

test("a ledger with more events than one page hides no deposit", async () => {
  const vault = Vault.connect({ contractId: VAULT });
  const sender = Keypair.random().publicKey();
  const event = (i: number, ledger: number, customer: bigint) => ({
    id: String(i).padStart(6, "0"),
    ledger,
    txHash: `t${i}`,
    topic: [nativeToScVal("transfer", { type: "symbol" }), new Address(sender).toScVal(), new Address(VAULT).toScVal(), nativeToScVal("native")],
    value: nativeToScVal({ amount: 1n, to_muxed_id: customer }, { type: { amount: ["symbol", "i128"], to_muxed_id: ["symbol", "u64"] } }),
  });
  // 450 in ledger 1000, one later in the same range, one in the next range.
  const all = [...Array.from({ length: 450 }, (_, i) => event(i, 1000, 666n)), event(450, 1500, 1001n), event(451, 3500, 1002n)];
  Object.assign(vault.server, {
    getLatestLedger: async () => ({ sequence: 4000 }),
    getEvents: async (r: { startLedger?: number; endLedger?: number; cursor?: string; limit: number }) => {
      const events = all
        .filter((e) => (r.cursor ? e.id > r.cursor : e.ledger >= r.startLedger! && e.ledger < r.endLedger!))
        .slice(0, r.limit);
      return { events, cursor: events.at(-1)?.id ?? "" };
    },
  });
  const { customers } = tally(await vault.movements(vault.nativeAsset, 900));
  assert.deepEqual([customers.get(666n), customers.get(1001n), customers.get(1002n)], [450n, 1n, 1n]);
});

test("reading movements from a ledger that does not exist yet is an error, not an empty vault", async () => {
  const vault = Vault.connect({ contractId: VAULT });
  vault.server.getLatestLedger = async () => ({ sequence: 100 }) as never;
  await assert.rejects(vault.movements(undefined, 101), /ledger 101 does not exist yet: the latest is 100/);
});

test("reading movements waits and tries again when the RPC says too many requests", async () => {
  const vault = Vault.connect({ contractId: VAULT });
  let calls = 0;
  vault.server.getLatestLedger = async () => ({ sequence: 100 }) as never;
  vault.server.getEvents = async () => {
    if (++calls === 1) throw new Error("Request failed with status code 429");
    return { events: [], cursor: "" } as never;
  };
  assert.deepEqual(await vault.movements(undefined, 100), []);
  assert.equal(calls, 2);
});

/** Submits against a stubbed RPC: what `sendTransaction` answers, then each look at the transaction. */
async function submitWith(t: TestContext, sent: string, look: (i: number) => string) {
  const vault = Vault.connect({ contractId: VAULT });
  let looks = 0;
  t.mock.method(globalThis, "setTimeout", (f: () => void) => void setImmediate(f)); // no real waiting
  t.mock.method(vault.server, "sendTransaction", async () => {
    if (sent === "hang up") throw new Error("socket hang up");
    return { status: sent, hash: "abc" };
  });
  t.mock.method(vault.server, "getTransaction", async () => {
    const status = look(looks++);
    if (status === "429") throw new Error("Request failed with status code 429");
    return { status };
  });
  return vault.submit({ hash: () => Buffer.from("abcd", "hex") } as unknown as Transaction);
}

test("a look at the transaction that fails does not make the transaction a failure", async (t) => {
  assert.equal(await submitWith(t, "PENDING", (i) => ["NOT_FOUND", "429", "SUCCESS"][i]), "abc");
});

test("a transaction that could not be confirmed is reported as unknown, with its hash", async (t) => {
  await assert.rejects(submitWith(t, "PENDING", () => "429"), /abc was sent but could not be confirmed/);
});

test("a send whose reply is lost says the transaction may be on its way, with its hash", async (t) => {
  await assert.rejects(submitWith(t, "hang up", () => "SUCCESS"), /abcd may have been sent.*socket hang up/);
});

test("a transaction the network never took, or that failed, is an error", async (t) => {
  await assert.rejects(submitWith(t, "TRY_AGAIN_LATER", () => "NOT_FOUND"), /did not take the transaction/);
  t.mock.restoreAll();
  await assert.rejects(submitWith(t, "PENDING", () => "FAILED"), /abc ended FAILED/);
  t.mock.restoreAll();
  await assert.rejects(submitWith(t, "PENDING", () => "NOT_FOUND"), /abc ended NOT_FOUND/);
});
