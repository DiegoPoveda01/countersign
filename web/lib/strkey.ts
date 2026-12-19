// Minimal Stellar strkey codec for the two kinds the page needs: contract ids
// (C…) and muxed contract addresses (W…, CAP-84). Same encoding as the SDK's
// depositAddress: version byte, 32-byte contract id, u64 customer id
// big-endian, CRC16-XModem checksum little-endian, base32 without padding.
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CONTRACT = 2 << 3; // "C"
const MUXED_CONTRACT = 22 << 3; // "W"

function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function base32(bytes: Uint8Array): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(s: string): Uint8Array {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of s) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error("not base32");
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

function encode(version: number, payload: Uint8Array): string {
  const body = Uint8Array.from([version, ...payload]);
  const crc = crc16(body);
  return base32(Uint8Array.from([...body, crc & 255, crc >> 8]));
}

function decodeContract(id: string): Uint8Array {
  const raw = unbase32(id);
  const body = raw.slice(0, -2);
  const crc = crc16(body);
  if (raw[0] !== CONTRACT || raw.length !== 35 || raw[33] !== (crc & 255) || raw[34] !== crc >> 8) {
    throw new Error("not a contract id");
  }
  return body.slice(1);
}

export const MAX_CUSTOMER_ID = (1n << 64n) - 1n;

/** The deposit address of one customer: the vault's contract id tagged with a 64-bit id. */
export function depositAddress(vaultId: string, customerId: bigint): string {
  if (customerId < 0n || customerId > MAX_CUSTOMER_ID) throw new RangeError("customer id must fit in a u64");
  const payload = new Uint8Array(40);
  payload.set(decodeContract(vaultId));
  new DataView(payload.buffer).setBigUint64(32, customerId);
  return encode(MUXED_CONTRACT, payload);
}
