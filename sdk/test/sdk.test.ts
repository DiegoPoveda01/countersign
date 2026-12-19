import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  SIZES,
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
