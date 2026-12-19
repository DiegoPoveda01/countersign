import { Address, StrKey } from "@stellar/stellar-sdk";

/**
 * The CAP-84 deposit address for one customer: the vault's contract id with a
 * 64-bit customer id appended, encoded as a "W..." strkey (muxed contract). Funds sent here
 * land in the vault; the transfer event carries the id as `to_muxed_id`.
 */
export function depositAddress(vaultId: string, customerId: bigint): string {
  if (customerId < 0n || customerId >= 1n << 64n) throw new RangeError("customer id must fit in u64");
  const raw = new Uint8Array(40);
  raw.set(StrKey.decodeContract(vaultId), 0);
  new DataView(raw.buffer).setBigUint64(32, customerId);
  return Address.muxedContract(raw).toString();
}

/** Inverse of {@link depositAddress}. */
export function parseDepositAddress(address: string): { vaultId: string; customerId: bigint } {
  const raw = StrKey.decodeMuxedContract(address);
  return {
    vaultId: StrKey.encodeContract(Buffer.from(raw.subarray(0, 32))),
    customerId: new DataView(raw.buffer, raw.byteOffset).getBigUint64(32),
  };
}
