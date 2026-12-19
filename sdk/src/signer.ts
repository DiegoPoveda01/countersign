import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { Keypair } from "@stellar/stellar-sdk";
import { SIZES, type VaultKeys } from "./keys.ts";

/** The pair of signatures the vault's `__check_auth` expects. */
export interface HybridSignature {
  ed: Uint8Array;
  pq: Uint8Array;
}

/** Signs a 32-byte Soroban authorization payload. */
export type Signer = (payload: Uint8Array) => HybridSignature;

/** Signs with both keys: the only signer that can open a vault. */
export function hybridSigner(keys: VaultKeys): Signer {
  const ed = Keypair.fromRawEd25519Seed(Buffer.from(keys.edSeed));
  const pq = ml_dsa65.keygen(keys.pqSeed).secretKey;
  return (payload) => ({
    ed: ed.sign(Buffer.from(payload)),
    pq: ml_dsa65.sign(payload, pq),
  });
}

/**
 * What an attacker holding only the Ed25519 key can produce. Exported so the
 * rejection can be demonstrated against a live vault.
 */
export function ed25519OnlySigner(keys: Pick<VaultKeys, "edSeed">): Signer {
  const ed = Keypair.fromRawEd25519Seed(Buffer.from(keys.edSeed));
  return (payload) => ({ ed: ed.sign(Buffer.from(payload)), pq: new Uint8Array(SIZES.pqSig) });
}
