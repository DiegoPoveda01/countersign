import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair } from "@stellar/stellar-sdk";

/** Byte lengths fixed by Ed25519 and FIPS 204 (ML-DSA-65). */
export const SIZES = { edPk: 32, edSig: 64, pqPk: 1952, pqSig: 3309 } as const;

/**
 * The two secrets that guard a vault. Both are 32-byte seeds; the full keys
 * are re-derived on demand, so this object is all a custodian has to protect.
 */
export interface VaultKeys {
  edSeed: Uint8Array;
  pqSeed: Uint8Array;
}

export interface PublicKeys {
  ed: Uint8Array;
  pq: Uint8Array;
}

export function generateKeys(): VaultKeys {
  return {
    edSeed: crypto.getRandomValues(new Uint8Array(32)),
    pqSeed: crypto.getRandomValues(new Uint8Array(32)),
  };
}

export function publicKeys(keys: VaultKeys): PublicKeys {
  return {
    ed: Keypair.fromRawEd25519Seed(keys.edSeed).rawPublicKey(),
    pq: ml_dsa65.keygen(keys.pqSeed).publicKey,
  };
}

export const toHex = (b: Uint8Array) => bytesToHex(b);
export const fromHex = (h: string) => hexToBytes(h);

export function keysToJSON(keys: VaultKeys) {
  return { edSeed: toHex(keys.edSeed), pqSeed: toHex(keys.pqSeed) };
}

export function keysFromJSON(j: { edSeed: string; pqSeed: string }): VaultKeys {
  return { edSeed: fromHex(j.edSeed), pqSeed: fromHex(j.pqSeed) };
}
