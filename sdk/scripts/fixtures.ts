// Writes the fixed test vectors used by contracts/vault/src/test.rs.
// Deterministic seeds: these keys guard nothing and only exist for tests.
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("../../contracts/vault/fixtures/", import.meta.url);
mkdirSync(out, { recursive: true });
const put = (name: string, bytes: Uint8Array) => writeFileSync(new URL(name, out), bytes);

const payload = new Uint8Array(32).fill(9);

// Ed25519 from a fixed 32-byte seed (PKCS#8 prefix + seed).
const edSeed = Buffer.alloc(32, 3);
const edKey = createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), edSeed]),
  format: "der",
  type: "pkcs8",
});
const edPub = createPublicKey(edKey).export({ format: "der", type: "spki" }).subarray(12);

const pq = ml_dsa65.keygen(new Uint8Array(32).fill(7));
const other = ml_dsa65.keygen(new Uint8Array(32).fill(8));

put("payload.bin", payload);
put("ed_pk.bin", edPub);
put("ed_sig.bin", sign(null, payload, edKey));
put("pq_pk.bin", pq.publicKey);
put("pq_sig.bin", ml_dsa65.sign(payload, pq.secretKey));
put("pq_other_pk.bin", other.publicKey);
put("pq_other_sig.bin", ml_dsa65.sign(payload, other.secretKey));
console.log("fixtures written to", out.pathname);
